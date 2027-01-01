// ===== File Storage =====
let pausedDirectorySave=null;
const hasFSAP=!!desktopDirectoryAPI||'showOpenFilePicker' in window||'showDirectoryPicker' in window;
function usingDirectoryStorage(){return storageMode==='directory'&&!!directoryHandle}
async function ensureDirectoryDiaryHandle(create){
  if(!directoryHandle)return null;
  fileHandle=await directoryHandle.getFileHandle('diary.json',{create:!!create});
  return fileHandle;
}
function setMountBusy(busy){
  const primary=document.getElementById('mountPrimary'),choose=document.getElementById('mountChoose');
  committingSelection=busy;
  if(primary)primary.disabled=busy;
  if(choose)choose.disabled=busy;
  document.querySelectorAll('#mountConflict button,#mergeView button').forEach(btn=>btn.disabled=busy);
}
function setConflictActions(show){
  const el=document.getElementById('mountConflict');
  if(el)el.classList.toggle('show',!!show);
  const panel=document.getElementById('mountPanel');
  if(panel)panel.classList.toggle('merge-mode',!!show);
  const merge=document.getElementById('mergeView');
  if(merge)merge.classList.toggle('show',!!show);
}
function setMountMsg(msg,isErr){
  const el=document.getElementById('mountMsg');
  if(!el)return;
  el.textContent=msg||'';
  el.classList.toggle('err',!!isErr);
}
function setMountFileText(text){
  const el=document.getElementById('mountFile');
  if(el)el.textContent=text;
}
function prepareMountGate(hasLast){
  const primary=document.getElementById('mountPrimary'),choose=document.getElementById('mountChoose');
  const directory=desktopDirectoryAPI||'showDirectoryPicker' in window;
  const copy=document.querySelector('.mount-copy');
  if(!document.body.classList.contains('android-app'))copy.hidden=hasLast||!hasFSAP;
  if(primary)primary.textContent=hasLast?'加载上次同步位置':directory?'选择同步目录':'选择日记文件';
  if(!directory&&hasFSAP)copy.textContent='选择已有的 diary.json 文件，授权后即可继续写作。';
  if(primary)primary.hidden=!hasFSAP;
  if(choose)choose.style.display=hasLast&&desktopDirectoryAPI?'':'none';
  setConflictActions(false);
}
function updateEditorEditability(){
  expandEditor(false);
  doc.setAttribute('contenteditable',String(syncReady&&!editorReadOnly&&!document.getElementById('journalOpening')?.open));
}
function unlockEditor(){
  syncReady=true;
  mountConflict=null;
  mergeEdited=false;
  setConflictActions(false);
  document.getElementById('mountGate').classList.add('hide');
  document.body.classList.remove('mounting');
  updateEditorEditability();
  updateStorStatus(fileWritable);
  for(const id of ['mergeLocal','mergeRemote','mergeEditor'])document.getElementById(id)?.replaceChildren();
  // A phone refresh must not steal focus from the avatar menu or open the keyboard.
  if(doc.isContentEditable&&!document.body.classList.contains('android-app'))doc.focus();
  notifyTaskChange();
  if(directoryHandle?.offlineSync&&latestFileSnapshot)queueFileWrite();
}
function rememberConflictBackup(local,remote){
  try{
    if(local.doc.length+remote.doc.length>=500000){
      localStorage.removeItem(CONFLICT_BACKUP_KEY);
      return;
    }
    const payload=JSON.stringify({local,remote,createdAt:new Date().toISOString()});
    if(payload.length<500000)localStorage.setItem(CONFLICT_BACKUP_KEY,payload);
    else localStorage.removeItem(CONFLICT_BACKUP_KEY);
  }catch(e){}
}
function lockEditorForSync(){
  syncReady=false;
  updateEditorEditability();
  document.getElementById('mountGate').classList.remove('hide');
  document.body.classList.add('mounting');
  notifyTaskChange();
}
function showMountConflict(local,remote){
  mountConflict={local,remote};
  if(directoryHandle?.offlineSync)mountConflict.calendar=directoryHandle.offlineSync.reviewCalendar(directoryHandle,local,remote);
  rememberConflictBackup(local,remote);
  lockEditorForSync();
  setConflictActions(true);
  renderMergeConflict(local,remote);
  setMountFileText('本地草稿和同步文件的内容不同');
  setMountMsg('为避免多设备内容互相覆盖，已暂停自动同步。请核对两份内容，编辑合并版本后再保存。',true);
}
function htmlBlocks(html){
  const tpl=document.createElement('template');
  tpl.innerHTML=html||'';
  tpl.content.querySelectorAll(TASK_METADATA).forEach(el=>el.remove());
  tpl.content.querySelectorAll('[contenteditable]').forEach(el=>el.removeAttribute('contenteditable'));
  tpl.content.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=true);
  const nodes=Array.from(tpl.content.childNodes).filter(n=>n.nodeType!==3||n.textContent.trim());
  if(!nodes.length)return [];
  return nodes.map(node=>{
    const wrap=document.createElement('div');
    wrap.appendChild(node.cloneNode(true));
    return {html:wrap.innerHTML,text:(wrap.textContent||'').replace(/\s+/g,' ').trim()};
  });
}
function matchedBlockIndexes(base,other){
  const matched=new Set();
  let i=0,j=0,m=base.length,n=other.length;
  const equal=(a,b)=>base[a].text&&base[a].text===other[b].text;
  while(i<m&&j<n&&equal(i,j)){matched.add(i++);j++}
  while(i<m&&j<n&&equal(m-1,n-1)){matched.add(--m);n--}
  if(i===m||j===n)return matched;
  // Bound the exact diff to 4 MiB. For larger changes highlight conservatively
  // with an ordered scan. This affects highlighting only, never the merged text.
  if((m-i+1)*(n-j+1)>1000000){
    const positions=new Map();
    for(let k=n-1;k>=j;k--){
      const text=other[k].text;
      if(!text)continue;
      if(!positions.has(text))positions.set(text,[]);
      positions.get(text).push(k);
    }
    for(;i<m;i++){
      const indexes=positions.get(base[i].text);
      while(indexes?.length&&indexes.at(-1)<j)indexes.pop();
      if(indexes?.length){matched.add(i);j=indexes.pop()+1}
    }
    return matched;
  }
  const width=n-j+1,dp=new Uint32Array((m-i+1)*width);
  const startRow=i,startColumn=j;
  const index=(a,b)=>(a-startRow)*width+(b-startColumn);
  for(let a=m-1;a>=i;a--)for(let b=n-1;b>=j;b--){
    const k=index(a,b);
    dp[k]=equal(a,b)?dp[k+width+1]+1:Math.max(dp[k+width],dp[k+1]);
  }
  while(i<m&&j<n){
    const k=index(i,j);
    if(equal(i,j)){matched.add(i++);j++}
    else if(dp[k+width]>=dp[k+1])i++;
    else j++;
  }
  return matched;
}
function diffPaneHTML(baseHtml,otherHtml,side){
  const base=htmlBlocks(baseHtml),other=htmlBlocks(otherHtml),matched=matchedBlockIndexes(base,other);
  if(!base.length)return '<div class="merge-line diff-'+(side==='local'?'del':'add')+'">空</div>';
  return base.map((block,i)=>{
    const cls=matched.has(i)?'same':(side==='local'?'diff-del':'diff-add');
    return '<div class="merge-line '+cls+'">'+block.html+'</div>';
  }).join('');
}
function mergeDates(a,b){return Array.from(new Set([...(a&&a.dates||[]),...(b&&b.dates||[])])).sort()}
function mergeStats(a,b){
  const out={},as=normalizeStats(a&&a.stats),bs=normalizeStats(b&&b.stats);
  Array.from(new Set([...Object.keys(as),...Object.keys(bs)])).forEach(k=>out[k]=Math.max(as[k]||0,bs[k]||0));
  return out;
}
function mergeTodos(a,b){
  const out={},as=normalizeTodos(a&&a.todos),bs=normalizeTodos(b&&b.todos);
  Array.from(new Set([...Object.keys(as),...Object.keys(bs)])).forEach(date=>{
    const byId=new Map();
    [...(as[date]||[]),...(bs[date]||[])].forEach(item=>byId.set(item.id,item));
    out[date]=Array.from(byId.values());
  });
  return out;
}
function renderMergeConflict(local,remote){
  const localPane=document.getElementById('mergeLocal'),remotePane=document.getElementById('mergeRemote'),editor=document.getElementById('mergeEditor');
  if(localPane)localPane.innerHTML=diffPaneHTML(local.doc||'',remote.doc||'','local');
  if(remotePane)remotePane.innerHTML=diffPaneHTML(remote.doc||'',local.doc||'','remote');
  if(editor){
    editor.innerHTML=local.doc||'';
    normalizeEditorTypography(editor);
  }
}
function loadMergeFrom(source){
  if(!mountConflict)return;
  const editor=document.getElementById('mergeEditor');
  if(!editor)return;
  editor.innerHTML=(source==='remote'?mountConflict.remote:mountConflict.local).doc||'';
  normalizeEditorTypography(editor);
  editor.focus();
}
async function confirmMergedConflict(){
  if(!mountConflict)return false;
  const editor=document.getElementById('mergeEditor');
  if(!editor)return false;
  try{
    setMountBusy(true);
    normalizeEditorTypography(editor);
    const todos=mountConflict.calendar?mountConflict.calendar():mergeTodos(mountConflict.local,mountConflict.remote);
    if(!todos){
      setMountMsg('请先选择冲突日程要保留的版本。',true);
      return false;
    }
    const snapshot={
      doc:mergeDiaryTaskMetadata(editor.innerHTML,mountConflict.remote,mountConflict.local),
      dates:mergeDates(mountConflict.local,mountConflict.remote),
      stats:mergeStats(mountConflict.local,mountConflict.remote),
      todos,
      profile:mergeProfiles(mountConflict.local.profile,mountConflict.remote.profile),
      savedAt:new Date().toISOString()
    };
    if(!await applyMountedSnapshot(snapshot,true))return false;
    unlockEditor();
    return true;
  }catch(e){
    console.error('保存合并版本失败',e);
    setMountMsg('保存合并版本失败，请重试。',true);
    return false;
  }finally{
    setMountBusy(false);
  }
}
// Syncing a calendar or profile does not invalidate editor history. For a
// plain paragraph update, replace only the affected DOM nodes. Complex edits
// still use the regular task, library and rich text initialization pipeline.
function patchJournalBody(previous, next) {
  if (!previous || editWindow || composingStats || activeTex) return false;
  if (previous.doc === next.doc) return true;
  const parse = html => {
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    return Array.from(tpl.content.childNodes);
  };
  const before = parse(previous.doc), after = parse(next.doc);
  const liveBlocks = Array.from(diaryBlocks());
  if (before.length !== after.length || before.length !== liveBlocks.length) return false;
  const replacements = [];
  for (let i = 0; i < before.length; i++) {
    const a = before[i], b = after[i], live = liveBlocks[i];
    if (a.nodeName !== 'P' || b.nodeName !== 'P' || a.outerHTML !== live.outerHTML ||
        !a.dataset.blockId || a.dataset.blockId !== b.dataset.blockId) return false;
    if (a.outerHTML !== b.outerHTML) {
      if (a.querySelector('*:not(span)') || b.querySelector('*:not(span)') || a.dataset.taskId || b.dataset.taskId) return false;
      replacements.push([live, b]);
    }
  }
  for (const [live, replacement] of replacements) {
    live.replaceWith(replacement);
    renderEditorBlock(replacement);
  }
  resetWritingBaseline();
  resetUndoHistory();
  return true;
}
function applyJournalUpdate(snapshot, previous) {
  displayMountedSnapshot(snapshot, previous);
  rememberSyncedSnapshot(snapshot);
  setPendingSync(false);
}
function displayMountedSnapshot(snapshot,previous){
  // The selected version supersedes the failed write, including its delayed callbacks.
  editVersion++;
  cancelDraftTimers();
  clearTimeout(fileRetryTimer);
  fileRetryTimer=null;
  latestFileSnapshot=null;
  pendingWritingChars.clear();
  try{localStorage.removeItem(CONFLICT_BACKUP_KEY)}catch(e){}
  snapshot=trySaveLocalSnapshot(snapshot);
  diaryProfile.apply(snapshot.profile);
  if (!patchJournalBody(previous, snapshot)) {
    loadDiaryDocument(snapshot.doc);
    resetWritingBaseline();
    renderAllContent();
    resetUndoHistory();
  }
  renderCal();
  updateStorStatus(fileWritable);
  return snapshot;
}
async function applyMountedSnapshot(snapshot,writeBack,previous){
  if(!writeBack&&directoryHandle?.offlineSync)await directoryHandle.offlineSync.accept(directoryHandle,snapshot);
  snapshot=displayMountedSnapshot(snapshot,previous);
  if(writeBack){
    setPendingSync(true);
    if(directoryHandle?.offlineSync&&mountConflict){
      await directoryHandle.offlineSync.stageResolution(directoryHandle,snapshot,mountConflict.remote);
      return true;
    }
    const wrote=await writeToHandle(snapshot);
    if(!wrote)return false;
  }else{
    latestFileSnapshot=null;
    if(directoryHandle?.nativeSync)await clearRecoveryDraft(directoryHandle.id);
    unsavedRecovery=null;
    rememberSyncedSnapshot(snapshot);
    setPendingSync(false);
  }
  return true;
}
async function resolveMountConflict(source){
  if(!mountConflict)return false;
  try{
    setMountBusy(true);
    const useLocal=source==='local';
    const snapshot=useLocal?mountConflict.local:mountConflict.remote;
    if(!await applyMountedSnapshot(snapshot,useLocal))return false;
    unlockEditor();
    return true;
  }catch(e){
    console.error('解决同步冲突失败',e);
    setMountMsg('处理冲突失败，请重试。',true);
    return false;
  }finally{
    setMountBusy(false);
  }
}
async function initStartupMount(){
  if(desktopDirectoryAPI){
    const gate=document.getElementById('mountGate');
    gate.classList.add('checking');
    setMountBusy(true);
    try{await withJournalOpening(restoreNativeMount)}
    finally{gate.classList.remove('checking');setMountBusy(false)}
    return;
  }
  const lastName=localStorage.getItem(HANDLE_NAME_KEY);
  prepareMountGate(!!lastName);
  setMountFileText(lastName?'正在检查上次同步文件: '+lastName:'正在检查同步文件记录...');
  setMountMsg('');
  try{renderCal()}catch(e){console.error('日历渲染失败',e)}
  const timer=setTimeout(()=>{
    if(!fileHandle){
      prepareMountGate(!!lastName);
      setMountFileText(lastName?'上次文件名: '+lastName:'');
      setMountMsg(lastName?'读取上次同步位置超时，请重试。':'',!!lastName);
    }
  },1800);
  try{await restoreHandle()}finally{clearTimeout(timer)}
}
async function restoreNativeMount(){
  try{
    const link=await desktopDirectoryAPI.restore();
    if(link)return await mountNativeLocation(link);
    if(desktopDirectoryAPI.legacyFallback)return await restoreHandle();
    prepareMountGate(false);
    setMountFileText('');
    setMountMsg(localStorage.getItem(HANDLE_NAME_KEY)?'升级后请选择一次原同步目录，以后会自动连接。':'');
    return false;
  }catch(error){
    console.error('无法恢复桌面同步设置',error);
    prepareMountGate(false);
    setMountMsg('无法读取同步设置，请重新选择目录。',true);
    return false;
  }
}
function mountNativeLocation(link,options){
  return withJournalOpening(()=>readNativeLocation(link,options));
}
// A cloud client can publish the index first or replace it during a read.
// Retry only the read, always starting at diary.json. Never repeat an
// initialization, conflict decision, draft removal or write.
async function readMountSnapshot(opening, retry){
  const delays=retry?[250,700,1600]:[];
  for(let attempt=0;;attempt++){
    try{
      return await readFileSnapshot({reconcile:true,opening});
    }catch(error){
      if(attempt>=delays.length||error.retryable===false||
         !['DiarySyncUnavailable','NotFoundError','SyntaxError'].includes(error.name))throw error;
      const status=document.querySelector('#journalOpening [role="status"]');
      if(status)status.textContent='正在等待云盘同步，自动重试 '+(attempt+1)+'/'+delays.length+'…';
      await new Promise(resolve=>setTimeout(resolve,delays[attempt]));
    }
  }
}
async function readNativeLocation(link,{remember=false,initialize=false,protectLocal=false,copyExistingDiary=false,candidate,snapshot}={}){
  if(unsavedRecovery&&directoryHandle?.id!==link.id){
    setMountMsg('恢复草稿尚未保存，请先重试原目录或导出当前日记。',true);
    return false;
  }
  pausedDirectorySave=null;
  lockEditorForSync();
  directoryHandle=candidate||nativeSyncDirectory(link);
  fileHandle=null;
  storageMode='directory';
  fileWritable=false;
  prepareMountGate(true);
  setMountFileText('正在检查同步目录：'+link.name);
  setMountMsg('');
  try{
    const recoveryDraft=await desktopDirectoryAPI.readDraft(link.id);
    if(!candidate&&!remember&&!protectLocal&&!unsavedRecovery&&directoryHandle.offlineSync&&
       await directoryHandle.offlineSync.restore(directoryHandle,recoveryDraft))return true;
    let local=unsavedRecovery||recoveryDraft||getLocalSnapshot();
    let remote;
    try{
      const opening=!recoveryDraft&&!unsavedRecovery&&!hasPendingSync();
      const retry=desktopDirectoryAPI.desktopDrafts&&!initialize&&!candidate&&!directoryHandle.offlineSync;
      remote=snapshot||await readMountSnapshot(opening,retry);
    }
    catch(error){
      if(!initialize||error.name!=='NotFoundError'||(!copyExistingDiary&&(snapshotHasContent(local)||hasPendingSync())))throw error;
      remote=copyExistingDiary?local:createEmptySnapshot();
      fileWritable=true;
      if(!await writeToHandle(remote,{retrySave:false}))return false;
    }
    const baseline=getLastSyncedSnapshot();
    let fork=candidate && journalStore.diverged(link.journal,candidate.journal);
    if(!candidate&&!remember&&!recoveryDraft&&!unsavedRecovery&&desktopDirectoryAPI.desktopDrafts&&
       directoryHandle.journal&&baseline?.journal?.journal===directoryHandle.journal.journal){
      await journalStore.validate(baseline.journal);
      if(journalStore.diverged(baseline.journal,directoryHandle.journal)){
        // Read the old parts separately. Only the freshly mounted handle can
        // authorize a resolution against the current root.
        const prior=nativeSyncDirectory(link,directoryHandle.revision);
        local=await journalStore.read(prior,baseline.journal,{verify:true});
        fork=true;
      }
    }
    const different=snapshotsDiffer(local,remote);
    if(different&&recoveryDraft&&!remember&&desktopDirectoryAPI.retrySave&&baseline&&
      !snapshotChangedSinceBaseline(remote,baseline)){
      fileWritable=true;
      if(!await applyMountedSnapshot(local,true))return false;
      latestFileSnapshot=null;
      unlockEditor();
      return true;
    }
    const hasContent=snapshotHasContent(local);
    // A desktop pending marker alone is not a recoverable document.
    const pending=hasPendingSync()&&(!usesDesktopDrafts()||local.savedAt||hasContent);
    const conflict=different&&(fork||unsavedRecovery||recoveryDraft||pending||
      hasContent&&(protectLocal||snapshotChangedSinceBaseline(local,baseline)));
    if(conflict&&fork&&!recoveryDraft)await desktopDirectoryAPI.saveDraft(link.id,local);
    if(conflict&&protectLocal){
      // An unrelated diary selected on this device has no common ancestor with
      // a previously visited cloud folder. A restart must still require review.
      if(directoryHandle.offlineSync)await directoryHandle.offlineSync.forgetBase(link.id);
      await desktopDirectoryAPI.saveDraft(link.id,local);
    }
    if(remember)await desktopDirectoryAPI.remember(link.id);
    fileWritable=true;
    if(conflict){
      showMountConflict(local,remote);
      return false;
    }
    const previous = candidate?.journal && candidate.journal.journal === link.journal?.journal && !remember
      ? link.journalBase : null;
    await applyMountedSnapshot(remote,false,previous);
    unlockEditor();
    return true;
  }catch(error){
    console.error('桌面同步目录读取失败',error);
    fileWritable=false;
    updateStorStatus(false);
    setMountFileText('同步目录：'+link.name);
    const message=error.name==='DiarySyncUnavailable'?error.message:desktopDirectoryAPI.syncError?.(link.id,error);
    const fallback=error.name==='NotFoundError'?'找不到 diary.json。请确认原目录已同步到本机后重试。':
      error.name==='SyntaxError'?'日记文件格式不完整。请等待云盘同步完成后重试。':
      '无法打开日记。请检查原同步目录和本机存储空间后重试。';
    setMountMsg(message||fallback,true);
    return false;
  }
}
async function restoreHandle(){
  if(!hasFSAP){
    updateStorStatus(false);
    prepareMountGate(false);
    setMountFileText('当前浏览器不支持文件挂载，请使用 Chrome 或 Edge。');
    setMountMsg('无法进入文件同步模式。',true);
    return false;
  }
  try{
    const db=await openHandleDB();
    const item=await getHandleRecord(db,'diary');
    if(!item||!item.handle){
      updateStorStatus(false);
      prepareMountGate(false);
      const lastName=localStorage.getItem(HANDLE_NAME_KEY);
      if(lastName){
        setMountFileText('上次文件名: '+lastName);
        setMountMsg('浏览器无法恢复访问权限，请重新选择同步位置。',true);
      }else{
        setMountFileText('');
        setMountMsg('');
      }
      return false;
    }
    storageMode=item.kind==='directory'||item.handle.kind==='directory'?'directory':'file';
    if(storageMode==='directory'){
      directoryHandle=item.handle;
      fileHandle=null;
      setMountFileText('上次同步目录: '+(item.name||directoryHandle.name));
    }else{
      directoryHandle=null;
      fileHandle=item.handle;
      setMountFileText('上次同步文件: '+fileHandle.name);
    }
    prepareMountGate(true);
    let p='prompt';
    try{p=await (usingDirectoryStorage()?directoryHandle:fileHandle).queryPermission({mode:'readwrite'})}catch(e){}
    fileWritable=p==='granted';
    if(fileWritable&&usingDirectoryStorage())await ensureDirectoryDiaryHandle(true);
    updateStorStatus(fileWritable);
    const ok=fileWritable;
    if(ok){
      setMountMsg('正在自动挂载并同步...');
      if(!await syncFromLinkedFile())return false;
      unlockEditor();
      return true;
    }
    setMountMsg('浏览器需要你点击一次来恢复文件权限。');
    return false;
  }catch(e){
    console.error('恢复文件链接失败',e);
    fileWritable=false;updateStorStatus(false);
    prepareMountGate(false);
    setMountFileText('');
    setMountMsg('无法恢复上次记录，请重新选择同步位置。',true);
    return false;
  }
}
async function saveHandle(){
  if(!fileHandle&&!directoryHandle)return false;
  try{
    const handle=usingDirectoryStorage()?directoryHandle:fileHandle;
    localStorage.setItem(HANDLE_NAME_KEY,(usingDirectoryStorage()?'目录: ':'文件: ')+handle.name);
    if(navigator.storage&&navigator.storage.persist){
      try{await navigator.storage.persist()}catch(e){}
    }
    const db=await openHandleDB();
    await putHandleRecord(db,'diary',{handle,kind:usingDirectoryStorage()?'directory':'file',name:handle.name,savedAt:new Date().toISOString()});
    return true;
  }catch(e){console.error('保存文件链接失败',e);return false}
}
async function verifyHandle(askPermission){
  const handle=usingDirectoryStorage()?directoryHandle:fileHandle;
  if(!handle)return false;
  try{
    let p=await handle.queryPermission({mode:'readwrite'});
    if(p==='prompt'&&askPermission)p=await handle.requestPermission({mode:'readwrite'});
    fileWritable=p==='granted';
    if(fileWritable&&usingDirectoryStorage())await ensureDirectoryDiaryHandle(true);
    updateStorStatus(fileWritable);
    return fileWritable;
  }catch(e){fileWritable=false;updateStorStatus(false);return false}
}
function updateStorStatus(ok){
  const status=document.getElementById('storStatus');
  const label=document.getElementById('cloudStatus');
  const handle=directoryHandle||fileHandle;
  const pending=hasPendingSync();
  function show(state,text,detail){
    status.dataset.state=state;
    status.title=detail;
    // Android observes this span to refresh its separate OneDrive indicator.
    if(label.textContent!==text||document.body.classList.contains('android-app'))label.textContent=text;
  }
  if(pending&&(unsavedRecovery||cacheWriteFailed)){
    return show('error','未保存','本机草稿保存失败，请等待写入成功或导出备份。');
  }
  if(fileWritePending)return show('saving','保存中','正在写入日记。');
  if(handle&&!ok){
    return directoryHandle?.nativeSync
      ?show('attention','已暂停','无法写入，请检查保存位置。')
      :show('attention','需授权','请重新授予日记读写权限。');
  }
  if(!handle){
    if(pending)return show('attention','仅本机','尚未连接保存位置，请在设置中选择。');
    return show('idle','未保存','尚未连接保存位置。');
  }
  if(fileRetryTimer&&pending)return show('attention','待重试','暂时无法写入，稍后将自动重试。');
  if(pending)return show('saving','保存中','修改正在等待自动保存。');
  show('saved','已保存','已写入所选位置。云盘上传进度请在云盘客户端查看。');
}
async function mountStartupFile(){
  if(!hasFSAP){setMountMsg('当前浏览器不支持文件系统 API，请使用 Chrome 或 Edge。',true);return false}
  try{
    setMountBusy(true);
    if(desktopDirectoryAPI){
      if(!syncReady&&fileWritePending)await fileWritePromise;
      if(pausedDirectorySave?.directory===directoryHandle&&!mountConflict){
        const {snapshot}=pausedDirectorySave;
        setMountMsg('正在重试保存…');
        fileWritable=true;
        if(!await writeToHandle(snapshot))return false;
        latestFileSnapshot=null;
        pausedDirectorySave=null;
        unlockEditor();
        return true;
      }
      if(directoryHandle?.nativeSync)return await mountNativeLocation(directoryHandle);
      if(!desktopDirectoryAPI.legacyFallback||(!directoryHandle&&!fileHandle))return await chooseAndMountFile();
    }
    setMountMsg((fileHandle||directoryHandle)?'正在恢复上次同步位置...':'请选择包含 diary.json 的同步目录。');
    if((fileHandle||directoryHandle)&&!fileWritable){
      const ok=await verifyHandle(true);
      if(!ok){setMountMsg('需要授予读写权限才能进入编辑模式。',true);return false}
      const saved=await saveHandle();
      if(!saved){setMountMsg('浏览器未能保存文件链接，请确认通过 http://localhost 或 https 打开。',true);return false}
      if(!await syncFromLinkedFile())return false;
      unlockEditor();
      return true;
    }
    if((fileHandle||directoryHandle)&&fileWritable){
      if(usingDirectoryStorage())await ensureDirectoryDiaryHandle(true);
      if(!await syncFromLinkedFile())return false;
      unlockEditor();
      return true;
    }
    return await chooseAndMountFile();
  }catch(e){
    if(e.name!=='AbortError'){
      console.error(e);
      setMountMsg('挂载失败，请重试或重新选择文件。',true);
    }
    return false;
  }finally{
    setMountBusy(false);
  }
}
async function chooseAndMountFile(){
  if(!hasFSAP){setMountMsg('当前浏览器不支持文件系统 API，请使用 Chrome 或 Edge。',true);return false}
  try{
    setMountBusy(true);
    if(desktopDirectoryAPI){
      const link=await desktopDirectoryAPI.choose();
      if(link&&desktopDirectoryAPI.confirmCopyToEmpty){
        const copyExistingDiary=!link.existing&&snapshotHasContent(getLocalSnapshot());
        if(copyExistingDiary&&!confirm('这个目录里还没有日记。将当前日记保存到这个目录吗？'))return false;
        return await mountNativeLocation(link,{remember:true,initialize:!link.existing,protectLocal:true,copyExistingDiary});
      }
      return link?await mountNativeLocation(link,{remember:true,initialize:!link.existing}):false;
    }
    if('showDirectoryPicker' in window){
      setMountMsg('');
      directoryHandle=await window.showDirectoryPicker();
      storageMode='directory';
      fileHandle=null;
      setMountFileText('同步目录: '+directoryHandle.name);
    }else{
      setMountMsg('请选择云盘同步目录中的 diary.json。');
      const h=await window.showOpenFilePicker({types:[{description:'日记数据',accept:{'application/json':['.json']}}],multiple:false});
      fileHandle=h[0];
      directoryHandle=null;
      storageMode='file';
      setMountFileText('同步文件: '+fileHandle.name);
    }
    prepareMountGate(true);
    const ok=await verifyHandle(true);
    if(!ok){setMountMsg('需要授予读写权限才能进入编辑模式。',true);return false}
    const saved=await saveHandle();
    if(!saved){setMountMsg('浏览器未能保存文件链接，请确认通过 http://localhost 或 https 打开。',true);return false}
    if(!await syncFromLinkedFile())return false;
    unlockEditor();
    return true;
  }catch(e){
    if(e.name!=='AbortError'){
      console.error(e);
      setMountMsg('选择或挂载失败，请重试。',true);
    }
    return false;
  }finally{
    setMountBusy(false);
  }
}
async function readFileSnapshot({reconcile=false,metadataOnly=false,opening=false}={}){
  if(!usingDirectoryStorage())return readSnapshotFromHandle(fileHandle);
  const native=!!directoryHandle.nativeSync;
  // A read for the calendar must not authorize overwriting a newer diary body.
  const handle=native&&!reconcile?nativeSyncDirectory(directoryHandle):directoryHandle;
  return readSnapshotFromDirectoryHandle(handle,{requireDiary:native,metadataOnly,opening});
}
async function restoreCalendarFromCloud(report){
  if(!fileHandle&&!directoryHandle){
    report('请先连接同步目录。');
    return false;
  }
  try{
    setMountBusy(true);
    const ok=fileWritable||await verifyHandle(true);
    if(!ok){
      report('请授予同步目录的读写权限后再试。');
      return false;
    }
    const remote=await readFileSnapshot({metadataOnly:true});
    const remoteTodos=normalizeTodos(remote&&remote.todos);
    const count=Object.values(remoteTodos).reduce((sum,items)=>sum+items.length,0);
    if(!count){
      report('同步文件中没有可恢复的日历日程。');
      return false;
    }
    const snapshot={
      doc:editorSnapshotHTML(),
      dates:mergeDates(getLocalSnapshot(),remote),
      stats:getStats(),
      todos:remoteTodos,
      profile:mergeProfiles(diaryProfile.current(),remote.profile),
      savedAt:new Date().toISOString()
    };
    trySaveLocalSnapshot(snapshot);
    diaryProfile.apply(snapshot.profile);
    latestFileSnapshot=snapshot;
    renderCal();
    queueFileWrite(snapshot);
    report('已恢复日历日程。');
    return true;
  }catch(e){
    console.error('Restore calendar from cloud failed',e);
    report('无法读取同步文件中的日历日程，请稍后重试。');
    return false;
  }finally{
    setMountBusy(false);
  }
}
async function syncFromLinkedFile(){
  syncReady=false;
  if((!fileHandle&&!directoryHandle)||!fileWritable)return false;
  try{
    const remote=await readFileSnapshot();
    const local=getLocalSnapshot();
    const decision=decideMountSnapshot(local,remote);
    if(decision.action==='conflict'){
      showMountConflict(local,remote);
      return false;
    }
    const useLocal=decision.action==='local';
    return await applyMountedSnapshot(useLocal?local:remote,useLocal);
  }catch(e){
    console.error('同步链接文件失败',e);
    fileWritable=false;
    setPendingSync(true);
    updateStorStatus(false);
    setMountMsg('读取同步文件失败。为避免覆盖云盘文件，已暂停进入编辑模式，请确认云盘同步完成后重新挂载。',true);
    return false;
  }
}
let editVersion=0;
let draftTail=Promise.resolve();
let draftTarget=null;
let unsavedRecovery=null;
let committingSelection=false;
let mergeEdited=false;
document.getElementById('mergeEditor').addEventListener('input',()=>{mergeEdited=true});

