const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const desktopModule = path.join(__dirname, '..', 'desktop', 'sync-directory.cjs');
const entry = 'gravilog-preview://app/index.html';

async function setupDesktop(profile, directory, { windows, filesystem = fs } = {}) {
  const handlers = new Map();
  const electron = {
    BrowserWindow: { fromWebContents: () => null },
    dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [directory] }) },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
  };
  const module = { exports: {} };
  const source = await fs.readFile(desktopModule, 'utf8');
  vm.runInNewContext(source, {
    require: name => {
      if (name === './journal-db.cjs') return require('../desktop/journal-db.cjs');
      if (name === 'electron') return electron;
      if (name === 'node:fs/promises') return filesystem;
      if (name === 'node:timers/promises') return { setTimeout: async () => {} };
      return require(name);
    }, module, Uint8Array,
  }, { filename: desktopModule });
  module.exports.registerSyncDirectory(entry, profile, { windows });
  return (action, ...args) => handlers.get(`diary-sync:${action}`)({ senderFrame: { url: entry } }, ...args);
}

test('remembers the selected directory across restarts and refuses to write over a newer diary', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-sync-'));
  try {
    const file = path.join(directory, 'diary.json');
    await fs.writeFile(file, '{"doc":"first"}');
    const first = await setupDesktop(profile, directory);
    expect(await first('restore')).toBeNull();
    const chosen = await first('choose');
    await first('remember', chosen.id);

    const restarted = await setupDesktop(profile, directory);
    const restored = await restarted('restore');
    expect(restored.name).toBe(path.basename(directory));
    expect(chosen.displayPath).toBe(await fs.realpath(directory));
    expect(restored.displayPath).toBe(chosen.displayPath);
    expect(restored.id).not.toBe(chosen.id);
    const { data, revision } = await restarted('read', restored.id, 'diary.json');
    expect(data.toString()).toBe('{"doc":"first"}');

    await fs.writeFile(file, '{"doc":"changed on another device"}');
    const attempted = Buffer.from('{"doc":"local draft"}');
    expect(await restarted('write', restored.id, 'diary.json', attempted, revision)).toEqual({ changed: true });
    expect(await fs.readFile(file, 'utf8')).toBe('{"doc":"changed on another device"}');

    await fs.unlink(file);
    expect(await restarted('read', restored.id, 'diary.json')).toEqual({ data: null, revision: null });
    expect(await restarted('write', restored.id, 'diary.json', attempted, revision)).toEqual({ changed: true });
    await expect(fs.stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});


test.each([false, true])('Windows retries a locked diary without overwriting a concurrent edit (%s)', async (remoteEdit) => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-win-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-win-sync-'));
  const file = path.join(await fs.realpath(directory), 'diary.json');
  let attempts = 0;
  try {
    await fs.writeFile(file, '{"doc":"original"}');
    const filesystem = { ...fs, async rename(from, to) {
      if (to === file && ++attempts === 1) {
        if (remoteEdit) await fs.writeFile(file, '{"doc":"new remote version"}');
        throw Object.assign(new Error('File is locked'), { code: 'EPERM' });
      }
      return fs.rename(from, to);
    } };
    const ipc = await setupDesktop(profile, directory, { windows: true, filesystem });
    const selected = await ipc('choose');
    await ipc('remember', selected.id);
    const { revision } = await ipc('read', selected.id, 'diary.json');
    const result = await ipc('write', selected.id, 'diary.json', Buffer.from('{"doc":"my edit"}'), revision);
    expect(result.changed).toBe(remoteEdit);
    expect(attempts).toBe(remoteEdit ? 1 : 2);
    expect(await fs.readFile(file, 'utf8')).toBe(remoteEdit ? '{"doc":"new remote version"}' : '{"doc":"my edit"}');
    expect(await fs.readdir(directory)).toEqual(['diary.json']);
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test('keeps drafts across restarts and revalidates unchanged resources before skipping writes', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-sync-'));
  try {
    const api = await setupDesktop(profile, directory);
    const { id } = await api('choose');
    await api('remember', id);
    const draft = { doc: '<p>未同步日记</p>', stats: { '2026-12-15': 5 } };
    await api('recovery', id, draft);
    const restarted = await setupDesktop(profile, directory);
    const link = await restarted('restore');
    expect(await restarted('recovery', link.id)).toEqual(draft);
    await restarted('recovery', link.id, null);
    expect(await restarted('recovery', link.id)).toBeNull();

    const relative = 'resources/canvas_1-aabb/preview.png';
    const file = path.join(directory, relative);
    const check = () => restarted('resources', link.id, [relative]);
    expect(await check()).toEqual([]);
    const data = Buffer.from('preview');
    await restarted('write', link.id, relative, data, null);
    expect(await check()).toEqual([relative]);
    await fs.writeFile(file, 'other content');
    expect(await check()).toEqual([]);
    await restarted('write', link.id, relative, data, null);
    expect(await fs.readFile(file, 'utf8')).toBe('preview');
    await fs.unlink(file);
    expect(await check()).toEqual([]);
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test.each([false, true])('2.0 migration isolates old data and rejects unverified parts, Windows=%s', async windows => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-sync-'));
  try {
    const api = await setupDesktop(profile, directory, {windows});
    await fs.writeFile(path.join(directory, 'diary.json'), '{"doc":"original"}');
    const old = await api('choose');
    await api('remember', old.id);
    const rev = await api('revision', old.id);
    await expect(api('journal-copy', old.id, 'wrong')).rejects.toThrow();
    const copy = await api('journal-copy', old.id, rev);
    const part = Buffer.from('日记');
    const hash = require('node:crypto').createHash('sha256').update(part).digest('hex');
    const relative = 'parts/' + hash + '.json';
    expect(await api('write', copy.id, relative, part, null)).toMatchObject({changed:false});
    for (const path of [relative, 'parts/../diary.json', 'parts/anything.json']) {
      const write = api('write', copy.id, path, Buffer.from('invalid'), null);
      if (windows) expect((await write).error).toBeTruthy();
      else await expect(write).rejects.toThrow();
    }
    expect((await api('read', copy.id, relative)).data.equals(part)).toBe(true);
    expect((await api('restore')).id).toBe(old.id);
    expect(await api('revision', old.id)).toBe(rev);
    expect(await api('revision', copy.id)).toBeNull();
  } finally {
    await fs.rm(profile, {recursive:true,force:true});
    await fs.rm(directory, {recursive:true,force:true});
  }
});

const sha = data => require('node:crypto').createHash('sha256').update(data).digest('hex');
function fixture(parts, previous, step = 0) {
  const index = {
    format: 'gravilog-journal', version: 3, journal: 'a'.repeat(32), savedAt: String(step),
    parents: previous ? [previous.checksum, ...previous.parents].slice(0, 32) : [],
    parts: parts.map(bytes => ({ hash: sha(bytes), size: bytes.length })),
  };
  return { ...index, checksum: sha(JSON.stringify(index)) };
}

test.each([false,true])('SQLite reuses verified parts after restart and never hides a changed file (%s)', async windows => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-db-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-cache-'));
  try {
    const content = Buffer.from('日记');
    const hash = sha(content);
    const refs = [{ hash, size: content.length }];
    await fs.mkdir(path.join(directory,'parts'));
    const file = path.join(directory,'parts',hash+'.json');
    await fs.writeFile(file,content);
    await fs.writeFile(path.join(directory,'diary.json'),'{}');
    const first = await setupDesktop(profile,directory,{windows});
    const link = await first('choose');
    await first('remember',link.id);
    await first('parts',link.id,refs);
    let reads=0;
    const filesystem={...fs,open:(name,...rest)=>{
      if(name.endsWith(hash+'.json'))reads++;
      return fs.open(name,...rest);
    }};
    const next = await setupDesktop(profile,directory,{windows,filesystem});
    const {id}=await next('restore');
    const read=async()=>Buffer.from((await next('parts',id,refs))[0]);
    expect(await read()).toEqual(content);
    expect(reads).toBe(0);
    const db=require('../desktop/journal-db.cjs').open(profile);
    db.prepare('UPDATE cache SET bytes=?').run(Buffer.from('损坏'));
    db.close();
    expect(await read()).toEqual(content);
    expect(reads).toBe(1);
    await fs.writeFile(file,'文件已损坏');
    expect(await next('parts',id,refs)).toMatchObject({error:expect.stringContaining('校验失败')});
    await fs.unlink(file);
    expect(await next('parts',id,refs)).toMatchObject({error:expect.stringContaining('分片')});
  } finally {
    await fs.rm(profile,{recursive:true,force:true});
    await fs.rm(directory,{recursive:true,force:true});
  }
});

test.each([false,true])('a cloud file must stabilize before its verified bytes are cached (Windows=%s)', async windows => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-stamp-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-parts-'));
  try {
    const content = Buffer.from('日记');
    const hash = sha(content);
    const refs = [{hash,size:content.length}];
    const file = path.join(await fs.realpath(directory),'parts',hash+'.json');
    await fs.mkdir(path.dirname(file));
    await fs.writeFile(file,content);
    await fs.writeFile(path.join(directory,'diary.json'),'{}');
    let reads = 0, stamps = 0, moving = true;
    const filesystem = {...fs,
      async lstat(name,options) {
        const stat = await fs.lstat(name,options);
        if (name === file && options?.bigint && (moving || !stamps)) stat.ctimeNs += BigInt(++stamps);
        return stat;
      },
      open(name,...args) {
        if (name === file) reads++;
        return fs.open(name,...args);
      },
    };
    const api = await setupDesktop(profile,directory,{windows,filesystem});
    const {id} = await api('choose');
    expect(await api('parts',id,refs)).toMatchObject({error:expect.stringContaining('仍在变化')});
    expect(reads).toBe(2);
    moving = false;
    stamps = 0;
    expect(Buffer.from((await api('parts',id,refs))[0])).toEqual(content);
    expect(reads).toBe(4);
    expect(Buffer.from((await api('parts',id,refs))[0])).toEqual(content);
    expect(reads).toBe(4);
  } finally {
    await fs.rm(profile,{recursive:true,force:true});
    await fs.rm(directory,{recursive:true,force:true});
  }
});

// Run the renderer reader against the actual desktop IPC handlers. Advancing
// the fake clock lets a second client complete a download between attempts.
async function mountReader(api, link, onWait) {
  const bridge = {
    desktopDrafts:true,
    read:(...args)=>api('read',...args),
    readJournalParts:(...args)=>api('parts',...args),
    revision:id=>api('revision',id),
  };
  const status = {};
  const context = vm.createContext({
    window:{desktopDiarySync:bridge}, link, storageMode:'directory',
    document:{getElementById:()=>({addEventListener(){}}),querySelector:()=>status},
    TextDecoder, TextEncoder, Uint8Array, File, DOMException, crypto:require('node:crypto').webcrypto,
    setTimeout(resolve,delay){onWait(delay).then(resolve);},
  });
  for (const name of ['schema','native-sync','journal','file-store','storage-sync']) {
    const source = await fs.readFile(path.join(__dirname,'../src/storage',name+'.js'),'utf8');
    vm.runInContext(source,context,{filename:name+'.js'});
  }
  vm.runInContext('directoryHandle=nativeSyncDirectory(link)',context);
  return {bridge, status, context, read:()=>vm.runInContext('readMountSnapshot(true,true)',context)};
}

test('desktop mount retries a missing part and a newer index, never publishing a partial journal', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-mount-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-download-'));
  try {
    const part = (kind,value)=>Buffer.from(JSON.stringify({kind,value}));
    const first = part('body','<p>old</p>'), latest = part('body','<p>latest</p>');
    const rest = [part('calendar',{}),part('writing',{dates:[],stats:{}}),part('profile',null)];
    const root = fixture([first,...rest]), updated = fixture([latest,...rest],root,1);
    const index = path.join(directory,'diary.json');
    const file = bytes=>path.join(directory,'parts',sha(bytes)+'.json');
    await fs.mkdir(path.join(directory,'parts'));
    for (const bytes of rest) await fs.writeFile(file(bytes),bytes);
    await fs.writeFile(index,JSON.stringify(root));
    const api = await setupDesktop(profile,directory);
    const link = await api('choose');
    let retries = 0;
    const reader = await mountReader(api,link,async()=>{
      if (++retries === 1) await fs.writeFile(file(first),first);
    });
    const batch = reader.bridge.readJournalParts;
    reader.bridge.readJournalParts = async (...args)=>{
      const result = await batch(...args);
      if (!result.error && retries === 1) {
        await fs.writeFile(file(latest),latest);
        await fs.writeFile(index,JSON.stringify(updated));
      }
      return result;
    };
    expect((await reader.read()).doc).toBe('<p>latest</p>');
    expect(retries).toBe(2);
    expect(reader.context.directoryHandle.journal.checksum).toBe(updated.checksum);
    expect(reader.status.textContent).toContain('自动重试');

    const revision = reader.bridge.revision;
    reader.bridge.revision = async id=>{
      reader.bridge.revision = revision;
      return {error:'云盘忙，请稍后再试。'};
    };
    expect((await reader.read()).doc).toBe('<p>latest</p>');
    expect(retries).toBe(3);

    await fs.writeFile(file(latest),'broken');
    retries = 0;
    const failed = await mountReader(api,link,async()=>{ retries++; });
    await expect(failed.read()).rejects.toMatchObject({name:'DiarySyncUnavailable',message:expect.stringContaining('校验失败')});
    expect(retries).toBe(3);
    expect(failed.context.directoryHandle.journal).toBeUndefined();
    expect(await fs.readFile(index,'utf8')).toBe(JSON.stringify(updated));
    expect(await fs.readFile(file(latest),'utf8')).toBe('broken');
    failed.bridge.read = async ()=>({error:'目录已更换',retryable:false});
    await expect(failed.read()).rejects.toMatchObject({message:'目录已更换'});
    expect(retries).toBe(3);
  } finally {
    await fs.rm(profile,{recursive:true,force:true});
    await fs.rm(directory,{recursive:true,force:true});
  }
});

test('retirement requires grace and continuous history, resets on re-use, fork or journal switch',async()=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-retention-'));
  const {open,observe,grace}=require('../desktop/journal-db.cjs');
  const db=open(profile);
  try{
    const old=Buffer.from('old'),current=Buffer.from('live');
    let root=fixture([old,current,current]);
    const next=(step,now=0,body=current)=>{
      root=fixture([body,current,current],root,step);
      return observe(db,'one',root,now);
    };
    observe(db,'one',root,0);
    for(let i=1;i<=32;i++)expect(next(i)).toEqual([]);
    expect(observe(db,'one',root,grace)).toEqual([]);
    expect(next(33,grace-1)).toEqual([]);
    expect(observe(db,'one',root,grace)).toEqual([sha(old)]);
    expect(next(34,grace,old)).toEqual([]);
    expect(next(35,grace)).toEqual([]);
    for(let i=36;i<69;i++)expect(next(i,grace)).toEqual([]);
    expect(observe(db,'one',root,2*grace)).toEqual([sha(old)]);
    expect(observe(db,'one',fixture([current,current,current]),2*grace)).toEqual([]);
    expect(observe(db,'two',root,2*grace)).toEqual([]);
  }finally{
    db.close();
    await fs.rm(profile,{recursive:true,force:true});
  }
});

