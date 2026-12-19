// Keep the original source-checkout command available.
import { checkProtocols } from '../src/agents-check.mjs';
import { installation } from '../src/agents-install.mjs';

console.log(JSON.stringify(await checkProtocols(installation()), null, 2));
