// Only the editor can extract HTML blocks. The remaining work uses plain data.
importScripts('./schema.js');

self.onmessage = ({ data: { snapshot, diary } }) => {
  const fingerprint = snapshotSyncFingerprint(snapshot);
  const bytes = new TextEncoder().encode(JSON.stringify(diary, null, 2));
  self.postMessage({ bytes, fingerprint }, [bytes.buffer]);
};