test('automatic archive pauses for drafts, conflicts and changed roots, preserves unknown files and recovers a rollback',async()=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-gc-'));
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-history-'));
  try{
    const {open,observe}=require('../desktop/journal-db.cjs');
    const source=path.join(directory,'diary.json');
    const parts=path.join(directory,'parts');
    const old=Buffer.from('{"kind":"body","value":"原文"}'),live=Buffer.from('{"kind":"body","value":"新内容"}');
    const other=Buffer.from('未提交');
    const file=bytes=>path.join(parts,sha(bytes)+'.json');
    await fs.mkdir(parts);
    for(const bytes of [old,live,other]){
      await fs.writeFile(file(bytes),bytes);
      await fs.utimes(file(bytes),100,100);
    }
    const initial=fixture([old,live,live,live]);
    let root=initial;
    const db=open(profile);
    const {dev,ino}=await fs.stat(directory);
    const scope=sha(JSON.stringify([await fs.realpath(directory),dev,ino]));
    observe(db,scope,root,1);
    for(let i=1;i<=34;i++){
      root=fixture([live,live,live,live],root,i);
      observe(db,scope,root,1);
    }
    db.close();
    await fs.writeFile(source,JSON.stringify(root));
    const api=await setupDesktop(profile,directory);
    const {id}=await api('choose');
    await api('remember',id);
    const expected=await api('revision',id);
    const collect=()=>api('maintain',id,expected);
    await api('recovery',id,{doc:'未保存'});
    await collect();
    expect(await fs.readFile(file(old))).toEqual(old);
    await api('recovery',id,null);
    const conflict=path.join(directory,'diary-copy.json');
    await fs.writeFile(conflict,'{}');
    await collect();
    expect(await fs.readFile(file(old))).toEqual(old);
    await fs.unlink(conflict);
    await api('maintain',id,'stale');
    expect(await fs.readFile(file(old))).toEqual(old);
    await collect();
    await expect(fs.stat(file(old))).rejects.toMatchObject({code:'ENOENT'});
    expect(await fs.readFile(file(live))).toEqual(live);
    expect(await fs.readFile(file(other))).toEqual(other);
    expect(await api('revision',id)).toBe(expected);
    await fs.writeFile(source,JSON.stringify(initial));
    const restored=await api('parts',id,initial.parts);
    expect(Buffer.from(restored[0])).toEqual(old);
    expect(await fs.readFile(file(old))).toEqual(old);
  }finally{
    await fs.rm(profile,{recursive:true,force:true});
    await fs.rm(directory,{recursive:true,force:true});
  }
});

