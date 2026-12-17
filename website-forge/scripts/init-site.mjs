import {cp, mkdir, readFile, writeFile, access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const options = {};
for (let i = 0; i < args.length; i += 2) {
  if (!['--name', '--url', '--out'].includes(args[i]) || !args[i + 1] || options[args[i]]) {
    throw new Error('Usage: node scripts/init-site.mjs --name site-name --url https://site.example --out /absolute/output');
  }
  options[args[i]] = args[i + 1];
}
const name = options['--name'];
if (!name || !/^[a-z][a-z0-9-]*$/.test(name) || !options['--url'] || !options['--out']) {
  throw new Error('name, url and out are required; name uses lowercase letters, digits and hyphens');
}
let url;
try { url = new URL(options['--url']); }
catch { throw new Error('Invalid site URL'); }
if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
  throw new Error('Use a public base URL without credentials, query or fragment');
}
const out = path.resolve(options['--out']);
try {
  await access(out);
  throw new Error('Output already exists; refusing to overwrite');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
await mkdir(path.dirname(out), {recursive: true});
await mkdir(out);
await cp(path.join(root, 'assets/site'), out, {recursive: true, force: false, errorOnExist: true});
await cp(path.join(root, 'scripts/runtime'), path.join(out, 'scripts/lib'), {recursive: true, force: false, errorOnExist: true});
const configPath = path.join(out, 'site.json');
const config = JSON.parse(await readFile(configPath, 'utf8'));
config.name = name;
config.baseUrl = url.href;
config.allowedOrigins = [url.origin];
config.authProfiles.browser.pageOrigin = url.origin;
config.authProfiles.browser.allowedOrigins = [url.origin];
await writeFile(configPath, JSON.stringify(config, null, 2) + '\n');
const skillPath = path.join(out, 'SKILL.md');
await writeFile(skillPath, (await readFile(skillPath, 'utf8')).replaceAll('__SITE_NAME__', name));
console.log(JSON.stringify({directory: out, ready: false, next: 'Replace example endpoints, configure authentication and verify before setting ready=true'}));
