import {createAuthLoader} from './auth.mjs';
import {SiteError, requireCondition} from './errors.mjs';

function validOrigin(value) {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
}

export function createClient(config, {allowWrite = false, loadAuth} = {}) {
  requireCondition(config.ready === true, 'SITE_NOT_READY');
  requireCondition(Array.isArray(config.allowedOrigins) && config.allowedOrigins.every(validOrigin));
  const secrets = new Set();
  const rememberSecret = value => {
    if (typeof value !== 'string' || !value) return;
    secrets.add(value);
    secrets.add(encodeURIComponent(value));
    secrets.add(new URLSearchParams({value}).toString().slice('value='.length));
  };
  const auth = createAuthLoader(config, rememberSecret);
  const timeoutMs = config.timeoutMs ?? 30000;
  requireCondition(Number.isInteger(timeoutMs) && timeoutMs > 0);

  async function request(spec) {
    requireCondition(['read', 'write'].includes(spec.effect), 'INVALID_EFFECT');
    requireCondition(spec.effect !== 'write' || allowWrite, 'WRITE_NOT_AUTHORIZED');
    const url = new URL(spec.path, config.baseUrl);
    requireCondition(config.allowedOrigins.includes(url.origin) && !url.username && !url.password && !url.hash, 'REQUEST_ORIGIN_FORBIDDEN');
    const name = spec.auth;
    const profile = name === false ? null : config.authProfiles?.[name];
    if (name !== false) {
      requireCondition(profile && Array.isArray(profile.allowedOrigins) && profile.allowedOrigins.every(validOrigin), 'AUTH_PROFILE_REQUIRED');
      requireCondition(profile.allowedOrigins.includes(url.origin), 'AUTH_ORIGIN_FORBIDDEN');
    }
    let revision;
    async function attempt() {
      const target = new URL(url);
      const credentials = profile ? (loadAuth ? await loadAuth(profile, target.href) : await auth.load(name, profile, target.href)) : {};
      revision = credentials.revision;
      const headers = new Headers(spec.headers);
      requireCondition(!headers.has('cookie') && !headers.has('authorization') && !headers.has('proxy-authorization'), 'USE_AUTH_PROFILE');
      for (const [key, value] of Object.entries(credentials.headers ?? {})) {
        rememberSecret(value);
        requireCondition(!headers.has(key), 'AUTH_BINDING_CONFLICT');
        headers.set(key, value);
      }
      for (const [key, value] of Object.entries(spec.query ?? {})) {
        if (value !== undefined && value !== null) {
          for (const item of Array.isArray(value) ? value : [value]) target.searchParams.append(key, String(item));
        }
      }
      for (const [key, value] of Object.entries(credentials.query ?? {})) {
        rememberSecret(String(value));
        requireCondition(!target.searchParams.has(key), 'AUTH_BINDING_CONFLICT');
        target.searchParams.set(key, String(value));
      }
      let body = spec.body;
      if (Object.keys(credentials.body ?? {}).length) {
        requireCondition(body === undefined || (body && Object.getPrototypeOf(body) === Object.prototype), 'AUTH_BODY_REQUIRES_JSON');
        for (const [key, value] of Object.entries(credentials.body)) {
          rememberSecret(String(value));
          requireCondition(!Object.hasOwn(body ?? {}, key), 'AUTH_BINDING_CONFLICT');
        }
        body = {...body, ...credentials.body};
      }
      if (body !== undefined && body !== null && (Array.isArray(body) || Object.getPrototypeOf(body) === Object.prototype)) {
        if (!headers.has('content-type')) headers.set('content-type', 'application/json');
        body = JSON.stringify(body);
      }
      let response;
      try {
        response = await fetch(target, {
          method: spec.method, headers, body, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        });
      } catch { throw new SiteError(spec.effect === 'write' ? 'WRITE_RESULT_UNKNOWN' : 'REQUEST_FAILED'); }
      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const status = response.status;
        if (status >= 300 && status < 400) throw new SiteError('REDIRECT_BLOCKED', status);
        if ([401, 403].includes(status)) throw new SiteError('AUTH_REJECTED', status);
        throw new SiteError(spec.effect === 'write' && status >= 500 ? 'WRITE_RESULT_UNKNOWN' : 'HTTP_ERROR', status);
      }
      let result;
      try {
        if (spec.responseType === 'text') result = await response.text();
        else if (spec.responseType === 'binary') result = Buffer.from(await response.arrayBuffer());
        else if (spec.responseType === 'empty') {
          await response.body?.cancel();
          result = null;
        } else result = await response.json();
      } catch { throw new SiteError(spec.effect === 'write' ? 'WRITE_RESULT_UNKNOWN' : 'INVALID_RESPONSE'); }
      if (spec.isAuthRejected?.(result) === true) throw new SiteError('AUTH_REJECTED');
      return result;
    }
    try { return await attempt(); }
    catch (error) {
      if (!(error instanceof SiteError && error.code === 'AUTH_REJECTED' && profile)) throw error;
      if (!loadAuth) await auth.invalidate(name, profile, revision);
      if (spec.effect === 'write') {
        // Refresh shared login state for future commands without resending the write.
        if (!loadAuth && revision) await auth.load(name, profile, url.href).catch(() => {});
        throw error;
      }
      try { return await attempt(); }
      catch (retryError) {
        if (!loadAuth && retryError instanceof SiteError && retryError.code === 'AUTH_REJECTED') {
          await auth.invalidate(name, profile, revision);
        }
        throw retryError;
      }
    }
  }
  function redact(value) {
    if (typeof value === 'string') {
      for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
        value = value.replaceAll(secret, '[redacted]');
      }
      return value;
    }
    if (['number', 'boolean'].includes(typeof value) && secrets.has(String(value))) return '[redacted]';
    if (Array.isArray(value)) return value.map(redact);
    if (Buffer.isBuffer(value)) throw new SiteError('BINARY_REQUIRES_EXPLICIT_OUTPUT');
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [
        redact(key), /token|password|cookie|authorization|secret|api[-_]?key/i.test(key) ? '[redacted]' : redact(item),
      ]));
    }
    return value;
  }
  return {
    async request(spec) {
      try { return await request(spec); }
      catch (error) { throw error instanceof SiteError ? error : new SiteError('REQUEST_SETUP_FAILED'); }
    },
    redact,
  };
}