test('an unreadable SQLite cache never prevents verified disk reads',async()=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-broken-db-'));
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'gravilog-fallback-'));
  try{
    await fs.writeFile(path.join(profile,'journal.sqlite'),'not a database');
    const data=Buffer.from('可恢复');
    await fs.mkdir(path.join(directory,'parts'));
    await fs.writeFile(path.join(directory,'parts',sha(data)+'.json'),data);
    await fs.writeFile(path.join(directory,'diary.json'),'{}');
    const api=await setupDesktop(profile,directory);
    const {id}=await api('choose');
    expect(Buffer.from((await api('parts',id,[{hash:sha(data),size:data.length}]))[0])).toEqual(data);
  }finally{
    await fs.rm(profile,{recursive:true,force:true});
    await fs.rm(directory,{recursive:true,force:true});
  }
});

test('Windows block checkpoints stay atomic, standalone and scoped to an acknowledged version', async () => {
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-block-profile-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'gravilog-block-sync-'));
  try {
    const api = await setupDesktop(profile, directory, { windows: true });
    const { id } = await api('choose');
    await api('remember', id);
    const parts = ['<p>文"字\\\n</p>', '<p>原文</p>', '<img src="' + 'X'.repeat(150000) + '">', '🪐'];
    const meta = { dates: ['2026-01-01'], stats: {}, todos: {}, profile: null, savedAt: 'first' };
    const first = await api('recovery-blocks', id, { base: null, start: 0, tail: 0, insert: parts, meta });
    expect(await api('recovery', id)).toEqual({ ...meta, doc: parts.join('') });
    await api('recovery', id, null);
    const change = { base: first, start: 1, tail: 2, insert: ['<p>修改</p>', '<p>中文</p>'], meta: { ...meta, savedAt: 'second' } };
    const second = await api('recovery-blocks', id, change);
    const expected = { ...change.meta, doc: parts[0] + change.insert.join('') + parts.slice(2).join('') };
    expect(await api('recovery', id)).toEqual(expected);
    expect(await api('recovery-blocks', id, change)).toBeNull();
    await expect(api('recovery-blocks', id, { ...change, base: second, tail: 100 })).rejects.toThrow('Invalid recovery range');
    const restarted = await setupDesktop(profile, directory, { windows: true });
    const link = await restarted('restore');
    expect(await restarted('recovery-blocks', link.id, { ...change, base: second })).toBeNull();
    expect(await restarted('recovery', link.id)).toEqual(expected);
  } finally {
    await fs.rm(profile, { recursive: true, force: true });
    await fs.rm(directory, { recursive: true, force: true });
  }
});
