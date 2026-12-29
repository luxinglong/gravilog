const { test, expect } = require('@playwright/test');

async function open(page, options = {}) {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(({ fail, size, rich }) => {
    const old = { id: 'old', name: '旧目录' };
    const copy = { id: 'copy', name: 'Gravilog 2-test' };
    const encode = value => new TextEncoder().encode(JSON.stringify(value));
    window.json = data => JSON.parse(new TextDecoder().decode(data));
    const paragraph = (id, month, text) => '<p data-block-id="' + id + '"><span data-written-on="2026-' + month + '-01">' + text + '</span></p>';
    window.original = {
      doc: paragraph('a', '01', '甲') + paragraph('b', '02', '乙') + paragraph('c', '03', '丙') +
        (size ? Array.from({length: size}, (_, i) => paragraph('p' + i, '04', '文'.repeat(150))).join('') : ''),
      savedAt: '2026-12-01T12:00:00Z', profile: { username: '作者', usernameAt: 1 },
      dates: ['2026-01-01'], stats: {'2026-01-01': 1},
      todos: { '2026-01-01': [{ id: 'meeting', text: '会议', start: 600 }] },
    };
    window.files = { old: { 'diary.json': encode(original) }, copy: {} };
    if (rich) {
      const library = '<template data-library-book="{&quot;id&quot;:&quot;abc&quot;,&quot;title&quot;:&quot;书架&quot;}"></template>';
      const tasks = '<template data-gravilog-tasks="{&quot;tasks&quot;:[]}"></template>';
      files.old['diary.json'] = encode({
        version: 2, blocks: [
          {type:'html',html:original.doc},
          {type:'code',lang:'js',text:'a < b'},
          {type:'table',html:'<table><tbody><tr><td>表格</td></tr></tbody></table>'},
          {type:'image',assetId:'drawing'},
          {type:'html',html:library}, {type:'html',html:tasks},
        ], assets: {drawing:{type:'excalidraw',preview:'resources/drawing/preview.png',scene:'resources/drawing/scene.excalidraw.json'}},
        profile: original.profile,calendar:{todos:original.todos},stats:{dailyChars:original.stats,editDates:original.dates},
      });
      files.old['resources/drawing/preview.png'] = new Uint8Array([1,2,3]);
      files.old['resources/drawing/scene.excalidraw.json'] = encode({elements:[],source:'分片迁移'});
    }
    window.rev = { old: 'old1', copy: null };
    window.written = [];
    window.reads = [];
    window.selected = old;
    window.desktopDiarySync = {
      desktopDrafts: true,
      restore: async () => selected,
      createJournalCopy: async () => copy,
      remember: async id => { window.selected = id === 'copy' ? copy : old; },
      readDraft: async () => window.draft,
      saveDraft: async (_, snapshot) => { window.draft = snapshot; },
      clearDraft: async () => { window.draft = null; },
      revision: async id => rev[id],
      read: async (id, path) => {
        reads.push(path);
        let data = files[id][path] ?? null;
        if (fail === 'corrupt' && path.startsWith('parts/')) data = encode('broken');
        return { data, revision: rev[id] };
      },
      write: async (id, path, data, expected) => {
        if (path !== 'diary.json' && fail === 'disk') throw new Error('disk full');
        if (expected !== rev[id]) return { changed: true };
        written.push([id, path, data.length]);
        files[id][path] = data;
        if (path === 'diary.json') rev[id] = String(Number(rev[id]) + 1);
        if (fail === 'source') rev.old = 'old2';
        return { revision: rev[id] };
      },
    };
  }, options);
  page.on('dialog', dialog => dialog.accept());
  await page.goto('/index.html');
  await page.waitForFunction(() => syncReady && !document.getElementById('journalOpening'));
  await page.evaluate(() => openProfileSettings());
  await page.locator('#journalMigrate').click();
  await expect(page.locator('#profileDirectoryMessage')).toContainText(/已核对并切换|未切换目录/);
}

