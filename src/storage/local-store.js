function readJSONStore(key,fallback){
  try{return JSON.parse(localStorage.getItem(key)||JSON.stringify(fallback))}
  catch(e){return fallback}
}

let localSnapshotCache=null;
let sessionPending;
let cacheWriteFailed=false;

function usesDesktopDrafts(){
  return typeof desktopDirectoryAPI!=='undefined'&&directoryHandle?.nativeSync&&(desktopDirectoryAPI?.desktopDrafts||!!directoryHandle.offlineSync);
}

function rememberLocalSnapshotCache(snapshot){
  localSnapshotCache=normalizeSnapshot(snapshot);
  return localSnapshotCache;
}

function saveLocalSnapshot(snapshot){
  const normalized=normalizeSnapshot(snapshot);
  const values=[
    [STORAGE_KEY,normalized.doc],
    [DATES_KEY,JSON.stringify(normalized.dates)],
    [STATS_KEY,JSON.stringify(normalized.stats)],
    [TODOS_KEY,JSON.stringify(normalized.todos)],
    [META_KEY,JSON.stringify({profile:normalized.profile,savedAt:normalized.savedAt||new Date().toISOString(),schemaVersion:SNAPSHOT_VERSION_V1})]
  ];
  const previous=values.map(([key])=>localStorage.getItem(key));
  let written=0;
  try{
    for(const [key,value] of values){
      localStorage.setItem(key,value);
      written++;
    }
  }catch(error){
    // Preserve the previous complete cache on quota failure.
    while(written){
      const index=--written,key=values[index][0];
      if(previous[index]===null)localStorage.removeItem(key);
      else localStorage.setItem(key,previous[index]);
    }
    throw error;
  }
  cacheWriteFailed=false;
  return rememberLocalSnapshotCache(normalized);
}

function clearLocalSnapshot(){
  [STORAGE_KEY,DATES_KEY,STATS_KEY,TODOS_KEY,META_KEY].forEach(key=>{
    try{localStorage.removeItem(key)}catch(e){}
  });
}

function trySaveLocalSnapshot(snapshot){
  if(usesDesktopDrafts())return rememberLocalSnapshotCache(snapshot);
  try{
    return saveLocalSnapshot(snapshot);
  }catch(error){
    cacheWriteFailed=true;
    console.warn('Local snapshot cache write failed',error);
    return rememberLocalSnapshotCache(snapshot);
  }
}

function getLocalSnapshot(){
  if(localSnapshotCache)return normalizeSnapshot(localSnapshotCache);
  const meta=readJSONStore(META_KEY,{});
  return rememberLocalSnapshotCache({
    doc:localStorage.getItem(STORAGE_KEY)||'',
    dates:getDates(),
    stats:getStats(),
    todos:getTodos(),
    profile:meta.profile,
    savedAt:meta.savedAt||''
  });
}

function getLastSyncedSnapshot(){
  const snapshot=readJSONStore(LAST_SYNC_KEY,null);
  if(!snapshot)return null;
  return snapshot.fingerprint?snapshot:normalizeSnapshot(snapshot);
}

function rememberSyncedSnapshot(snapshot,fingerprint){
  // Only retire a legacy or stale cache once the selected file is durable.
  // Otherwise the previous copy can be mistaken for a new edit on restart.
  if(usesDesktopDrafts()||cacheWriteFailed){
    clearLocalSnapshot();
    cacheWriteFailed=false;
  }
  if(typeof desktopDirectoryAPI!=='undefined' && desktopDirectoryAPI?.partCache && directoryHandle?.journal && !directoryHandle.offlineSync){
    try{desktopDirectoryAPI.partCache.retain(directoryHandle.id,directoryHandle.journal)}catch{ /* Optional cache. */ }
  }
  if(typeof desktopDirectoryAPI!=='undefined' && desktopDirectoryAPI?.maintainJournal && directoryHandle?.journal){
    desktopDirectoryAPI.maintainJournal(directoryHandle.id,directoryHandle.revision)
      .catch(()=>{ /* Maintenance can retry after a later verified sync. */ });
  }
  const normalized=normalizeSnapshot(snapshot);
  try{
    localStorage.setItem(LAST_SYNC_KEY,JSON.stringify({
      schemaVersion:SNAPSHOT_VERSION_V1,
      fingerprint:fingerprint??snapshotSyncFingerprint(normalized),
      // A cloud client can replace a desktop index after the app has quit.
      // This receipt points to immutable parts, never to a cached editor body.
      journal:typeof desktopDirectoryAPI!=='undefined' && desktopDirectoryAPI?.desktopDrafts
        ?directoryHandle?.journal:undefined,
      savedAt:normalized.savedAt||new Date().toISOString()
    }));
  }catch(e){
    console.warn('Failed to remember sync baseline',e);
  }
  return normalized;
}

function setPendingSync(pending){
  const wasPending=hasPendingSync();
  sessionPending=pending;
  try{
    if(pending){
      if(!wasPending)localStorage.setItem(PENDING_SYNC_KEY,'1');
    }else if(wasPending)localStorage.removeItem(PENDING_SYNC_KEY);
  }catch(e){
    console.warn('Failed to update pending sync marker',e);
  }
  if(pending===wasPending)return;
  updateStorStatus(fileWritable);
}

function hasPendingSync(){return sessionPending??(localStorage.getItem(PENDING_SYNC_KEY)==='1')}

function getDates(){
  if(localSnapshotCache)return localSnapshotCache.dates||[];
  const raw=readJSONStore(DATES_KEY,[]);
  return Array.isArray(raw)?raw.filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)):[];
}

function saveDates(dates){
  const normalizedDates=Array.from(new Set(dates||[])).filter(d=>/^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  localSnapshotCache=normalizeSnapshot(Object.assign({},localSnapshotCache||{}, {dates:normalizedDates}));
}

function getStats(){
  if(localSnapshotCache)return localSnapshotCache.stats||{};
  return normalizeStats(readJSONStore(STATS_KEY,{}));
}
function saveStats(stats){
  localSnapshotCache=normalizeSnapshot(Object.assign({},localSnapshotCache||{}, {stats:normalizeStats(stats)}));
}
function getTodos(){
  if(localSnapshotCache)return localSnapshotCache.todos||{};
  return normalizeTodos(readJSONStore(TODOS_KEY,{}));
}
