import {runCli} from './lib/cli.mjs';
import {flows} from './flows/index.mjs';

await runCli(flows, new URL('../site.json', import.meta.url));
