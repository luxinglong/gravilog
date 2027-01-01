const { app, ipcMain, net, nativeImage } = require('electron');

async function fetchPublic(url) {
  const response = await net.fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000)});
  if (!response.ok) throw new Error('书目来源暂不可用');
  return response;
}
function isbnKey(value) {
  const key = String(value || '').replace(/[\s-]/g,'').toUpperCase();
  if (/^\d{9}[\dX]$/.test(key)) {
    const digits = '978'+key.slice(0,9);
    return digits + ((10-[...digits].reduce((sum,n,i)=>sum+Number(n)*(i%2?3:1),0)%10)%10);
  }
  return /^\d{13}$/.test(key) ? key : '';
}
function registerLibrarySources(entry) {
  if (process.platform === 'darwin') {
    const {execFile} = require('node:child_process');
    const {readFileSync} = require('node:fs');
    const path = require('node:path');
    const worker = readFileSync(path.join(__dirname,'epub-metadata.py'),'utf8');
    const python = path.join(app.getPath('appData'),'Gravilog OCR','venv','bin','python3');
    ipcMain.handle('library:epub-metadata', (event,bytes) => {
      const frame = event.senderFrame;
      if (!frame || frame.parent || frame.url !== entry || !(bytes instanceof Uint8Array) || bytes.length > 80_000_000) throw Error('EPUB 文件无效或过大');
      return new Promise((resolve,reject) => {
        const child = execFile(python,['-c',worker],{timeout:15000,maxBuffer:1024*1024},(error,output) => {
          if (error) return reject(Error('无法读取 EPUB'));
          try { resolve(JSON.parse(output)); } catch (err) { reject(err); }
        });
        child.stdin.on('error',reject);
        child.stdin.end(Buffer.from(bytes));
      });
    });
  }
  async function lookup(event, value, mode) {
    const frame = event.senderFrame;
    const query = typeof value === 'string' ? value.trim().slice(0,180) : '';
    const isbn = mode === 'isbn' ? isbnKey(query) : '';
    if (!frame || frame.parent || frame.url !== entry || !query || (mode === 'isbn' && !isbn)) throw new Error('无效书目查询');
    const google = async () => {
      const q = isbn ? 'isbn:'+isbn : 'intitle:'+query;
      const result = await (await fetchPublic('https://www.googleapis.com/books/v1/volumes?maxResults=5&q='+encodeURIComponent(q))).json();
      return (result.items || []).filter(({volumeInfo:b})=>b?.title &&
        (!isbn || b.industryIdentifiers?.some(id=>isbnKey(id.identifier)===isbn))).map(item => {
        const b = item.volumeInfo;
        return {isbn:isbn || b.industryIdentifiers?.map(id=>isbnKey(id.identifier)).find(Boolean),title:b.title,
          author:b.authors?.join(' / '),edition:b.publisher,published:b.publishedDate,pageCount:String(b.pageCount || ''),catalogSource:'Google Books',
          sourceURL:'https://books.google.com/books?id='+encodeURIComponent(item.id),imageURL:b.imageLinks?.thumbnail};
      });
    };
    const openLibrary = async () => {
      if (!isbn) {
        const url = 'https://openlibrary.org/search.json?limit=4&fields=title,author_name,key&title='+encodeURIComponent(query);
        const data = await (await fetchPublic(url)).json();
        return (data.docs || []).filter(b=>b.title && /^\/works\/OL\d+W$/.test(b.key)).map(b=>({
          title:b.title,author:b.author_name?.join(' / '),catalogSource:'Open Library',
          sourceURL:'https://openlibrary.org'+b.key,
        }));
      }
      const key = 'ISBN:'+isbn;
      const result = await (await fetchPublic('https://openlibrary.org/api/books?jscmd=data&format=json&bibkeys='+key)).json();
      const b = result[key];
      if (!b) return [];
      return [{isbn,title:b.title,author:b.authors?.map(a=>a.name).join(' / '),
        edition:b.publishers?.map(p=>p.name).join(' / '),published:b.publish_date,pageCount:String(b.number_of_pages || ''),
        catalogSource:'Open Library',sourceURL:'https://openlibrary.org/isbn/'+isbn,imageURL:b.cover?.large || b.cover?.medium}];
    };
    const results = await Promise.allSettled([google(),openLibrary()]);
    if (results.every(result=>result.status==='rejected')) throw new Error('书目来源暂不可用');
    const books = results.flatMap(result=>result.status==='fulfilled' ? result.value.filter(book=>book.title) : []);
    return Promise.all(books.map(async ({imageURL,...book}) => {
      try {
        const url = new URL(imageURL);
        if (!['books.google.com','books.googleusercontent.com','covers.openlibrary.org'].includes(url.hostname) || url.port || url.username || url.password) return book;
        url.protocol='https:';
        const response = await fetchPublic(url.href);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length > 8_000_000) return book;
        const image = nativeImage.createFromBuffer(bytes);
        const {height} = image.getSize();
        if (height > 1) book.cover='data:image/jpeg;base64,'+(height>640 ? image.resize({height:640}) : image).toJPEG(90).toString('base64');
      } catch { /* Keep metadata when a cover is unavailable. */ }
      return book;
    }));
  }
  ipcMain.handle('library:lookup-isbn',(event,isbn)=>lookup(event,isbn,'isbn'));
  ipcMain.handle('library:lookup-title',(event,title)=>lookup(event,title,'title'));
}
module.exports = {registerLibrarySources};
