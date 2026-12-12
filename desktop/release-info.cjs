const repository = 'luxinglong/gravilog';

function stableVersion(value) {
  if (typeof value !== 'string' || !/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(value)) return null;
  return value.split('.').map(Number);
}

function compareVersions(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

function selectUpdate(releases, installed, platform = 'darwin') {
  const current = stableVersion(installed);
  if (!current) throw new Error('Invalid installed version');
  let selected = null;
  for (const release of releases) {
    if (release.draft || release.prerelease || !release.tag_name?.startsWith('v')) continue;
    const tag = release.tag_name;
    const version = platform === 'win32' ? tag.slice(1).replace(/-windows$/, '') : tag.slice(1);
    const parts = stableVersion(version);
    if (!parts || compareVersions(parts, selected?.parts ?? current) <= 0) continue;
    const filename = platform === 'win32' ? 'Gravilog-Setup-x64.exe' : `Gravilog-${version}-mac-arm64.dmg`;
    const url = `https://github.com/${repository}/releases/download/${tag}/${filename}`;
    const asset = release.assets?.find(item => item.name === filename && item.browser_download_url === url);
    if (!asset || asset.state !== 'uploaded') continue;
    selected = { version, parts, url, size: asset.size, digest: asset.digest };
  }
  if (selected && (!/^sha256:[\da-f]{64}$/.test(selected.digest) ||
      !Number.isSafeInteger(selected.size) || selected.size <= 0 || selected.size > 512 * 1024 * 1024)) {
    throw new Error('Missing or invalid release checksum or file size');
  }
  return selected;
}

async function fetchUpdate(net, installed, platform) {
  const response = await net.fetch(`https://api.github.com/repos/${repository}/releases?per_page=30`, {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Release lookup failed (${response.status})`);
  return selectUpdate(await response.json(), installed, platform);
}

module.exports = { fetchUpdate, selectUpdate };