test('migrates to a separate directory and publishes only changed months before the root', async ({ page }) => {
  await open(page, {size: 1800});
  await expect(page.locator('#profileDirectoryName')).toHaveText('Gravilog 2-test');
  const result = await page.evaluate(async () => {
    const read = () => readSnapshotFromDirectoryHandle(nativeSyncDirectory(selected), {requireDiary:true});
    const before = await read();
    const root = json(files.copy['diary.json']);
    const migrated = !snapshotsDiffer(before, original);
    written.length = 0;
    const edit = {...before, doc:before.doc.replace('乙', '二')};
    await writeSnapshotToDirectoryHandle(directoryHandle, edit);
    const after = await read();
    return {migrated, parts:root.parts.length, changed:!snapshotsDiffer(edit,after),
      old:json(files.old['diary.json']).doc===original.doc, writes: written.map(w=>w[1]),
      full:files.old['diary.json'].length, sent:written.reduce((n,w)=>n+w[2],0)};
  });
  console.log('Migration and one edit (bytes)', result);
  expect(result).toMatchObject({migrated:true,changed:true,old:true});
  expect(result.writes).toEqual([expect.stringMatching(/^parts\/[a-f0-9]{64}\.json$/), 'diary.json']);
  expect(result.sent * 10).toBeLessThan(result.full);
});

for (const fail of ['disk','corrupt','source']) {
  test('never switches or overwrites the original on ' + fail, async ({ page }) => {
    await open(page, {fail});
    await expect(page.locator('#profileDirectoryMessage')).toContainText('未切换目录');
    expect(await page.evaluate(() => [selected.id,directoryHandle.id,written.some(w=>w[0]==='old'),
      json(files.old['diary.json']).doc===original.doc])).toEqual(['old','old',false,true]);
  });
}

