import {readFile} from 'node:fs/promises';
import {createAuthLoader} from './lib/auth.mjs';
import {SiteError, requireCondition} from './lib/errors.mjs';

try {
  const [action, name, ...extra] = process.argv.slice(2);
  requireCondition(action === 'refresh' && name && extra.length === 0, 'INVALID_ARGUMENTS');
  const config = JSON.parse(await readFile(new URL('../site.json', import.meta.url), 'utf8'));
  requireCondition(config.ready === true, 'SITE_NOT_READY');
  requireCondition(Object.hasOwn(config.authProfiles ?? {}, name), 'AUTH_PROFILE_REQUIRED');
  const profile = config.authProfiles[name];
  const url = new URL(profile.cookieUrls?.[0] ?? profile.allowedOrigins?.[0]);
  requireCondition(config.allowedOrigins.includes(url.origin) && profile.allowedOrigins.includes(url.origin), 'AUTH_ORIGIN_FORBIDDEN');
  await createAuthLoader(config, () => {}).refresh(name, profile, url.href);
  console.log(JSON.stringify({profile: name, refreshed: true}));
} catch (error) {
  console.error(JSON.stringify({error: error instanceof SiteError ? error.code : 'AUTH_REFRESH_FAILED'}));
  process.exitCode = 1;
}
