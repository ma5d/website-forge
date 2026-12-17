import {readFile} from 'node:fs/promises';
import {createClient} from './http.mjs';
import {SiteError, requireCondition} from './errors.mjs';

export async function runCli(registry, configUrl, args = process.argv.slice(2)) {
  let command;
  try {
    if (args.length === 1 && args[0] === '--list') {
      console.log(JSON.stringify(Object.keys(registry), null, 2));
      return;
    }
    const [name, ...options] = args;
    requireCondition(Object.hasOwn(registry, name), 'UNKNOWN_COMMAND');
    command = name;
    let allowWrite = false;
    let input = {};
    let inputSeen = false;
    for (let i = 0; i < options.length; i++) {
      const option = options[i];
      if (option === '--allow-write' && !allowWrite) allowWrite = true;
      else if (['--input', '--input-file'].includes(option) && !inputSeen && options[i + 1] !== undefined) {
        inputSeen = true;
        const value = options[++i];
        try { input = JSON.parse(option === '--input-file' ? await readFile(value, 'utf8') : value); }
        catch { throw new SiteError('INVALID_INPUT'); }
      } else throw new SiteError('INVALID_ARGUMENTS');
    }
    requireCondition(input && typeof input === 'object' && !Array.isArray(input), 'INVALID_INPUT');
    const config = JSON.parse(await readFile(configUrl, 'utf8'));
    const client = createClient(config, {allowWrite});
    const result = await registry[name](client, input);
    console.log(JSON.stringify(client.redact(result), null, 2));
  } catch (error) {
    const known = error instanceof SiteError;
    console.error(JSON.stringify({command, error: known ? error.code : 'EXECUTION_FAILED', status: known ? error.status : undefined}));
    process.exitCode = 1;
  }
}
