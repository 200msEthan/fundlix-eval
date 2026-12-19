// No install hook. Only explicit enable or first-use consent reaches the network.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync,
  rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const version = '0.1.6782';
const pins = {
  'darwin-amd64': [109145808, '83f46e7a735bb0973ccdc7ec6912914c317f726ee32acd58ef72d1ab65b1815e'],
  'darwin-arm64': [100929042, '2933bb9c378802b5a4df8df03568c59785c592c0239da8216d11bc3d05ae3fbe'],
  'linux-amd64': [107692194, '002b302c5f2eb9ee73f86bbf37d1a853260da0c1700f6535594266ea7b21cc84'],
  'linux-arm64': [98762914, 'e62f369c77eee9b0497f382400be09c9d12027daf77d388608060d20502de7d7'],
  'windows-amd64.exe': [110318080, '519510ed3df3d02b8c50e1547ce254e772c6d501e5b681a53b1cc8409847633d'],
  'windows-arm64.exe': [100487168, '2b1c141de16012ac3609afe180d7979f8ef27891ca9245296346a060d15094ce']
};

export function installation(home = homedir(), platform = process.platform, arch = process.arch) {
  const suffix = (platform === 'win32' ? 'windows' : platform) + '-' +
    (arch === 'x64' ? 'amd64' : arch) + (platform === 'win32' ? '.exe' : '');
  const [size, sha256] = pins[suffix] ?? [];
  if (!sha256) throw Error('UNSUPPORTED_PLATFORM');
  const name = 'magpie-cli-' + suffix;
  const dir = join(home, '.fundlix-eval', 'agents');
  return { dir, size, sha256, file: join(dir, version + '-' + name), marker: join(dir, 'enabled'),
    url: 'https://github.com/yetone/magpie/releases/download/v' + version + '/' + name };
}

export function isolated(home) {
  return { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: join(home, '.config'),
    APPDATA: home, LOCALAPPDATA: home, MAGPIE_NO_ACCOUNTS: '1', MAGPIE_NO_KEYCHAIN: '1',
    DO_NOT_TRACK: '1', ...(process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {}) };
}

export function verify(file, pin) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size !== pin.size ||
      createHash('sha256').update(readFileSync(file)).digest('hex') !== pin.sha256)
    throw Error('MAGPIE_INTEGRITY_FAILED');
}

function checkDirectory(pin) {
  for (const path of [join(pin.dir, '..'), pin.dir]) {
    if (existsSync(path) && !lstatSync(path).isDirectory()) throw Error('UNSAFE_INSTALL_DIRECTORY');
  }
}

export function status(pin) {
  checkDirectory(pin);
  const installed = existsSync(pin.file);
  if (installed) verify(pin.file, pin);
  const enabled = installed && existsSync(pin.marker) && lstatSync(pin.marker).isFile() &&
    readFileSync(pin.marker, 'utf8') === pin.sha256;
  return { version, installed, enabled };
}

export function remove(pin, uninstall) {
  checkDirectory(pin);
  rmSync(pin.marker, { force: true });
  if (uninstall) rmSync(pin.file, { force: true });
}

export async function enable(pin, download = fetch) {
  const state = status(pin);
  mkdirSync(pin.dir, { recursive: true, mode: 0o700 });
  const stage = mkdtempSync(join(pin.dir, '.install-'));
  try {
    if (!state.installed) {
      const response = await download(pin.url, { signal: AbortSignal.timeout(600000) });
      if (!response.ok || !response.body) throw Error('DOWNLOAD_FAILED');
      const file = join(stage, process.platform === 'win32' ? 'magpie.exe' : 'magpie');
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > pin.size) throw Error('MAGPIE_INTEGRITY_FAILED');
        writeFileSync(file, chunk, { flag: 'a', mode: 0o600 });
      }
      if (size !== pin.size) throw Error('MAGPIE_INTEGRITY_FAILED');
      verify(file, pin);
      chmodSync(file, 0o500);
      renameSync(file, pin.file);
    }
    verify(pin.file, pin);
    const actual = execFileSync(pin.file, ['--version'], {
      env: isolated(stage), cwd: stage, timeout: 10000, encoding: 'utf8', stdio: 'pipe'
    }).trim();
    if (actual !== 'magpie ' + version) throw Error('MAGPIE_VERSION_MISMATCH');
    writeFileSync(join(stage, 'enabled'), pin.sha256, { mode: 0o600 });
    renameSync(join(stage, 'enabled'), pin.marker);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}
