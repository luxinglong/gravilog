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

module.exports = { getMacIcon };
