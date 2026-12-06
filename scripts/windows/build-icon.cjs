const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');

function getMacIcon(container) {
  if (container.length < 8 || container.toString('ascii', 0, 4) !== 'icns' || container.readUInt32BE(4) !== container.length) {
    throw new Error('Invalid macOS icon');
  }
  for (let entry = 8; entry + 8 <= container.length;) {
    const length = container.readUInt32BE(entry + 4);
    if (length < 8 || entry + length > container.length) break;
    if (container.toString('ascii', entry, entry + 4) === 'ic08' &&
        container.subarray(entry + 8, entry + 16).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      return container.subarray(entry + 8, entry + length);
    }
    entry += length;
  }
  throw new Error('macOS icon has no 256×256 PNG');
}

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
    return ${JSON.stringify(sizes)}.map((size) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, size, size);
      if (size === 256) return null;
      return Array.from(context.getImageData(0, 0, size, size).data);
    });
  })()`);

  const directory = Buffer.alloc(6 + sizes.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(sizes.length, 4);
  const bitmaps = images.map((image, index) => {
    const size = sizes[index];
    if (image === null) return png;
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
    fs.writeFile(pngPath, png),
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