// Reuse the last acknowledged sequence of immutable blocks. A single
// splice also handles paragraph splits, range deletion and full undo.
let draftBase = null;
async function writeDesktopDraft(id, snapshot) {
  const history = snapshotBlocks.get(snapshot);
  if (!desktopDirectoryAPI.saveDraftBlocks || !history || history.doc !== snapshot.doc) {
    draftBase = null;
    return desktopDirectoryAPI.saveDraft(id, snapshot);
  }
  const blocks = history.blocks;
  const base = draftBase?.id === id ? draftBase : null;
  const previous = base?.blocks || [];
  let start = 0, tail = 0;
  const limit = Math.min(previous.length, blocks.length);
  while (start < limit && previous[start] === blocks[start]) start++;
  while (tail < limit - start && previous.at(-1-tail) === blocks.at(-1-tail)) tail++;
  const { doc: body, ...meta } = snapshot;
  const change = {
    base: base?.version ?? null, start, tail, meta,
    insert: blocks.slice(start, blocks.length - tail).map(block => block.html),
  };
  draftBase = null;
  const version = await desktopDirectoryAPI.saveDraftBlocks(id, change);
  // A missing baseline must never leave a partial recovery file behind.
  if (!version) return desktopDirectoryAPI.saveDraft(id, snapshot);
  draftBase = { id, version, blocks };
}

