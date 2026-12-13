import base64
import io
import json
import posixpath
import sys
import xml.etree.ElementTree as ET
from urllib.parse import unquote
from zipfile import ZipFile

from PIL import Image

with ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    def read(name, limit=2_000_000):
        if archive.getinfo(name).file_size > limit:
            raise ValueError("EPUB entry too large")
        return archive.read(name)

    container = ET.fromstring(read('META-INF/container.xml'))
    package_path = container.find('.//{*}rootfile').get('full-path')
    package = ET.fromstring(read(package_path))
    metadata = package.find('{*}metadata')

    def values(name):
        return [el.text.strip() for el in metadata.findall('{*}'+name) if el.text and el.text.strip()]

    identifiers = values('identifier')
    isbn = next((value.split(':')[-1] for value in identifiers
                 if value.lower().startswith('urn:isbn:')), '')
    result = dict(title=next(iter(values('title')), ''), author=' / '.join(values('creator')),
                  edition=next(iter(values('publisher')), ''), published=next(iter(values('date')), ''),
                  isbn=isbn, catalogSource='EPUB')
    legacy = next((el.get('content') for el in metadata.findall('{*}meta') if el.get('name') == 'cover'), None)
    for item in package.findall('{*}manifest/{*}item'):
        if 'cover-image' in item.get('properties', '').split() or (legacy and item.get('id') == legacy):
            try:
                path = posixpath.normpath(posixpath.join(posixpath.dirname(package_path),unquote(item.get('href'))))
                with Image.open(io.BytesIO(read(path, 8_000_000))) as cover:
                    if cover.width * cover.height <= 20_000_000:
                        cover.thumbnail((640,640))
                        buffer = io.BytesIO()
                        cover.convert('RGB').save(buffer,'JPEG',quality=91)
                        result['cover'] = 'data:image/jpeg;base64,'+base64.b64encode(buffer.getvalue()).decode()
            except (ValueError, OSError, KeyError):
                pass
            break
    print(json.dumps(result))
