"""Detached APK v2 signing for a trusted Gravilog release build.
Only 'sign' runs on the Mac. No private material is sent to the build runner.
Format: https://source.android.com/docs/security/features/apksigning/v2
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import struct
import sys
import zipfile


def u32(n):
    return struct.pack('<I', n)


def u64(n):
    return struct.pack('<Q', n)


def prefix(data):
    return u32(len(data)) + data


def sections(path):
    raw = Path(path).read_bytes()
    eocd = len(raw) - 22
    if raw[eocd:eocd+4] != b'PK\x05\x06' or raw[-2:] != b'\0\0':
        raise ValueError('Expected an aligned APK without ZIP comment')
    size, start = struct.unpack_from('<II', raw, eocd + 12)
    if start + size != eocd or raw[start-16:start] == b'APK Sig Block 42':
        raise ValueError('Unexpected or already signed APK')
    with zipfile.ZipFile(path) as apk:
        for name in ['classes.dex','AndroidManifest.xml','assets/web/index.html','assets/web/src/editor/checklist.js']:
            if not apk.getinfo(name).file_size:
                raise ValueError(name)
        if apk.testzip():
            raise ValueError('APK CRC failure')
    return raw[:start], raw[start:eocd], raw[eocd:]


def content_digest(parts):
    chunks = []
    for part in parts:
        for offset in range(0, len(part), 1 << 20):
            chunk = part[offset:offset+(1 << 20)]
            chunks.append(hashlib.sha256(b'\xa5' + prefix(chunk)).digest())
    return hashlib.sha256(b'\x5a' + u32(len(chunks)) + b''.join(chunks)).digest()


def local_block(digest):
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import padding
    from cryptography.hazmat.primitives.serialization import pkcs12
    folder = Path.home() / 'Library/Application Support/Gravilog Android/signing'
    key, cert, _ = pkcs12.load_key_and_certificates(
        (folder/'gravilog.p12').read_bytes(), (folder/'password').read_bytes().strip())
    if cert.fingerprint(hashes.SHA256()).hex() != '62a0bc5b40748e817da4553f3e3e3d0cbbb1f8b41ec51a93b7e830e4466405de':
        raise ValueError('Unexpected Android signing certificate')
    der = serialization.Encoding.DER
    public = cert.public_key().public_bytes(der, serialization.PublicFormat.SubjectPublicKeyInfo)
    alg = u32(0x0103)
    data = prefix(prefix(alg + prefix(digest))) + prefix(prefix(cert.public_bytes(der))) + prefix(b'')
    signature = key.sign(data, padding.PKCS1v15(), hashes.SHA256())
    cert.public_key().verify(signature, data, padding.PKCS1v15(), hashes.SHA256())
    signer = prefix(data) + prefix(prefix(alg + prefix(signature))) + prefix(public)
    pair = u32(0x7109871a) + prefix(prefix(signer))
    size = u64(len(pair) + 32)
    return size + u64(len(pair)) + pair + size + b'APK Sig Block 42'


if __name__ == '__main__':
    mode, *args = sys.argv[1:]
    if mode == 'request':
        print('APK-V2-REQUEST', os.environ['GITHUB_SHA'], os.environ['GITHUB_RUN_ID'],
              content_digest(sections(args[0])).hex())
    elif mode == 'sign':
        sha, run, digest = args
        if not (re.fullmatch('[0-9a-f]{40}', sha) and run.isdigit() and re.fullmatch('[0-9a-f]{64}', digest)):
            raise ValueError('Expected a verified release job, run and digest')
        block = local_block(bytes.fromhex(digest))
        print(json.dumps(dict(sha=sha, run=run, digest=digest, block=base64.b64encode(block).decode())))
    elif mode == 'attach':
        unsigned, file, output = args
        info = json.loads(Path(file).read_text())
        parts = sections(unsigned)
        if content_digest(parts).hex() != info['digest']:
            raise ValueError('Wrong input artifact')
        block = base64.b64decode(info['block'], validate=True)
        body, cd, end = parts
        Path(output).write_bytes(body + block + cd + end[:16] + u32(len(body)+len(block)) + end[20:])
    else:
        raise ValueError('Use request, sign or attach')