// Order saves and removals together. An older write must never erase a newer draft.
function persistDesktopDraft(snapshot){
  if(draftTarget===snapshot)return draftTail;
  const id=directoryHandle.id;
  draftTarget=snapshot;
  draftTail=draftTail.then(async()=>{
    try{
      await writeDesktopDraft(id,snapshot);
      const recovered=!!unsavedRecovery;
      unsavedRecovery=null;
      if(recovered||directoryHandle?.offlineSync)updateStorStatus(fileWritable);
    }catch(error){
      draftTarget=null;
      unsavedRecovery=snapshot;
      updateStorStatus(fileWritable);
      console.error('无法保存本地恢复草稿',error);
      if(!localSaveErrorShown){
        localSaveErrorShown=true;
        alert('本地恢复草稿写入失败。请等待同步目录保存成功，或导出备份后再退出。');
      }
    }
  });
  return draftTail;
}
function clearRecoveryDraft(id){
  draftTarget=null;
  const result=draftTail.then(async()=>{
    await desktopDirectoryAPI.clearDraft(id);
    if(draftBase?.id===id)draftBase=null;
  });
  draftTail=result.catch(error=>console.error('无法清理已同步的本地草稿',error));
  return result;
}
async function prepareDiaryClose(){
  if(committingSelection&&mountConflict)return false;
  if(!syncReady&&!fileWritePending&&!unsavedRecovery)return !mergeEdited;
  document.body.inert=true;
  let timeout,approved=false;
  try{
    flushEditorDraft();
    const finished=await Promise.race([
      (async()=>{
        await fileWritePromise;
        await draftTail;
        return true;
      })(),
      new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),15000)})
    ]);
    if(!finished||fileWritePending||unsavedRecovery||latestFileSnapshot||localSaveTimer||
       (syncReady&&hasPendingSync()))return false;
    approved=!mergeEdited;
    return approved;
  }finally{
    clearTimeout(timeout);
    if(!approved)document.body.inert=false;
  }
}

