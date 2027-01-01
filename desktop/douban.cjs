const { ipcMain, net, nativeImage } = require('electron');

function plain(value = '') {
  return value.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
}
let requestPausedUntil = 0;
async function request(url, referrer) {
  if (Date.now() < requestPausedUntil) throw Error('DOUBAN_RATE_LIMIT');

  const response = await net.fetch(url, {redirect:'error',credentials:'omit',referrer,headers:referrer ? {Referer:new URL(referrer).origin + '/'} : {},signal:AbortSignal.timeout(15000)});
  if (response.status === 429) {
    const retry = response.headers.get('retry-after');
    const until = retry && /^\d+$/.test(retry) ? Date.now()+Number(retry)*1000 : Date.parse(retry);
    requestPausedUntil = Math.max(Date.now()+60_000,until || 0);
    throw Error('DOUBAN_RATE_LIMIT');
  }
  if (response.status === 403 && new URL(url).hostname === 'book.douban.com') {
    const html = await response.text();
    if (/登录跳转|passport\/login/.test(html)) throw Error('DOUBAN_LOGIN_REQUIRED');
  }
  if (!response.ok) throw Error('豆瓣暂不可用');
  return response;
}
let searchPausedUntil = 0;
async function searchPage(query,start) {
  if (Date.now() < searchPausedUntil) throw Error('DOUBAN_RATE_LIMIT');
  const url = new URL('https://search.douban.com/book/subject_search');
  url.searchParams.set('search_text',query);
  if (start) url.searchParams.set('start',String(start));
  const html = await (await request(url.href)).text();
  const data = JSON.parse(html.match(/window\.__DATA__\s*=\s*(\{[^\n]+\})\s*;?/)?.[1]);
  if (data.error_info) {
    if (/频繁|稍后/.test(data.error_info)) searchPausedUntil = Date.now() + 5 * 60_000;
    throw Error(data.error_info);
  }
  const hits = data.items.filter(item => /^https:\/\/book\.douban\.com\/subject\/\d+\/?$/.test(item.url))
    .map(item => ({id:String(item.id),title:item.title,author:item.abstract}));
  return {hits,next:data.count > 0 && start + data.count < data.total ? start + data.count : null};
}

async function suggestions(query) {
  const url = new URL('https://book.douban.com/j/subject_suggest');
  url.searchParams.set('q',query);
  const items = await (await request(url.href)).json();
  return items.filter(hit => hit.type === 'b').map(hit => ({
    id:String(hit.id),title:hit.title,author:hit.author_name,year:hit.year,
  }));
}

function titleKey(title) {
  return title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
}

function similarity(query,title) {
  const a = titleKey(query), b = titleKey(title);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return .7 + .25*Math.min(a.length,b.length)/Math.max(a.length,b.length);
  const pairs = word => new Set(Array.from(word.slice(1),(_,i)=>word.slice(i,i+2)));
  const left = pairs(a), right = pairs(b);
  const common = [...left].filter(pair => right.has(pair)).length;
  return 2*common/Math.max(1,left.size+right.size);
}