test('a partial update cannot change the editor, a complete update preserves untouched nodes', async ({page}) => {
  await open(page);
  await page.evaluate(async () => {
    document.querySelector('#profileSettings').close();
    const other = nativeSyncDirectory(selected);
    const snapshot = await readSnapshotFromDirectoryHandle(other,{requireDiary:true});
    window.first = doc.firstChild;
    written.length=0;
    await writeSnapshotToDirectoryHandle(other,{...snapshot,doc:snapshot.doc.replace('乙','二')});
    window.part=written[0][1];
    window.missing=files.copy[part];
    delete files.copy[part];
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForFunction(() => reads.at(-1)===part);
  await expect(page.locator('#doc')).toHaveText('甲乙丙');
  expect(await page.evaluate(() => directoryHandle.revision)).toBe('1');
  await page.evaluate(() => { files.copy[part]=missing; window.dispatchEvent(new Event('focus')); });
  await expect(page.locator('#doc')).toHaveText('甲二丙');
  expect(await page.evaluate(() => [doc.firstChild===first,directoryHandle.revision])).toEqual([true,'2']);
});

test('independent concurrent edits merge and a conflicting paragraph goes to review', async ({page}) => {
  await open(page);
  await page.evaluate(async () => {
    document.querySelector('#profileSettings').close();
    window.otherEdit=async (from,to) => {
      const other=nativeSyncDirectory(selected);
      const base=await readSnapshotFromDirectoryHandle(other,{requireDiary:true});
      await writeSnapshotToDirectoryHandle(other,{...base,doc:base.doc.replace(from,to)});
    };
    await otherEdit('乙','电脑');
    doc.firstChild.firstChild.textContent='手机';
    doc.lastChild.firstChild.textContent='另一处';
    save();
    await fileWritePromise;
  });
  await expect(page.locator('#doc')).toHaveText('手机电脑另一处');
  expect(await page.evaluate(()=>[syncReady,hasPendingSync(),draft])).toEqual([true,false,null]);
  await page.evaluate(async () => {
    await otherEdit('电脑','远端');
    doc.children[1].firstChild.textContent='本机';
    save();
    await fileWritePromise;
  });
  await expect(page.locator('#mergeLocal')).toContainText('本机');
  await expect(page.locator('#mergeRemote')).toContainText('远端');
  expect(await page.evaluate(()=>draft.doc)).toContain('本机');
});

test('v2 canvas files, library, task metadata and rich text survive migration and portable export', async ({page}) => {
  await open(page,{rich:true});
  await expect(page.locator('#profileDirectoryName')).toHaveText('Gravilog 2-test');
  const result = await page.evaluate(async()=>{
    const read = handle => readSnapshotFromDirectoryHandle(nativeSyncDirectory(handle), {requireDiary:true});
    const old = await read({id:'old'});
    const current = await read(selected);
    const portable = snapshotToV2(current);
    return {same:!snapshotsDiffer(old,current),doc:current.doc,scene:portable.assets.drawing.scene.source};
  });
  expect(result.same).toBe(true);
  expect(result.scene).toBe('分片迁移');
  for(const text of ['data-library-book','data-gravilog-tasks','表格','a &lt; b','data:image/png;base64,AQID']) expect(result.doc).toContain(text);
});

test('sibling OneDrive desktop publications require review and retain the local draft', async ({page})=>{
  await open(page);
  await page.evaluate(async()=>{
    document.querySelector('#profileSettings').close();
    const parent=files.copy['diary.json'];
    const first=rev.copy;
    doc.firstChild.firstChild.textContent='已保存本机';
    save();
    await fileWritePromise;
    files.copy['diary.json']=parent;
    rev.copy=first;
    const sibling=nativeSyncDirectory(selected);
    const snapshot=await readSnapshotFromDirectoryHandle(sibling,{requireDiary:true});
    await writeSnapshotToDirectoryHandle(sibling,{...snapshot,doc:snapshot.doc.replace('甲','其他电脑')});
    rev.copy='another';
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('#mergeRemote')).toContainText('其他电脑');
  await expect(page.locator('#mergeLocal')).toContainText('已保存本机');
  expect(await page.evaluate(()=>draft.doc)).toContain('已保存本机');
});

test('a desktop restart can reconstruct a displaced local version from its last index', async ({page})=>{
  await open(page);
  await page.evaluate(async()=>{
    document.querySelector('#profileSettings').close();
    const parent=files.copy['diary.json'];
    const first=rev.copy;
    doc.firstChild.firstChild.textContent='关机前的内容';
    save();
    await fileWritePromise;
    files.copy['diary.json']=parent;
    rev.copy=first;
    const sibling=nativeSyncDirectory(selected);
    const snapshot=await readSnapshotFromDirectoryHandle(sibling,{requireDiary:true});
    await writeSnapshotToDirectoryHandle(sibling,{...snapshot,doc:snapshot.doc.replace('甲','后来传到的内容')});
    rev.copy='arrived-late';
    // Simulate a cold mount with no editor cache, only the last sync receipt.
    localSnapshotCache=null;
    directoryHandle=null;
    await restoreNativeMount();
  });
  await expect(page.locator('#mergeRemote')).toContainText('后来传到的内容');
  await expect(page.locator('#mergeLocal')).toContainText('关机前的内容');
  expect(await page.evaluate(()=>draft.doc)).toContain('关机前的内容');
});

test('calendar projection reads no body parts, and cannot advance the editor revision', async ({page}) => {
  await open(page,{size:2400});
  const result=await page.evaluate(async()=>{
    const originalRevision=directoryHandle.revision;
    const root=json(files.copy['diary.json']);
    const body='parts/'+root.parts[0].hash+'.json';
    delete files.copy[body];
    rev.copy='another-revision';
    reads.length=0;
    const partial=await readFileSnapshot({metadataOnly:true});
    const requested=reads.slice();
    let failed=false;
    try{await readFileSnapshot();}catch{failed=true;}
    return {requested,expected:['diary.json',...root.parts.slice(-3).map(ref=>'parts/'+ref.hash+'.json')],
      includesBody:'doc' in partial,same:originalRevision===directoryHandle.revision,failed,
      todos:partial.todos['2026-01-01'][0].text};
  });
  expect(result).toMatchObject({includesBody:false,same:true,failed:true,todos:'会议'});
  expect(result.requested).toEqual(result.expected);
});

test('long journals defer remote code highlighting without losing the offscreen text on save or export',async({page})=>{
  await open(page,{size:480});
  await page.evaluate(()=>{
    document.querySelector('#profileSettings').close();
    const docHTML=original.doc+'<pre data-block-id="code"><code class="language-python">print(232)</code></pre>';
    displayMountedSnapshot(normalizeSnapshot({...original,doc:docHTML}));
    doc.scrollTop=0;
  });
  const code=page.locator('#doc pre code.language-python').first();
  await expect(code).toHaveText('print(232)');
  expect(await page.evaluate(()=>!!deferredRendering)).toBe(true);
  await expect(code).not.toHaveClass(/hljs/);
  const snapshot=await page.evaluate(async()=>{
    doc.firstElementChild.firstElementChild.textContent='开头已修改';
    save();
    await fileWritePromise;
    const remote=await readFileSnapshot();
    return {saved:remote.doc.includes('print(232)'),edited:remote.doc.includes('开头已修改'),
      exported:JSON.stringify(snapshotToV2(remote)).includes('print(232)')};
  });
  expect(snapshot).toEqual({saved:true,edited:true,exported:true});
  await code.scrollIntoViewIfNeeded();
  await expect(code).toHaveClass(/hljs/);
});

test('only changed parts cross the desktop bridge and a warm edit skips old body hashing',async({page})=>{
  await open(page,{size:1800});
  const result=await page.evaluate(async()=>{
    const batches=[];
    desktopDiarySync.readJournalParts=async(id,refs)=>{
      batches.push(refs.length);
      return refs.map(ref=>files[id]['parts/'+ref.hash+'.json']);
    };
    desktopDiarySync.unchangedResources=async(_,paths)=>paths;
    const a=nativeSyncDirectory(selected);
    const initial=await readSnapshotFromDirectoryHandle(a);
    const first=batches.splice(0);
    const other=nativeSyncDirectory(selected);
    await readSnapshotFromDirectoryHandle(other);
    batches.length=0;
    const digest=crypto.subtle.digest.bind(crypto.subtle);
    const sizes=[];
    crypto.subtle.digest=(algo,data)=>{sizes.push(data.byteLength);return digest(algo,data)};
    try{await writeSnapshotToDirectoryHandle(other,{...initial,doc:initial.doc.replace('乙','新')});}
    finally{crypto.subtle.digest=digest;}
    const b=nativeSyncDirectory(a);
    const next=await readSnapshotFromDirectoryHandle(b);
    return {first,batches,bytes:sizes.reduce((n,m)=>n+m,0),changed:next.doc===initial.doc.replace('乙','新')};
  });
  console.log('SQLite bridge batches and incremental hash bytes',result);
  expect(result.first.length).toBe(1);
  expect(result.batches).toEqual([1]);
  expect(result.changed).toBe(true);
  expect(result.bytes).toBeLessThan(10000);
});

test('lazy image hints are local and existing loading attributes survive',async({page})=>{
  await open(page);
  const result=await page.evaluate(()=>{
    const html='<p data-block-id="a"><img src="data:image/png;base64,AQID"><img loading="eager"><img loading="lazy"></p>';
    displayMountedSnapshot(normalizeSnapshot({doc:html}));
    return {loading:Array.from(doc.querySelectorAll('img'),img=>img.loading),
      same:editorSnapshotHTML()===html,undo:snapshotHTML(captureSnapshot())===html};
  });
  expect(result).toEqual({loading:['lazy','eager','lazy'],same:true,undo:true});
});

test('phone folder cache requires unchanged provider metadata and verified bytes',async({page})=>{
  await open(page);
  const result=await page.evaluate(async()=>{
    const cache=new Map();
    const root=json(files.copy['diary.json']);
    const stamps=Object.fromEntries(root.parts.map(({hash,size})=>[hash,size+':one']));
    desktopDiarySync.partCache={
      stamps:()=>stamps,
      read:([,,hash],stamp)=>cache.get(hash+stamp),
      put:([,,hash],data,stamp)=>{cache.set(hash+stamp,data);return true}
    };
    const read=async()=>{
      reads.length=0;
      const snapshot=await readSnapshotFromDirectoryHandle(nativeSyncDirectory(selected));
      if(snapshot.doc!==original.doc)throw Error('Wrong diary');
      return reads.length-1;
    };
    const first=await read(),warm=await read();
    const {hash,size}=root.parts[0];
    stamps[hash]=size+':two';
    const changed=await read();
    cache.set(hash+stamps[hash],new Uint8Array(size));
    const damaged=await read();
    delete stamps[hash];
    delete files.copy['parts/'+hash+'.json'];
    let blocked=false;
    try{await read()}catch{blocked=true}
    return {first,warm,changed,damaged,blocked};
  });
  expect(result).toEqual({first:6,warm:0,changed:1,damaged:1,blocked:true});
});

test('a phone with the direct parent verifies the compact update, and ignores bad or unrelated hints',async ({page})=>{
  await open(page);
  const result=await page.evaluate(async()=>{
    const before=directoryHandle.journal;
    const changed={...original,doc:Array.from({length:24},(_,i)=>{
      const month=(2022+Math.floor(i/12))+'-'+String(i%12+1).padStart(2,'0');
      return '<p data-written-on="'+month+'-01">'+('手机与电脑同步'+i).repeat(250)+'</p>';
    }).join('')};
    await writeSnapshotToDirectoryHandle(directoryHandle,changed);
    const root=json(files.copy['diary.json']);
    const originalRoot=files.copy['diary.json'];
    const exercise=async (parent,id)=>{
      const phone=nativeSyncDirectory({...selected,journal:parent});
      phone.id=id;
      phone.offlineSync={};
      reads.length=0;
      const check=await readSnapshotFromDirectoryHandle(phone);
      if(check.doc!==changed.doc)throw Error('Wrong update');
      return reads.filter(name=>name.startsWith('parts/')).length;
    };
    const direct=await exercise(before,'direct');
    const unrelated=await exercise(null,'other');
    const {checksum,...index}=root;
    index.delta='AAAA';
    const bytes=value=>new TextEncoder().encode(JSON.stringify(value));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(index))),n=>n.toString(16).padStart(2,'0')).join('');
    files.copy['diary.json']=bytes({...index,checksum:hash});
    const corrupt=await exercise(before,'corrupt');
    files.copy['diary.json']=originalRoot;
    return {direct,unrelated,corrupt,hint:root.delta.length};
  });
  expect(result).toMatchObject({direct:3,unrelated:27,corrupt:27});
  expect(result.hint).toBeLessThanOrEqual(12288);
});