function queueFileWrite(snapshot){
  if(snapshot)latestFileSnapshot=snapshot;
  if(!syncReady||!latestFileSnapshot)return;
  clearTimeout(fileRetryTimer);
  fileRetryTimer=null;
  if((!fileHandle&&!directoryHandle)||!fileWritable){setPendingSync(true);return}
  setPendingSync(true);
  if(fileWritePending){
    // The previous directory write may be blocked by a cloud drive. Do not
    // make the recovery file wait behind it.
    if(usesDesktopDrafts())persistDesktopDraft(latestFileSnapshot);
    updateStorStatus(fileWritable);
    return;
  }
  fileWritePending=true;
  updateStorStatus(fileWritable);
  fileWritePromise=fileWritePromise.then(drainFileWrites).finally(()=>{
    fileWritePending=false;
    updateStorStatus(fileWritable);
    if(!fileRetryTimer&&!saveTimer&&latestFileSnapshot&&syncReady&&(fileHandle||directoryHandle)&&fileWritable)queueFileWrite();
  });
}
async function drainFileWrites(){
  while(syncReady&&latestFileSnapshot&&(fileHandle||directoryHandle)&&fileWritable){
    const snapshot=latestFileSnapshot;
    latestFileSnapshot=null;
    const ok=await writeToHandle(snapshot);
    if(!ok){
      if(!syncReady)break;
      latestFileSnapshot??=snapshot;
      scheduleFileRetry();
      break;
    }
    // A recovery checkpoint captured during a slow write may still be waiting
    // for the typing pause. Explicit flushes cancel the timer before queuing.
    if(saveTimer)break;
  }
}
function scheduleFileRetry(){
  clearTimeout(fileRetryTimer);
  if(!syncReady||(!fileHandle&&!directoryHandle)||!fileWritable)return;
  const delay=directoryHandle?.offlineSync?.retryDelay()??2000;
  fileRetryTimer=setTimeout(()=>{fileRetryTimer=null;queueFileWrite()},delay);
}
async function writeToHandle(snapshot,{retrySave=true}={}){
  if(!fileHandle&&!directoryHandle){setPendingSync(true);return false}
  try{
    const version=editVersion;
    const current=()=>version===editVersion&&!latestFileSnapshot&&!localSaveTimer;
    const ok=fileWritable||await verifyHandle(false);
    if(!ok){updateStorStatus(false);return false}
    const target=snapshot||getLocalSnapshot();
    if(usesDesktopDrafts())await persistDesktopDraft(target);
    if(directoryHandle?.offlineSync&&unsavedRecovery)throw new Error('未能保存本机草稿，请导出备份。');
    let fingerprint;
    if(usingDirectoryStorage())fingerprint=await writeSnapshotToDirectoryHandle(directoryHandle,target);
    else await writeSnapshotToHandle(fileHandle,target);
    // Even if typing continued, the next draft descends from this committed revision.
    if(directoryHandle?.offlineSync)await directoryHandle.offlineSync.accept(directoryHandle,target);
    if(current()&&directoryHandle?.nativeSync){
      unsavedRecovery=null;
      try{await clearRecoveryDraft(directoryHandle.id)}
      catch(error){
        // A stale recovery file must not win on the next launch.
        if(usesDesktopDrafts())throw error;
      }
    }
    if(current()){
      rememberSyncedSnapshot(target,fingerprint);
      setPendingSync(false);
    }
    updateStorStatus(true);
    clearTimeout(fileRetryTimer);
    return true;
  }catch(e){
    const offline=directoryHandle?.offlineSync;
    if(offline&&syncReady){
      if(e.name==='DiaryRevisionChanged'){
        try{return await offline.reconcile(directoryHandle,snapshot)}
        catch(error){e=error}
      }
      offline.failed(e);
      return false;
    }
    console.error('写入失败',e);
    if(directoryHandle?.nativeSync){
      if(localSaveTimer)saveLocalDraft(true,{normalize:false});
      cancelDraftTimers();
      const draft=latestFileSnapshot||snapshot||getLocalSnapshot();
      latestFileSnapshot=null;
      lockEditorForSync();
      setPendingSync(true);
      pausedDirectorySave=null;
      if(usesDesktopDrafts())await persistDesktopDraft(draft);
      else{
        try{await desktopDirectoryAPI.saveDraft(directoryHandle.id,draft)}
        catch(error){console.error('无法保存本地恢复草稿',error)}
      }
      if(e.name==='DiaryRevisionChanged'){
        try{
          const current=directoryHandle;
          const candidate=nativeSyncDirectory(current);
          const remote=await readSnapshotFromDirectoryHandle(candidate,{requireDiary:true});
          directoryHandle=candidate;
          if(retrySave && current.journalBase && current.journal.journal===candidate.journal?.journal &&
             !journalStore.diverged(current.journal,candidate.journal)){
            const merged=journalMerge.merge(current.journalBase,draft,remote);
            if(merged){
              await persistDesktopDraft(merged);
              if(!unsavedRecovery){
                displayMountedSnapshot(merged);
                if(await writeToHandle(merged,{retrySave:false})){
                  unlockEditor();
                  return true;
                }
                return false;
              }
            }
          }
          showMountConflict(draft,remote);
          return false;
        }catch(readError){console.error('无法读取更新后的同步文件',readError)}
      }
      fileWritable=false;
      updateStorStatus(false);
      const draftSaved=!unsavedRecovery;
      if(desktopDirectoryAPI.retrySave){
        if(retrySave&&!mountConflict&&e.name!=='DiaryRevisionChanged'){
          pausedDirectorySave={directory:directoryHandle,snapshot:draft};
          document.getElementById('mountPrimary').textContent='重试保存';
        }
        const detail=e.name==='DiarySyncUnavailable'?e.message:'暂时无法写入同步日记。';
        setMountMsg(detail+(draftSaved?' 未同步的内容已保存在本机草稿中。':' 未同步的内容仍在此窗口，请保持应用打开。'),true);
      }else{
        setMountMsg(desktopDirectoryAPI.syncError?.(directoryHandle.id,e)||'同步已暂停。请确认目录可用后重试。',true);
      }
      return false;
    }
    if(e&&['NotAllowedError','SecurityError'].includes(e.name))fileWritable=false;
    setPendingSync(true);
    updateStorStatus(fileWritable);
    return false;
  }
}
function exportFile(){const d=snapshotToV2({doc:editorSnapshotHTML(),dates:getDates(),stats:getStats(),todos:getTodos(),profile:diaryProfile.current(),savedAt:new Date().toISOString()});const b=new Blob([JSON.stringify(d,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='diary_'+todayStr()+'.json';a.click();URL.revokeObjectURL(a.href)}
function importFile(){document.getElementById('importPicker').click()}
function handleImport(e){
  const f=e.target.files[0];if(!f)return;
  const r=new FileReader();
  r.onload=async ev=>{
    try{
      let raw=JSON.parse(ev.target.result);
      if(raw?.format===journalStore.format||!(raw?.version===SNAPSHOT_VERSION_V2?Array.isArray(raw.blocks):typeof raw?.doc==='string')){
        throw new Error('A backup must contain the complete diary');
      }
      if(raw&&raw.version===SNAPSHOT_VERSION_V2&&usingDirectoryStorage()){
        raw=await hydrateDirectorySnapshotAssets(raw,directoryHandle);
      }
      const snapshot=migrateSnapshot(raw,{sanitizeHTML:normalizeEditorHTML});
      if(!snapshot.savedAt)snapshot.savedAt=new Date().toISOString();
      loadDiaryDocument(snapshot.doc);
      resetWritingBaseline();
      trySaveLocalSnapshot(snapshot);
      diaryProfile.apply(snapshot.profile);
      renderAllContent();
      resetUndoHistory();
      renderCal();
      queueFileWrite(snapshot);
    }catch(err){
      console.error('Import failed',err);
      alert('导入失败：文件格式错误或资源读取失败');
    }
  };
  r.readAsText(f);e.target.value='';
}
