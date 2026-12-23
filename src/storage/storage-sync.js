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
  if(primary)primary.textContent=hasLast?'加载上次同步位置':'选择同步目录';
  if(choose)choose.style.display=hasLast&&desktopDirectoryAPI?'':'none';
  setConflictActions(false);
}
function updateEditorEditability(){
  expandEditor(false);
  doc.setAttribute('contenteditable',String(syncReady&&!editorReadOnly));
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
  if(doc.isContentEditable)doc.focus();
  notifyTaskChange();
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
  rememberConflictBackup(local,remote);
  lockEditorForSync();
  setConflictActions(true);
  renderMergeConflict(local,remote);
  setMountFileText('本地草稿和同步文件的内容不同');
  setMountMsg('为避免多设备内容互相覆盖，已暂停自动同步。你可以在中间编辑合并版本，确认后写回云盘。',true);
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
    const snapshot={
      doc:mergeDiaryTaskMetadata(editor.innerHTML,mountConflict.remote,mountConflict.local),
      dates:mergeDates(mountConflict.local,mountConflict.remote),
      stats:mergeStats(mountConflict.local,mountConflict.remote),
      todos:mergeTodos(mountConflict.local,mountConflict.remote),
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
async function applyMountedSnapshot(snapshot,writeBack){
  // The selected version supersedes the failed write, including its delayed callbacks.
  editVersion++;
  cancelDraftTimers();
  clearTimeout(fileRetryTimer);
  fileRetryTimer=null;
  latestFileSnapshot=null;
  pendingWritingChars.clear();
  try{localStorage.removeItem(CONFLICT_BACKUP_KEY)}catch(e){}
  snapshot=trySaveLocalSnapshot(snapshot);
  loadDiaryDocument(snapshot.doc);
  resetWritingBaseline();
  renderAllContent();
  resetUndoHistory();
  renderCal();
  updateStorStatus(fileWritable);
  if(writeBack){
    setPendingSync(true);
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
    try{await restoreNativeMount()}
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
      setMountFileText(lastName?'上次文件名: '+lastName:'没有上次同步文件记录，请选择 diary.json。');
      setMountMsg(lastName?'读取上次文件记录超时，可点击上方按钮重试；如需更换文件，请进入后使用右侧“链接文件”。':'请选择 diary.json 作为同步文件。',!!lastName);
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
    setMountFileText('选择包含 diary.json 的同步目录');
    setMountMsg(localStorage.getItem(HANDLE_NAME_KEY)?'升级后请选择一次原同步目录，以后会自动连接。':'');
    return false;
  }catch(error){
    console.error('无法恢复桌面同步设置',error);
    prepareMountGate(false);
    setMountMsg('无法读取同步设置，请重新选择目录。',true);
    return false;
  }
}
async function mountNativeLocation(link,{remember=false,initialize=false,protectLocal=false,copyExistingDiary=false}={}){
  if(unsavedRecovery&&directoryHandle?.id!==link.id){
    setMountMsg('恢复草稿尚未保存，请先重试原目录或导出当前日记。',true);
    return false;
  }
  pausedDirectorySave=null;
  lockEditorForSync();
  directoryHandle=nativeSyncDirectory(link);
  fileHandle=null;
  storageMode='directory';
  fileWritable=false;
  prepareMountGate(true);
  setMountFileText('正在检查同步目录：'+link.name);
  setMountMsg('');
  try{
    const recoveryDraft=await desktopDirectoryAPI.readDraft(link.id);
    const local=unsavedRecovery||recoveryDraft||getLocalSnapshot();
    let remote;
    try{remote=await readFileSnapshot({reconcile:true})}
    catch(error){
      if(!initialize||error.name!=='NotFoundError'||(!copyExistingDiary&&(snapshotHasContent(local)||hasPendingSync())))throw error;
      remote=copyExistingDiary?local:createEmptySnapshot();
      fileWritable=true;
      if(!await writeToHandle(remote,{retrySave:false}))return false;
    }
    const different=snapshotsDiffer(local,remote);
    const baseline=getLastSyncedSnapshot();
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
    const conflict=different&&(unsavedRecovery||recoveryDraft||pending||
      hasContent&&(protectLocal||snapshotChangedSinceBaseline(local,baseline)));
    if(conflict&&protectLocal)await desktopDirectoryAPI.saveDraft(link.id,local);
    if(remember)await desktopDirectoryAPI.remember(link.id);
    fileWritable=true;
    if(conflict){
      showMountConflict(local,remote);
      return false;
    }
    await applyMountedSnapshot(remote,false);
    unlockEditor();
    return true;
  }catch(error){
    console.error('桌面同步目录读取失败',error);
    fileWritable=false;
    updateStorStatus(false);
    setMountFileText('同步目录：'+link.name);
    setMountMsg(error.name==='DiarySyncUnavailable'?error.message:desktopDirectoryAPI.syncError?.(link.id,error)||
      '同步文件或画布资源暂不可用。请等云盘同步完成后重试，或重新选择原目录。',true);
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
        setMountMsg('浏览器没有可恢复的文件句柄。通常是启动地址变了或站点数据被清理，请点击上方按钮重新选择一次。',true);
      }else{
        setMountFileText('没有上次同步文件记录，请选择 diary.json。');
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
    setMountFileText('无法读取上次同步文件记录，请重新选择 diary.json。');
    setMountMsg('恢复失败，请重新选择文件。',true);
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
  const linkEl=document.getElementById('linkStatus'),cloudEl=document.getElementById('cloudStatus');
  const pending=hasPendingSync();
  const row=(dot,label,text)=>'<span class="'+dot+'"></span><span class="s-label">'+label+'</span><span class="s-text" title="'+escAttr(text)+'">'+escAttr(text)+'</span>';
  const hasHandle=!!(fileHandle||directoryHandle);
  if(linkEl){
    if(ok&&hasHandle)linkEl.innerHTML=row('dot-ok','链接',usingDirectoryStorage()?'目录':'文件');
    else if(hasHandle)linkEl.innerHTML=row('dot-wait','链接','待授权');
    else if(localStorage.getItem(HANDLE_NAME_KEY))linkEl.innerHTML=row('dot-wait','链接','待挂载');
    else linkEl.innerHTML=row('dot-no','链接','未挂载');
  }
  if(cloudEl){
    if(fileWritePending)cloudEl.innerHTML=row('dot-wait','云端','保存中');
    else if(ok&&hasHandle&&pending)cloudEl.innerHTML=row('dot-wait','云端','待同步');
    else if(ok&&hasHandle)cloudEl.innerHTML=row('dot-ok','存储',usingDirectoryStorage()?'已写入目录':'已写入文件');
    else if(pending)cloudEl.innerHTML=row('dot-wait','云端','仅本地');
    else cloudEl.innerHTML=row('dot-no','云端','未保存');
  }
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
      setMountMsg('请选择云盘同步目录。Gravilog 会在其中读写 diary.json 和 resources/。');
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
async function readFileSnapshot({reconcile=false}={}){
  if(!usingDirectoryStorage())return readSnapshotFromHandle(fileHandle);
  const native=!!directoryHandle.nativeSync;
  // A read for the calendar must not authorize overwriting a newer diary body.
  const handle=native&&!reconcile?nativeSyncDirectory(directoryHandle):directoryHandle;
  return readSnapshotFromDirectoryHandle(handle,{requireDiary:native});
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
    const remote=await readFileSnapshot();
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
      savedAt:new Date().toISOString()
    };
    trySaveLocalSnapshot(snapshot);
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

// Order saves and removals together. An older write must never erase a newer draft.
function persistDesktopDraft(snapshot){
  if(draftTarget===snapshot)return draftTail;
  const id=directoryHandle.id;
  draftTarget=snapshot;
  draftTail=draftTail.then(async()=>{
    try{
      await desktopDirectoryAPI.saveDraft(id,snapshot);
      unsavedRecovery=null;
    }catch(error){
      draftTarget=null;
      unsavedRecovery=snapshot;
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
  const result=draftTail.then(()=>desktopDirectoryAPI.clearDraft(id));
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
  fileRetryTimer=setTimeout(()=>{fileRetryTimer=null;queueFileWrite()},2000);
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
    if(directoryHandle?.nativeSync&&desktopDirectoryAPI.beforeWrite){
      await desktopDirectoryAPI.beforeWrite(directoryHandle.id,target);
    }
    let fingerprint;
    if(usingDirectoryStorage())fingerprint=await writeSnapshotToDirectoryHandle(directoryHandle,target);
    else await writeSnapshotToHandle(fileHandle,target);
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
          showMountConflict(draft,await readFileSnapshot({reconcile:true}));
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
function exportFile(){const d=snapshotToV2({doc:editorSnapshotHTML(),dates:getDates(),stats:getStats(),todos:getTodos(),savedAt:new Date().toISOString()});const b=new Blob([JSON.stringify(d,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download='diary_'+todayStr()+'.json';a.click();URL.revokeObjectURL(a.href)}
function importFile(){document.getElementById('importPicker').click()}
function handleImport(e){
  const f=e.target.files[0];if(!f)return;
  const r=new FileReader();
  r.onload=async ev=>{
    try{
      let raw=JSON.parse(ev.target.result);
      if(raw&&raw.version===SNAPSHOT_VERSION_V2&&usingDirectoryStorage()){
        raw=await hydrateDirectorySnapshotAssets(raw,directoryHandle);
      }
      const snapshot=migrateSnapshot(raw,{sanitizeHTML:normalizeEditorHTML});
      if(!snapshot.savedAt)snapshot.savedAt=new Date().toISOString();
      loadDiaryDocument(snapshot.doc);
      resetWritingBaseline();
      trySaveLocalSnapshot(snapshot);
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