test('a mixed paragraph streams text before large images, preserving the exact writable document', async ({page})=>{
  await open(page);
  const result=await page.evaluate(async()=>{
    const src='data:image/png;base64,'+'A'.repeat(600000);
    const image='<img alt="1 > 0" src="'+src+'">';
    const doc='<p>开头'+image+'中间'+image.replace('1 > 0','2 > 1')+'结束</p>';
    await writeSnapshotToDirectoryHandle(directoryHandle,{...original,doc});
    const root=json(files.copy['diary.json']);
    const phone=nativeSyncDirectory({...selected,journal:null});
    phone.id='reading';
    phone.offlineSync={};
    reads.length=0;
    const source=await journalStore.reader(phone,root);
    const preview=await source.page(0);
    const requests=()=>reads.filter(name=>name.startsWith('parts/')).length;
    const first=requests();
    const loaded=await preview.images[1].load();
    const extra=requests()-first;
    const full=await readSnapshotFromDirectoryHandle(phone);
    return {first,extra,images:preview.images.length,pages:source.pages.length,
      text:preview.html.replace(/<img[^>]*>/g,''),image:loaded===src,exact:full.doc===doc};
  });
  expect(result).toEqual({first:3,extra:2,images:2,pages:1,text:'<p>开头中间结束</p>',image:true,exact:true});
});
