import {randomUUID} from 'node:crypto';
import {chmodSync, closeSync, lstatSync, openSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {SiteError} from './errors.mjs';

async function withDatabase(operation) {
  const filename = process.env.WEBSITE_FORGE_DB ?? join(homedir(), 'website-forge.db');
  let db;
  try {
    try { closeSync(openSync(filename, 'wx', 0o600)); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = lstatSync(filename);
    if (!info.isFile() || (process.getuid && info.uid !== process.getuid())) throw new SiteError('AUTH_DB_UNSAFE');
    if ((info.mode & 0o777) !== 0o600) chmodSync(filename, 0o600);
    const {DatabaseSync} = await import('node:sqlite');
    db = new DatabaseSync(filename);
    db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;');
    db.exec(`CREATE TABLE IF NOT EXISTS website_auth (
      cache_key TEXT PRIMARY KEY,
      revision TEXT NOT NULL,
      captured_at INTEGER NOT NULL,
      payload TEXT
    )`);
    return operation(db);
  } catch (error) {
    throw error instanceof SiteError ? error : new SiteError('AUTH_DB_FAILED');
  } finally {
    db?.close();
  }
}

export async function initializeAuthStore() {
  await withDatabase(() => {});
}

export function readAuth(key) {
  return withDatabase(db => {
    const row = db.prepare('SELECT revision, captured_at, payload FROM website_auth WHERE cache_key = ?').get(key);
    if (!row) return null;
    return {revision: row.revision, capturedAt: row.captured_at, data: row.payload === null ? null : JSON.parse(row.payload)};
  });
}

// Compare-and-swap prevents a slow CDP read from overwriting a newer login
// captured by another CLI process. An invalidated row retains its revision.
export function replaceAuth(key, previousRevision, data) {
  return withDatabase(db => {
    const revision = randomUUID();
    const payload = data === null ? null : JSON.stringify(data);
    const capturedAt = Date.now();
    const result = previousRevision === null
      ? db.prepare('INSERT OR IGNORE INTO website_auth (cache_key, revision, captured_at, payload) VALUES (?, ?, ?, ?)').run(key, revision, capturedAt, payload)
      : db.prepare('UPDATE website_auth SET revision = ?, captured_at = ?, payload = ? WHERE cache_key = ? AND revision = ?').run(revision, capturedAt, payload, key, previousRevision);
    return result.changes === 1 ? {revision, capturedAt, data} : null;
  });
}
