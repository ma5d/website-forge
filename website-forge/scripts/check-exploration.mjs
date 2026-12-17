import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run = promisify(execFile);
const endpoint = process.env.WEBSITE_CDP_URL ?? 'http://127.0.0.1:9226';

async function checkCdp() {
  try {
    const url = new URL(endpoint);
    if (url.username || url.password || url.search || url.hash) return false;
    if (url.protocol === 'ws:') url.protocol = 'http:';
    if (url.protocol === 'wss:') url.protocol = 'https:';
    if (!['http:', 'https:'].includes(url.protocol)) return false;
    const response = await fetch(new URL('/json/version', url), {
      redirect: 'error', signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return false;
    const details = await response.json();
    const websocket = new URL(details.webSocketDebuggerUrl);
    return ['ws:', 'wss:'].includes(websocket.protocol) && websocket.pathname.startsWith('/devtools/browser/');
  } catch { return false; }
}

async function checkCli() {
  try {
    await run('playwright-cli', ['--version'], {timeout: 5000});
    return true;
  } catch { return false; }
}

const [cdpReady, playwrightCliReady] = await Promise.all([checkCdp(), checkCli()]);
console.log(JSON.stringify({cdpReady, playwrightCliReady}));
if (!cdpReady || !playwrightCliReady) process.exitCode = 1;
