import {runCli} from './lib/cli.mjs';
import {endpoints} from './endpoints/index.mjs';

await runCli(endpoints, new URL('../site.json', import.meta.url));
