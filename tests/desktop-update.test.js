const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const vm = require('node:vm');

const updateModule = path.join(__dirname, '..', 'desktop', 'update.cjs');
const requireFromUpdate = createRequire(updateModule);
const moduleMock = { exports: {} };
vm.runInNewContext(fs.readFileSync(updateModule, 'utf8'), {
  require: name => name === 'electron' ? {} : requireFromUpdate(name),
  module: moduleMock,
}, { filename: updateModule });
const { selectUpdate } = moduleMock.exports;

function macRelease(version, changes = {}) {
  const name = `Gravilog-${version}-mac-arm64.dmg`;
  const asset = {
    name, state: 'uploaded', size: 133_000_000, digest: 'sha256:' + 'a'.repeat(64),
    browser_download_url: `https://github.com/luxinglong/gravilog/releases/download/v${version}/${name}`,
    ...changes,
  };
  return { tag_name: `v${version}`, assets: [asset] };
}

test('selects the newest stable Apple Silicon installer without downgrading', () => {
  const releases = [
    { ...macRelease('1.0.0'), prerelease: true },
    { ...macRelease('0.3.0'), draft: true },
    macRelease('0.2.12', { name: 'Gravilog-Setup-x64.exe' }),
    macRelease('0.2.10'), macRelease('0.2.9'), macRelease('0.2.0'),
  ];
  expect(selectUpdate(releases, '0.2.8').version).toBe('0.2.10');
  expect(selectUpdate(releases, '0.2.10')).toBeNull();
});

test('requires the official asset URL and verified release metadata', () => {
  const foreign = macRelease('0.2.3', { browser_download_url: 'https://example.org/update.dmg' });
  expect(selectUpdate([foreign], '0.2.2')).toBeNull();
  expect(() => selectUpdate([macRelease('0.2.3', { digest: null })], '0.2.2')).toThrow(/checksum/);
});

function windowsRelease(tag, changes = {}) {
  const name = 'Gravilog-Setup-x64.exe';
  return {
    tag_name: tag,
    assets: [{
      name, state: 'uploaded', size: 159_000_000, digest: 'sha256:' + 'b'.repeat(64),
      browser_download_url: `https://github.com/luxinglong/gravilog/releases/download/${tag}/${name}`,
      ...changes,
    }],
  };
}

test('Windows selects only stable Windows assets from both shared and Windows-only releases', () => {
  const releases = [
    windowsRelease('v1.2.0-android'), { ...windowsRelease('v1.1.0-windows'), prerelease: true },
    { ...windowsRelease('v1.0.0-windows'), draft: true }, macRelease('0.3.0'),
    windowsRelease('v0.2.11-windows', { browser_download_url: 'https://example.org/Gravilog-Setup-x64.exe' }),
    windowsRelease('v0.2.10-windows'), windowsRelease('v0.2.9'),
  ];
  expect(selectUpdate(releases, '0.2.8', 'win32').url).toContain('/v0.2.10-windows/');
  expect(selectUpdate(releases, '0.2.10', 'win32')).toBeNull();
  expect(selectUpdate([windowsRelease('v0.2.9')], '0.2.8', 'win32').version).toBe('0.2.9');
  expect(selectUpdate(releases, '0.2.8').version).toBe('0.3.0');
});
