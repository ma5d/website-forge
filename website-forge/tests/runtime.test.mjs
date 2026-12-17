import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, writeFile, rename, rm, stat} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createClient} from '../scripts/runtime/http.mjs';
import {readBrowserAuth} from '../scripts/runtime/cdp.mjs';

const run = promisify(execFile);
const init = fileURLToPath(new URL('../scripts/init-site.mjs', import.meta.url));
const preflight = fileURLToPath(new URL('../scripts/check-exploration.mjs', import.meta.url));
const token = 'mock-token-123';
const secondToken = 'mock-token-456';

// Small WebSocket peer for the CDP mock, using the real Node WebSocket client.
function onUpgrade(server, handle) {
  server.on('upgrade', (req, socket, head) => {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    let buffer = head;
    function send(value, opcode = 1) {
      const payload = Buffer.from(value);
      const header = payload.length < 126 ? Buffer.from([0x80 | opcode, payload.length]) : Buffer.from([0x80 | opcode, 126, payload.length >> 8, payload.length & 255]);
      socket.write(Buffer.concat([header, payload]));
    }
    function consume(chunk) {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 2) {
        const opcode = buffer[0] & 15;
        let length = buffer[1] & 127;
        let offset = 2;
        if (length === 126) {
          if (buffer.length < 4) return;
          length = buffer.readUInt16BE(2);
          offset = 4;
        }
        assert.notEqual(length, 127);
        if (buffer.length < offset + 4 + length) return;
        const mask = buffer.subarray(offset, offset + 4);
        const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
        buffer = buffer.subarray(offset + 4 + length);
        if (opcode === 8) { send(payload, 8); socket.end(); return; }
        assert.equal(opcode, 1);
        const message = JSON.parse(payload.toString());
        send(JSON.stringify({id: message.id, result: handle(message)}));
      }
    }
    socket.on('data', consume);
    consume(Buffer.alloc(0));
  });
}

