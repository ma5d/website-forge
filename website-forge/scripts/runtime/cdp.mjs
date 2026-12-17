import {SiteError, requireCondition} from './errors.mjs';

// Only this module can send CDP messages. Callers receive credential data,
// never a socket or a general-purpose protocol client.
const readMethods = new Set([
  'Target.getTargets', 'Target.attachToTarget', 'Target.detachFromTarget',
  'Network.getCookies', 'DOMStorage.getDOMStorageItems',
]);

async function connect(endpoint, timeoutMs) {
  const url = new URL(endpoint);
  requireCondition(!url.username && !url.password && !url.hash && !url.search, 'INVALID_CDP_URL');
  if (['http:', 'https:'].includes(url.protocol)) {
    const response = await fetch(new URL('/json/version', url), {
      redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
    });
    requireCondition(response.ok, 'CDP_DISCOVERY_FAILED');
    const details = await response.json();
    const discovered = new URL(details.webSocketDebuggerUrl);
    // Chrome may advertise localhost when accessed through an explicit forward.
    url.pathname = discovered.pathname;
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  }
  requireCondition(['ws:', 'wss:'].includes(url.protocol) && url.pathname.startsWith('/devtools/browser/'), 'CDP_BROWSER_ENDPOINT_REQUIRED');
  const socket = new WebSocket(url);
  const pending = new Map();
  let id = 0;
  function rejectPending() {
    for (const entry of pending.values()) entry.reject(new SiteError('CDP_DISCONNECTED'));
    pending.clear();
  }
  socket.addEventListener('close', rejectPending);
  socket.addEventListener('error', rejectPending);
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new SiteError('CDP_READ_FAILED'));
    else entry.resolve(message.result);
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new SiteError('CDP_TIMEOUT')), timeoutMs);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, {once: true});
      for (const type of ['error', 'close']) socket.addEventListener(type, () => {
        clearTimeout(timer);
        reject(new SiteError('CDP_CONNECTION_FAILED'));
      }, {once: true});
    });
  } catch (error) {
    socket.close();
    throw error;
  }
  function send(method, params = {}, sessionId) {
    requireCondition(readMethods.has(method), 'CDP_METHOD_FORBIDDEN');
    const messageId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(messageId);
        reject(new SiteError('CDP_TIMEOUT'));
      }, timeoutMs);
      pending.set(messageId, {
        resolve: value => { clearTimeout(timer); resolve(value); },
        reject: error => { clearTimeout(timer); reject(error); },
      });
      try { socket.send(JSON.stringify({id: messageId, method, params, sessionId})); }
      catch {
        clearTimeout(timer);
        pending.delete(messageId);
        reject(new SiteError('CDP_DISCONNECTED'));
      }
    });
  }
  return {send, close: () => socket.close()};
}

export async function readBrowserAuth({endpoint, pageOrigin, targetUrlPrefix, cookieUrls = [], cookieNames = [], storageKeys = {}, timeoutMs = 30000}) {
  let connection;
  let sessionId;
  try {
    requireCondition(endpoint, 'CDP_ENDPOINT_REQUIRED');
    requireCondition(new URL(pageOrigin).origin === pageOrigin, 'INVALID_PAGE_ORIGIN');
    if (targetUrlPrefix) requireCondition(new URL(targetUrlPrefix).origin === pageOrigin, 'INVALID_TARGET_PREFIX');
    connection = await connect(endpoint, timeoutMs);
    const {send} = connection;
    const {targetInfos} = await send('Target.getTargets');
    const matches = targetInfos.filter(target => {
      if (target.type !== 'page') return false;
      try {
        return new URL(target.url).origin === pageOrigin && (!targetUrlPrefix || target.url.startsWith(targetUrlPrefix));
      } catch { return false; }
    });
    requireCondition(matches.length > 0, 'CDP_TARGET_NOT_FOUND');
    requireCondition(matches.length === 1, 'CDP_TARGET_AMBIGUOUS');
    ({sessionId} = await send('Target.attachToTarget', {targetId: matches[0].targetId, flatten: true}));
    const cookies = cookieUrls.length && cookieNames.length
      ? (await send('Network.getCookies', {urls: cookieUrls}, sessionId)).cookies.filter(cookie => cookieNames.includes(cookie.name))
      : [];
    const storage = {};
    for (const source of ['localStorage', 'sessionStorage']) {
      const keys = storageKeys[source] ?? [];
      if (!keys.length) continue;
      const {entries} = await send('DOMStorage.getDOMStorageItems', {
        storageId: {securityOrigin: pageOrigin, isLocalStorage: source === 'localStorage'},
      }, sessionId);
      storage[source] = Object.fromEntries(entries.filter(([key]) => keys.includes(key)));
    }
    return {cookies, storage};
  } catch (error) {
    throw error instanceof SiteError ? error : new SiteError('CDP_READ_FAILED');
  } finally {
    if (connection) {
      if (sessionId) {
        try { await connection.send('Target.detachFromTarget', {sessionId}); } catch { /* Closing the socket releases the session. */ }
      }
      connection.close();
    }
  }
}
