const { app, ipcMain } = require('electron');
const { execFile } = require('node:child_process');
const { readFileSync } = require('node:fs');
const path = require('node:path');

function registerBookOCR(entry) {
  require('./douban.cjs').registerDouban(entry);
  require('./library-sources.cjs').registerLibrarySources(entry);
  const root = path.join(app.getPath('appData'), 'Gravilog OCR');
  const worker = readFileSync(path.join(__dirname, 'book-ocr.py'), 'utf8');
  const shelfWorker = readFileSync(path.join(__dirname, 'shelf-ocr.py'), 'utf8');
  ipcMain.handle('library:recognize', async (event, image, mode) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || frame.url !== entry) throw Error('Invalid frame');
    const shelf = mode === 'shelf';
    if (shelf ? !(image instanceof Uint8Array) : typeof image !== 'string' || !image.startsWith('data:image/jpeg;base64,')) throw Error('Invalid book image');
    return new Promise((resolve, reject) => {
      const child = execFile(path.join(root, 'venv/bin/python3'), ['-c', mode === 'shelf' ? shelfWorker : worker, path.join(root,'model')], {
        timeout: mode === 'shelf' ? 600000 : 180000, maxBuffer: 1024 * 1024,
        env: { ...process.env, HF_HUB_OFFLINE: '1', TOKENIZERS_PARALLELISM: 'false' },
      }, (error, output) => {
        if (error) return reject(new Error('本机图片识别服务不可用'));
        try { resolve(JSON.parse(output.trim().split('\n').at(-1))); } catch (err) { reject(err); }
      });
      child.stdin.on('error', reject);
      child.stdin.end(shelf ? Buffer.from(image) : Buffer.from(image.slice(image.indexOf(',') + 1), 'base64'));
    });
  });
}

module.exports = { registerBookOCR };