test('standalone site, read-only CDP, authentication and orchestration', async t => {
  const calls = [];
  const requests = [];
  let pageOrigin;
  let ambiguous = false;
  let currentToken = token;
  let rejectReadOnce = false;
  let rejectBusinessOnce = false;
  let rejectWrites = false;
  let mode = 'normal';
  let report = null;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, pageOrigin);
    if (url.pathname === '/json/version') {
      res.end(JSON.stringify({webSocketDebuggerUrl: 'ws://localhost:1/devtools/browser/mock'}));
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    requests.push({path: url.pathname, method: req.method, headers: req.headers, query: Object.fromEntries(url.searchParams), body});
    res.setHeader('content-type', 'application/json');
    const json = data => res.end(JSON.stringify({code: 0, data}));
    if (url.pathname === '/redirect') { res.writeHead(302, {location: '/never'}).end(); return; }
    if (url.pathname === '/echo') { json({echo: req.headers.authorization, query: url.searchParams.get('key'), body}); return; }
    if (rejectReadOnce && req.method === 'GET') {
      rejectReadOnce = false;
      currentToken = secondToken;
      res.writeHead(401).end();
      return;
    }
    if (rejectBusinessOnce && req.method === 'GET') {
      rejectBusinessOnce = false;
      currentToken = 'mock-token-business';
      res.end(JSON.stringify({code: 40101, message: 'expired'}));
      return;
    }
    if (req.method === 'POST' && rejectWrites) { res.writeHead(403).end(); return; }
    if (mode === 'business-error') { res.end(JSON.stringify({code: 12, message: token})); return; }
    if (url.pathname === '/api/projects') {
      if (mode === 'repeat') { json({items: [], nextCursor: 'same'}); return; }
      if (url.searchParams.has('cursor')) json({items: [{id: 42, name: '演示'}], nextCursor: null});
      else json({items: [{id: 1, name: 'other'}], nextCursor: 'next'});
    } else if (url.pathname === '/api/reports' && req.method === 'GET') json({items: report ? [report] : []});
    else if (url.pathname === '/api/reports' && req.method === 'POST') { report = {id: 7, ...body}; json(report); }
    else res.writeHead(404).end();
  });
  onUpgrade(server, message => {
    calls.push(message);
    switch (message.method) {
      case 'Target.getTargets': return {targetInfos: [
        {targetId: 'right', type: 'page', url: `${pageOrigin}/app/main`},
        {targetId: 'wrong', type: 'page', url: 'http://another.invalid/'},
        ...(ambiguous ? [{targetId: 'second', type: 'page', url: `${pageOrigin}/other`}] : []),
      ]};
      case 'Target.attachToTarget': assert.equal(message.params.targetId, 'right'); return {sessionId: 'session'};
      case 'Target.detachFromTarget': return {};
      case 'DOMStorage.getDOMStorageItems':
        assert.equal(message.sessionId, 'session');
        assert.equal(message.params.storageId.securityOrigin, pageOrigin);
        return {entries: message.params.storageId.isLocalStorage ? [['login', JSON.stringify({auth: {token: currentToken}})], ['unrelated', 'private']] : [['csrf', 'csrf-mock']]};
      case 'Network.getCookies': {
        assert.equal(message.sessionId, 'session');
        const cookie = (name, value, extra = {}) => ({name, value, domain: '127.0.0.1', path: '/', secure: false, expires: -1, httpOnly: true, ...extra});
        return {cookies: [cookie('session', 'session-mock'), cookie('csrf-cookie', 'cookie-csrf-mock'), cookie('ignored', 'unrelated-cookie'), cookie('session', 'wrong-domain', {domain: 'example.org'}), cookie('session', 'wrong-path', {path: '/other'}), cookie('session', 'secure-only', {secure: true}), cookie('session', 'expired', {expires: 1}), cookie('session', 'partitioned', {partitionKey: {topLevelSite: 'http://example.org'}})]};
      }
      default: assert.fail(`Unexpected CDP method: ${message.method}`);
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  pageOrigin = `http://127.0.0.1:${server.address().port}`;
  const dir = await mkdtemp(join(tmpdir(), 'website-forge-test-'));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dir, {recursive: true, force: true}); });
  const original = join(dir, 'original');
  const site = join(dir, 'moved');
  const args = [init, '--name', 'mock-site', '--url', pageOrigin, '--out', original];
  await t.test('exploration preflight detects mock CDP and available CLI', async () => {
    const fakeCli = join(dir, 'playwright-cli');
    await writeFile(fakeCli, '#!/bin/sh\necho mock-cli\n', {mode: 0o700});
    const env = {...process.env, WEBSITE_CDP_URL: pageOrigin, PATH: dir};
    const checked = await run(process.execPath, [preflight], {env});
    assert.deepEqual(JSON.parse(checked.stdout), {cdpReady: true, playwrightCliReady: true});
    await assert.rejects(run(process.execPath, [preflight], {env: {...env, WEBSITE_CDP_URL: `${pageOrigin}/wrong`, PATH: '/nonexistent'}}), error => {
      assert.deepEqual(JSON.parse(error.stdout), {cdpReady: true, playwrightCliReady: false});
      return true;
    });
    await assert.rejects(run(process.execPath, [preflight], {env: {...env, WEBSITE_CDP_URL: 'invalid'}}), error => {
      assert.deepEqual(JSON.parse(error.stdout), {cdpReady: false, playwrightCliReady: true});
      return true;
    });
  });
  await t.test('scaffold rejects overwrite and blocks demo before ready', async () => {
    await run(process.execPath, args);
    await assert.rejects(run(process.execPath, args), /refusing to overwrite/);
    await rename(original, site);
    assert.match(await readFile(join(site, 'references/menus/project-management/reports.md'), 'utf8'), /demo\.reports\.create/);
    assert.match(await readFile(join(site, 'references/flows/demo-ensure-report.md'), 'utf8'), /nextCursor/);
    const list = await run(process.execPath, [join(site, 'scripts/api.mjs'), '--list']);
    assert.deepEqual(JSON.parse(list.stdout), ['demo.projects.list', 'demo.reports.list', 'demo.reports.create']);
    await assert.rejects(run(process.execPath, [join(site, 'scripts/api.mjs'), 'demo.projects.list']), error => error.stderr.includes('SITE_NOT_READY'));
    assert.equal(requests.length, 0);
    assert.equal(calls.length, 0);
  });
  const configPath = join(site, 'site.json');
  const config = JSON.parse(await readFile(configPath, 'utf8'));
  config.ready = true;
  Object.assign(config.authProfiles.browser, {
    cookieNames: ['session'], cookieUrls: [`${pageOrigin}/api/projects`, `${pageOrigin}/api/reports`],
    bindings: [
      {source: 'localStorage', key: 'login', jsonPath: ['auth', 'token'], into: 'header', name: 'Authorization', prefix: 'Bearer '},
      {source: 'sessionStorage', key: 'csrf', into: 'header', name: 'X-CSRF'},
      {source: 'cookie', key: 'csrf-cookie', into: 'header', name: 'X-Cookie-CSRF'},
    ],
  });
  config.authProfiles.key = {allowedOrigins: [pageOrigin], bindings: [
    {source: 'env', key: 'FORGE_TEST_KEY', into: 'query', name: 'key'},
    {source: 'env', key: 'FORGE_TEST_KEY', into: 'body', name: 'credential'},
  ]};
  await writeFile(configPath, JSON.stringify(config));
  const dbPath = join(dir, 'website-forge.db');
  const env = {...process.env, WEBSITE_CDP_URL: pageOrigin, WEBSITE_FORGE_DB: dbPath, FORGE_TEST_KEY: 'mock-api-key'};
  const previousCdp = process.env.WEBSITE_CDP_URL;
  const previousKey = process.env.FORGE_TEST_KEY;
  const previousDb = process.env.WEBSITE_FORGE_DB;
  process.env.WEBSITE_CDP_URL = pageOrigin;
  process.env.FORGE_TEST_KEY = env.FORGE_TEST_KEY;
  process.env.WEBSITE_FORGE_DB = dbPath;
  t.after(() => {
    if (previousCdp === undefined) delete process.env.WEBSITE_CDP_URL; else process.env.WEBSITE_CDP_URL = previousCdp;
    if (previousKey === undefined) delete process.env.FORGE_TEST_KEY; else process.env.FORGE_TEST_KEY = previousKey;
    if (previousDb === undefined) delete process.env.WEBSITE_FORGE_DB; else process.env.WEBSITE_FORGE_DB = previousDb;
  });
  const flow = (input = {}, allowWrite = false) => run(process.execPath, [join(site, 'scripts/flow.mjs'), 'demo.reports.ensure', '--input', JSON.stringify({projectName: '演示', reportName: '日报', ...input}), ...(allowWrite ? ['--allow-write'] : [])], {env});
  const api = (id, input = {}, allowWrite = false) => run(process.execPath, [join(site, 'scripts/api.mjs'), id, '--input', JSON.stringify(input), ...(allowWrite ? ['--allow-write'] : [])], {env});
  await t.test('ambiguous target fails and exact prefix works; only configured keys returned', async () => {
    ambiguous = true;
    await assert.rejects(readBrowserAuth({endpoint: pageOrigin, pageOrigin}), {code: 'CDP_TARGET_AMBIGUOUS'});
    const data = await readBrowserAuth({endpoint: `${pageOrigin.replace('http:', 'ws:')}/devtools/browser/mock`, pageOrigin, targetUrlPrefix: `${pageOrigin}/app/`, storageKeys: {localStorage: ['login']}, cookieUrls: [pageOrigin], cookieNames: ['csrf-cookie']});
    assert.deepEqual(Object.keys(data.storage.localStorage), ['login']);
    assert.deepEqual(data.cookies.map(cookie => cookie.name), ['csrf-cookie']);
    ambiguous = false;
  });
  await t.test('single endpoint and flow create/reuse with cached CDP auth and scoped cookies', async () => {
    const single = JSON.parse((await api('demo.projects.list')).stdout);
    assert.equal(single.nextCursor, 'next');
    assert.equal((await stat(dbPath)).mode & 0o777, 0o600);
    const start = calls.length;
    await assert.rejects(flow(), error => error.stderr.includes('WRITE_NOT_AUTHORIZED'));
    assert.equal(requests.filter(req => req.method === 'POST').length, 0);
    const result = JSON.parse((await flow({}, true)).stdout);
    assert.deepEqual(result, {action: 'created', report: {id: 7, projectId: 42, name: '日报'}});
    assert.equal(calls.slice(start).filter(call => call.method === 'Target.getTargets').length, 0);
    const reused = JSON.parse((await flow()).stdout);
    assert.equal(reused.action, 'reused');
    assert.equal(requests.filter(req => req.method === 'POST').length, 1);
    assert.equal(calls.length, start);
    for (const request of requests) {
      assert.equal(request.headers.cookie, 'session=session-mock');
      assert.equal(request.headers.authorization, `Bearer ${token}`);
      assert.equal(request.headers['x-csrf'], 'csrf-mock');
      assert.equal(request.headers['x-cookie-csrf'], 'cookie-csrf-mock');
    }
  });
  await t.test('pagination bounds and business errors are safe', async () => {
    await assert.rejects(flow({maxPages: 1}), error => error.stderr.includes('PAGE_LIMIT_REACHED'));
    mode = 'repeat';
    await assert.rejects(flow(), error => error.stderr.includes('REPEATED_CURSOR'));
    mode = 'business-error';
    await assert.rejects(api('demo.projects.list'), error => error.stderr.includes('BUSINESS_ERROR') && !error.stderr.includes(token));
    mode = 'normal';
  });
  await t.test('read renews authentication once, write never replays', async () => {
    rejectReadOnce = true;
    const start = requests.length;
    await api('demo.projects.list');
    assert.deepEqual(requests.slice(start).map(req => req.headers.authorization), [`Bearer ${token}`, `Bearer ${secondToken}`]);
    const afterRefresh = calls.length;
    await api('demo.projects.list');
    assert.equal(calls.length, afterRefresh);
    assert.equal(requests.at(-1).headers.authorization, `Bearer ${secondToken}`);
    rejectWrites = true;
    const writeStart = requests.length;
    await assert.rejects(api('demo.reports.create', {projectId: 42, name: 'new'}, true), error => error.stderr.includes('AUTH_REJECTED'));
    assert.equal(requests.length - writeStart, 1);
    rejectWrites = false;
  });
  await t.test('business auth rejection, explicit refresh and profile isolation', async () => {
    const client = createClient(config);
    const spec = {id: 'test', effect: 'read', method: 'GET', auth: 'browser', path: '/api/projects', isAuthRejected: result => result?.code === 40101};
    rejectBusinessOnce = true;
    const start = requests.length;
    await client.request(spec);
    assert.deepEqual(requests.slice(start).map(req => req.headers.authorization), [`Bearer ${secondToken}`, 'Bearer mock-token-business']);
    currentToken = 'mock-token-manual';
    const refreshed = await run(process.execPath, [join(site, 'scripts/auth.mjs'), 'refresh', 'browser'], {env});
    assert.deepEqual(JSON.parse(refreshed.stdout), {profile: 'browser', refreshed: true});
    assert.ok(!refreshed.stdout.includes(currentToken));
    const after = calls.length;
    await api('demo.projects.list');
    assert.equal(calls.length, after);
    assert.equal(requests.at(-1).headers.authorization, 'Bearer mock-token-manual');
    const isolated = createClient({...config, name: 'other-site'});
    await isolated.request(spec);
    assert.ok(calls.length > after);
    const expiring = createClient({...config, authProfiles: {...config.authProfiles, browser: {...config.authProfiles.browser, cacheTtlSeconds: 0.001}}});
    await expiring.request(spec);
    const beforeExpiry = calls.length;
    await new Promise(resolve => setTimeout(resolve, 10));
    await expiring.request(spec);
    assert.ok(calls.length > beforeExpiry);
  });
  await t.test('origin policy, redirect refusal, env mappings, adapter and redaction', async () => {
    const client = createClient(config, {allowWrite: true});
    const read = {id: 'test', effect: 'read', method: 'GET', auth: 'browser'};
    await assert.rejects(client.request({...read, path: 'https://outside.invalid/'}), {code: 'REQUEST_ORIGIN_FORBIDDEN'});
    const other = 'http://localhost:1';
    const scoped = createClient({...config, allowedOrigins: [pageOrigin, other]});
    await assert.rejects(scoped.request({...read, path: other}), {code: 'AUTH_ORIGIN_FORBIDDEN'});
    const start = requests.length;
    await assert.rejects(client.request({...read, path: '/redirect'}), {code: 'REDIRECT_BLOCKED'});
    assert.equal(requests.length - start, 1);
    const beforeExtra = calls.length;
    await client.request({...read, path: '/echo'});
    await client.request({...read, path: '/echo?different=1'});
    assert.equal(calls.slice(beforeExtra).filter(call => call.method === 'Network.getCookies').length, 1);
    assert.equal(calls.slice(beforeExtra).filter(call => call.method === 'DOMStorage.getDOMStorageItems').length, 2);
    const cdpStart = calls.length;
    const result = await client.request({id: 'env', auth: 'key', effect: 'write', method: 'POST', path: '/echo'});
    assert.equal(calls.length, cdpStart);
    assert.equal(requests.at(-1).query.key, 'mock-api-key');
    assert.equal(requests.at(-1).body.credential, 'mock-api-key');
    assert.ok(!JSON.stringify(client.redact(result)).includes('mock-api-key'));
    const adapted = createClient(config, {loadAuth: async () => ({headers: {Authorization: 'custom-mock'}})});
    const echo = await adapted.request({...read, path: '/echo'});
    assert.equal(echo.data.echo, 'custom-mock');
    assert.equal(adapted.redact(echo).data.echo, '[redacted]');
    assert.equal(calls.length, cdpStart);
  });
  assert.deepEqual(new Set(calls.map(call => call.method)), new Set(['Target.getTargets', 'Target.attachToTarget', 'Target.detachFromTarget', 'Network.getCookies', 'DOMStorage.getDOMStorageItems']));
});
