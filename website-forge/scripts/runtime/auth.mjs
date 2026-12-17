import {readBrowserAuth} from './cdp.mjs';
import {SiteError, requireCondition} from './errors.mjs';
import {createHash} from 'node:crypto';
import {readAuth, replaceAuth} from './auth-store.mjs';

export function cookieMatches(cookie, url) {
  return cookieScopeMatches(cookie, url) && (cookie.expires === -1 || cookie.expires > Date.now() / 1000);
}

function cookieScopeMatches(cookie, url) {
  const domain = cookie.domain.toLowerCase();
  const hostname = url.hostname.toLowerCase();
  const domainMatches = domain.startsWith('.')
    ? hostname === domain.slice(1) || hostname.endsWith(domain)
    : hostname === domain;
  const cookiePath = cookie.path || '/';
  const pathMatches = url.pathname === cookiePath || url.pathname.startsWith(cookiePath.endsWith('/') ? cookiePath : `${cookiePath}/`);
  return domainMatches && pathMatches && (!cookie.secure || url.protocol === 'https:') && !cookie.partitionKey && !cookie.partitionKeyOpaque;
}

function cookieUrl(value, origins) {
  const url = new URL(value);
  requireCondition(origins.includes(url.origin) && !url.username && !url.password, 'AUTH_ORIGIN_FORBIDDEN');
  url.search = '';
  url.hash = '';
  return url.href;
}

function readValue(binding, snapshot, profile) {
  let value;
  if (binding.source === 'env') value = process.env[binding.key];
  else if (binding.source === 'cookie') {
    const url = new URL(binding.cookieUrl ?? profile.pageOrigin);
    const matches = snapshot.cookies.filter(cookie => cookie.name === binding.key && cookieMatches(cookie, url));
    requireCondition(matches.length <= 1, 'AUTH_COOKIE_AMBIGUOUS');
    value = matches[0]?.value;
  } else {
    requireCondition(['localStorage', 'sessionStorage'].includes(binding.source));
    value = snapshot.storage[binding.source]?.[binding.key];
  }
  requireCondition(value !== undefined && value !== '', 'AUTH_VALUE_MISSING');
  if (binding.jsonPath) {
    try {
      value = JSON.parse(value);
      for (const key of binding.jsonPath) {
        requireCondition(value != null && Object.hasOwn(value, key), 'AUTH_VALUE_MISSING');
        value = value[key];
      }
    } catch { throw new SiteError('AUTH_VALUE_INVALID'); }
  }
  requireCondition(['string', 'number', 'boolean'].includes(typeof value) && value !== '', 'AUTH_VALUE_INVALID');
  return `${binding.prefix ?? ''}${value}`;
}

