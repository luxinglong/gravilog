const { createHash } = require('node:crypto');
const { createWriteStream } = require('node:fs');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const downloadHosts = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

async function download(net, update, destination, report = () => {}) {
  const signal = AbortSignal.timeout(20 * 60 * 1000);
  const request = net.request({ url: update.url, redirect: 'manual', credentials: 'omit' });
  const abort = () => request.abort();
  signal.addEventListener('abort', abort, { once: true });

  const hash = createHash('sha256');
  let total = 0;
  let lastReport = 0;
  const verify = new Transform({
    transform(chunk, _encoding, done) {
      total += chunk.length;
      if (total > update.size) return done(new Error('Update exceeded its published size'));
      hash.update(chunk);
      const now = Date.now();
      if (total === update.size || now - lastReport >= 120) {
        report('downloading', total);
        lastReport = now;
      }
      done(null, chunk);
    },
  });
  try {
    let hops = 0;
    const response = await new Promise((resolve, reject) => {
      request.on('redirect', (_status, _method, address) => {
        const url = URL.parse(address);
        if (!url || ++hops > 5 || url.protocol !== 'https:' || !downloadHosts.has(url.hostname) || url.username || url.password || url.port) {
          reject(new Error('Unexpected update download address'));
          request.abort();
          return;
        }
        request.followRedirect();
      });
      request.on('error', reject);
      request.on('abort', () => reject(new Error('Update download interrupted')));
      request.once('response', resolve);
      request.end();
    });
    if (response.statusCode !== 200) throw new Error(`Download failed (${response.statusCode})`);
    await pipeline(response, verify, createWriteStream(destination, { flags: 'wx', mode: 0o600 }), { signal });
    report('verifying', total);
    if (total !== update.size || `sha256:${hash.digest('hex')}` !== update.digest) throw new Error('Update checksum mismatch');
  } finally {
    signal.removeEventListener('abort', abort);
    request.abort();
  }
}

module.exports = { download };
