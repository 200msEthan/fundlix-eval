import { realpathSync } from 'node:fs';
import { isAbsolute } from 'node:path';

// Node 22.18+ and 24.2+ identify the entry point even through a symlink.
// Earlier Node 22 releases resolve module filenames but leave argv[1] lexical.
export function isMain(meta) {
  if (typeof meta.main === 'boolean') return meta.main;
  const entry = process.argv[1];
  if (!entry || !isAbsolute(entry) || process.execArgv.some(arg =>
    ['-e', '--eval', '-p', '--print'].includes(arg) || /^--(?:eval|print)=/.test(arg))) return false;
  if (meta.filename === entry) return true;
  try {
    return meta.filename === realpathSync(entry);
  } catch {
    return false;
  }
}