async function searchBooks(query,start) {
  if (start) return searchPage(query,start);
  const main = query.normalize('NFKC').replace(/《([^》]+)》/g,'$1')
    .replace(/\([^()]+\)\s*$/,'').split(/[:：—]/)[0].trim();
  const compact = main.replace(/(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])/g,'');
  const terms = new Set([query,main,compact]);
  if (/^[\u3400-\u9fff]{5,}$/.test(compact)) {
    const length = Math.max(3,Math.ceil(compact.length/2));
    terms.add(compact.slice(0,length));
    terms.add(compact.slice(-length));
  }
  const found = new Map();
  let first, success = false;
  for (const term of terms) {
    if (!term || (term !== query && term.length < 2)) continue;
    let page;
    try { page = await searchPage(term,0); success = true; }
    catch (error) { if (error.message === 'DOUBAN_RATE_LIMIT' || /频繁|稍后/.test(error.message)) throw Error('DOUBAN_RATE_LIMIT'); page = {hits:[],next:null,limited:true}; }
    if (!first) first = page;
    const add = hits => {
      for (const hit of hits) if (!found.has(hit.id)) found.set(hit.id,hit);
    };
    const good = hits => hits.some(hit => similarity(query,hit.title) >= .7);
    if (term === query) add(page.hits);
    else add(page.hits.filter(hit => similarity(compact,hit.title) >= .4));
    if (!good(page.hits) || !page.hits.length) {
      try {
        const hits = await suggestions(term);
        success = true;
        add(term === query ? hits : hits.filter(hit => similarity(compact,hit.title) >= .4));
      } catch (error) { if (error.message === 'DOUBAN_RATE_LIMIT') throw error; }
    }
    if ([...found.values()].some(hit => titleKey(query) === titleKey(hit.title)) || good([...found.values()])) break;
    if (page.limited && !success) throw Error('豆瓣搜索暂不可用');
  }
  if (!success) throw Error('豆瓣搜索暂不可用');
  return {...first,hits:[...found.values()].sort((a,b)=>similarity(query,b.title)-similarity(query,a.title)),
    fuzzy:[...found.values()].some(hit=>!first.hits.some(item=>item.id===hit.id))};
}

const searchCache = new Map();
function registerDouban(entry) {
  ipcMain.handle('library:douban', async (event, mode, value, start = 0) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || frame.url !== entry || typeof value !== 'string' || value.length > 200) throw Error('无效查询');
    if (mode === 'search') {
      if (!Number.isSafeInteger(start) || start < 0) throw Error('无效页码');
      const key = JSON.stringify([value.trim().normalize('NFKC'),start]);
      const cached = searchCache.get(key);
      if (cached && cached.until > Date.now()) return cached.result;
      const result = await searchBooks(value.trim(),start);
      if (result.hits.length) {
        if (searchCache.size >= 256) searchCache.delete(searchCache.keys().next().value);
        searchCache.set(key,{result,until:Date.now()+30*60_000});
      }
      return result;
    }
    if (mode !== 'book' || !/^\d{1,12}$/.test(value)) throw Error('无效图书条目');
    const douban = 'https://book.douban.com/subject/' + value + '/';
    const html = await (await request(douban)).text();
    const meta = new Map();
    for (const m of html.matchAll(/<meta\s+property="([^"]+)"\s+content="([^"]*)"/gi)) {
      meta.set(m[1],[...(meta.get(m[1]) || []),plain(m[2])]);
    }
    if (!meta.get('og:title') || meta.get('og:type')?.[0] !== 'book') throw Error('无法读取豆瓣条目');
    let cover = '';
    try {
      const coverURL = new URL(meta.get('og:image')?.[0]);
      if (coverURL.protocol === 'https:' && /^img\d*\.doubanio\.com$/.test(coverURL.hostname)) {
        const image = nativeImage.createFromBuffer(Buffer.from(await (await request(coverURL.href,douban)).arrayBuffer()));
        if (!image.isEmpty()) {
          const thumbnail = image.getSize().height > 640 ? image.resize({height:640}) : image;
          cover = 'data:image/jpeg;base64,'+thumbnail.toJPEG(92).toString('base64');
        }
      }
    } catch { /* The book metadata is still available. */ }
    const info = html.split('id="info"')[1]?.split('</div>')[0] || '';
    const entries = info.split(/<br\s*\/?\s*>/i).map(s => plain(s).replace(/\s+/g,' '));
    const field = key => entries.map(s => s.match(new RegExp(key+'\\s*[:：]\\s*(.+)'))?.[1]).find(Boolean) || '';
    const published = field('出版时间') || field('出版年');
    return {published,title:meta.get('og:title')[0],author:(meta.get('book:author') || []).join(' / '),
      edition:[field('出版社'),published].filter(Boolean).join(' · '),pageCount:field('页数'),
      rating:html.match(/property="v:average"[^>]*>\s*(\d+(?:\.\d+)?)/)?.[1] || '',
      isbn:meta.get('book:isbn')?.[0] || '',douban,...(cover && {cover})};
  });
}
module.exports = {registerDouban};
