const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');

const { getMacIcon } = require('./mac-icon.cjs');

async function buildIcon(icnsPath, icoPath, pngPath) {
  const png = getMacIcon(await fs.readFile(icnsPath));
  const source = `data:image/png;base64,${png.toString('base64')}`;
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const window = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await window.loadURL('about:blank');
  const images = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image();
    image.src = ${JSON.stringify(source)};
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    // Center the opaque artwork and leave a small edge for the original shadow.
    let left = width, top = height, right = -1, bottom = -1;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (data[(y * width + x) * 4 + 3] < 96) continue;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < left) throw new Error('The app icon has no visible pixels');
    const artworkSize = Math.max(right - left + 1, bottom - top + 1);
    const centerX = (left + right + 1) / 2;
    const centerY = (top + bottom + 1) / 2;
    return ${JSON.stringify(sizes)}.map((size) => {
      canvas.width = canvas.height = size;
      const scale = size * 0.94 / artworkSize;
      context.drawImage(image, size / 2 - centerX * scale, size / 2 - centerY * scale, width * scale, height * scale);
      if (size === 256) return canvas.toDataURL('image/png').split(',')[1];
      return Array.from(context.getImageData(0, 0, size, size).data);
    });
  })()`);

  const directory = Buffer.alloc(6 + sizes.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  const bitmaps = images.map((image, index) => {
    const size = sizes[index];
    if (typeof image === 'string') return Buffer.from(image, 'base64');
    const pixelBytes = size * size * 4;
    const maskStride = Math.ceil(size / 32) * 4;
    const bitmap = Buffer.alloc(40 + pixelBytes + maskStride * size);
    bitmap.writeUInt32LE(40, 0);
    bitmap.writeInt32LE(size, 4);
    bitmap.writeInt32LE(size * 2, 8);
    bitmap.writeUInt16LE(1, 12);
    bitmap.writeUInt16LE(32, 14);
    bitmap.writeUInt32LE(pixelBytes, 20);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const sourceOffset = (y * size + x) * 4;
        const row = size - 1 - y;
        const target = 40 + (row * size + x) * 4;
        bitmap[target] = image[sourceOffset + 2];
        bitmap[target + 1] = image[sourceOffset + 1];
        bitmap[target + 2] = image[sourceOffset];
        bitmap[target + 3] = image[sourceOffset + 3];
        if (!bitmap[target + 3]) {
          bitmap[40 + pixelBytes + row * maskStride + Math.floor(x / 8)] |= 0x80 >> (x % 8);
        }
      }
    }
    return bitmap;
  });
  let offset = directory.length;
  bitmaps.forEach((bitmap, index) => {
    const entry = 6 + index * 16;
    directory[entry] = directory[entry + 1] = sizes[index] % 256;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(bitmap.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += bitmap.length;
  });
  await Promise.all([
    fs.writeFile(icoPath, Buffer.concat([directory, ...bitmaps])),
    fs.writeFile(pngPath, bitmaps.at(-1)),
  ]);
}

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    await buildIcon(app.commandLine.getSwitchValue('icon-icns'),
      app.commandLine.getSwitchValue('icon-ico'), app.commandLine.getSwitchValue('icon-png'));
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
});