export function createAuthLoader(config, rememberSecret) {
  function endpoint(profile) {
    const env = profile.cdpEnv ?? 'WEBSITE_CDP_URL';
    return process.env[env] ?? (env === 'WEBSITE_CDP_URL' ? 'http://127.0.0.1:9226' : undefined);
  }
  function cacheKey(name, profile) {
    // Include the site, profile, browser endpoint and selectors to isolate
    // environments/accounts and invalidate changed authentication contracts.
    return createHash('sha256').update(JSON.stringify([config.name, config.baseUrl, name, profile, endpoint(profile)])).digest('hex');
  }
  async function read(profile, urls, storageKeys) {
    const cookieNames = [...new Set([
      ...(profile.cookieNames ?? []),
      ...(profile.bindings ?? []).filter(binding => binding.source === 'cookie').map(binding => binding.key),
    ])];
    return readBrowserAuth({
      endpoint: endpoint(profile),
      pageOrigin: profile.pageOrigin, targetUrlPrefix: profile.targetUrlPrefix,
      cookieUrls: urls, cookieNames, storageKeys, timeoutMs: config.timeoutMs ?? 30000,
    });
  }
  function requirements(profile, requestUrl) {
    const bindings = profile.bindings ?? [];
    const storageKeys = Object.fromEntries(['localStorage', 'sessionStorage'].map(source => [
      source, bindings.filter(binding => binding.source === source).map(binding => binding.key),
    ]));
    const origins = [...profile.allowedOrigins, ...(profile.pageOrigin ? [profile.pageOrigin] : [])];
    const urls = new Set((profile.cookieUrls ?? []).map(url => cookieUrl(url, origins)));
    for (const binding of bindings.filter(binding => binding.source === 'cookie')) {
      urls.add(cookieUrl(binding.cookieUrl ?? profile.pageOrigin, origins));
    }
    if (profile.cookieNames?.length) urls.add(cookieUrl(requestUrl, origins));
    return {urls: [...urls], storageKeys, needsBrowser: urls.size > 0 || Object.values(storageKeys).some(keys => keys.length)};
  }
  function usable(row, profile, urls) {
    if (!row?.data) return false;
    const ttl = profile.cacheTtlSeconds;
    if (ttl !== undefined) {
      requireCondition(Number.isFinite(ttl) && ttl > 0, 'INVALID_CONFIG');
      if (Date.now() - row.capturedAt >= ttl * 1000) return false;
    }
    if (!urls.every(url => row.data.urls.includes(url))) return false;
    if (row.data.cookies.some(cookie => urls.some(value => {
      const url = new URL(value);
      return cookieScopeMatches(cookie, url) && !cookieMatches(cookie, url);
    }))) return false;
    try {
      for (const binding of profile.bindings ?? []) {
        if (binding.source !== 'env') readValue(binding, row.data, profile);
      }
      return true;
    } catch { return false; }
  }
  async function snapshot(name, profile, requestUrl) {
    const {urls, storageKeys, needsBrowser} = requirements(profile, requestUrl);
    if (!needsBrowser) return {data: {cookies: [], storage: {}}, revision: null};
    const key = cacheKey(name, profile);
    for (let attempt = 0; attempt < 4; attempt++) {
      const current = await readAuth(key);
      if (usable(current, profile, urls)) return current;
      const allUrls = [...new Set([...urls, ...(current?.data?.urls ?? [])])];
      const data = await read(profile, allUrls, storageKeys);
      // CDP can return cookies that expired just before the read. Never persist them.
      data.cookies = data.cookies.filter(cookie => allUrls.some(url => cookieMatches(cookie, new URL(url))));
      for (const binding of profile.bindings ?? []) {
        if (binding.source !== 'env') readValue(binding, data, profile);
      }
      const saved = await replaceAuth(key, current?.revision ?? null, {...data, urls: allUrls});
      if (saved) return saved;
    }
    throw new SiteError('AUTH_DB_CONCURRENT_UPDATE');
  }
  async function load(name, profile, requestUrl) {
    const {data, revision} = await snapshot(name, profile, requestUrl);
    const url = new URL(requestUrl);
    const result = {headers: {}, query: {}, body: {}};
    const selected = data.cookies.filter(cookie => profile.cookieNames?.includes(cookie.name) && cookieMatches(cookie, url));
    selected.sort((a, b) => b.path.length - a.path.length);
    if (selected.length) {
      for (const cookie of selected) {
        requireCondition(!/[\r\n;]/.test(cookie.value) && !/[\r\n;=]/.test(cookie.name), 'AUTH_COOKIE_INVALID');
        rememberSecret(cookie.value);
      }
      result.headers.Cookie = selected.map(cookie => `${cookie.name}=${cookie.value}`).join('; ');
    }
    for (const binding of profile.bindings ?? []) {
      const field = {header: 'headers', query: 'query', body: 'body'}[binding.into];
      requireCondition(field && typeof binding.name === 'string' && binding.name !== '__proto__');
      const value = readValue(binding, data, profile);
      rememberSecret(value);
      if (binding.prefix) rememberSecret(value.slice(binding.prefix.length));
      requireCondition(!Object.hasOwn(result[field], binding.name), 'AUTH_BINDING_CONFLICT');
      result[field][binding.name] = value;
    }
    return {...result, revision};
  }
  async function invalidate(name, profile, revision) {
    if (revision) await replaceAuth(cacheKey(name, profile), revision, null);
  }
  async function refresh(name, profile, requestUrl) {
    const {needsBrowser} = requirements(profile, requestUrl);
    requireCondition(needsBrowser, 'AUTH_PROFILE_NOT_BROWSER');
    const key = cacheKey(name, profile);
    const current = await readAuth(key);
    await invalidate(name, profile, current?.revision);
    await load(name, profile, requestUrl);
  }
  return {load, invalidate, refresh};
}
