import { localView } from './view.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length !== 4) throw Error('USAGE');
  process.stdout.write(await localView(...args));
} catch (error) {
  console.error(/^[A-Z_]+$/.test(error?.message) ? error.message : 'LOCAL_VIEW_FAILED');
  process.exitCode = 2;
}
