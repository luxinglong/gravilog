// Only the editor can extract HTML blocks. The remaining work uses plain data.
importScripts('./schema.js');

// One Android worker owns one acknowledged draft. Keep the block strings
// here so successive edits don't clone unchanged images across threads.
let draftBlocks = [], draftVersion = null;
function encodeDraft({ base, start, tail, insert, meta }) {
  const length = draftBlocks.length;
  if (base !== draftVersion || start < 0 || tail < 0 || start + tail > length) return null;
  const next = draftBlocks.slice(0, start).concat(insert, draftBlocks.slice(length - tail));
  const json = JSON.stringify({ doc: next.join(''), ...meta });
  // FileReaderSync runs only in a worker. It avoids building a second
  // binary string in JS on WebViews without Uint8Array.toBase64.
  const encoded = Uint8Array.prototype.toBase64
    ? new TextEncoder().encode(json).toBase64()
    : new FileReaderSync().readAsDataURL(new Blob([json])).split(',')[1];
  draftBlocks = next;
  draftVersion = (draftVersion || 0) + 1;
  return { version: draftVersion, encoded };
}

self.onmessage = ({ data: { snapshot, diary, draft } }) => {
  if (draft) {
    self.postMessage(encodeDraft(draft));
    return;
  }
  const fingerprint = snapshotSyncFingerprint(snapshot);
  const bytes = new TextEncoder().encode(JSON.stringify(diary, null, 2));
  self.postMessage({ bytes, fingerprint }, [bytes.buffer]);
};
