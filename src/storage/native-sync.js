const desktopDirectoryAPI=window.desktopDiarySync;

// Keep the normal synchronous encoder as a fallback for older desktop shells.
// One worker per directory write keeps a failed job isolated from later retries.
async function encodeDesktopDiary(snapshot,diary){
  if(typeof Worker==='undefined')return null;
  if(desktopDirectoryAPI.backgroundEncoding&&(document.hidden||snapshot.doc.length<65536))return null;
  let worker,timeout;
  try{
    worker=new Worker('./src/storage/diary-encoder.js');
    return await new Promise((resolve,reject)=>{
      timeout=setTimeout(()=>reject(new Error('Diary encoder timed out')),10000);
      worker.onerror=worker.onmessageerror=reject;
      worker.onmessage=event=>resolve(event.data);
      worker.postMessage({snapshot,diary});
    });
  }catch(error){
    console.warn('Background diary encoding unavailable',error);
    return null;
  }finally{
    clearTimeout(timeout);
    worker?.terminate();
  }
}

function checkNativeSyncResult(result){
  if(result?.error){
    const error=new DOMException(result.error,'DiarySyncUnavailable');
    error.retryable=result.retryable!==false;
    throw error;
  }
  return result;
}

function nativeSyncDirectory({id,name,displayPath,verifiedParts,journal},revision){
  const directory=(prefix='')=>({
    id,name,displayPath,kind:'directory',nativeSync:true,verifiedParts,
    parentReceipt:journal && {journal:journal.journal,checksum:journal.checksum},
    offlineSync:desktopDirectoryAPI.offlineSync?.(id),
    get revision(){return revision},
    encodeDiary:desktopDirectoryAPI.desktopDrafts||desktopDirectoryAPI.backgroundEncoding?encodeDesktopDiary:null,
    unchangedResources:desktopDirectoryAPI.unchangedResources
      ?paths=>desktopDirectoryAPI.unchangedResources(id,paths):null,
    async hasExternalChange(){
      const current=this.offlineSync?await desktopDirectoryAPI.revision(id,revision):await desktopDirectoryAPI.revision(id);
      return checkNativeSyncResult(current)!==revision;
    },
    async getDirectoryHandle(child){return directory(prefix+child+'/')},
    async getFileHandle(child,{create=false}={}){
      const file=prefix+child;
      const result=create?null:checkNativeSyncResult(await desktopDirectoryAPI.read(id,file));
      if(file==='diary.json'&&result)revision=result.revision;
      if(result?.data===null&&file!=='diary.json'&&desktopDirectoryAPI.desktopDrafts){
        throw new DOMException('日记引用的资源尚未下载完成。请等待云盘同步后重试。','DiarySyncUnavailable');
      }
      if(result&&result.data===null)throw new DOMException('Diary file not found','NotFoundError');
      return {
        name:child,
        async getFile(){
          const type=child==='preview.png'?'image/png':'application/json';
          return new File([result.data],child,{type});
        },
        async createWritable(){
          let data;
          return {
            async write(value){
              if(value instanceof Uint8Array)data=value;
              else data=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(await value.arrayBuffer());
            },
            async close(){
              const written=checkNativeSyncResult(await desktopDirectoryAPI.write(id,file,data,revision));
              if(written.changed)throw new DOMException('The diary changed on disk','DiaryRevisionChanged');
              if(file==='diary.json')revision=written.revision;
            }
          };
        }
      };
    },
    async canvasResourceFolder(folder,asset){
      const bytes=new TextEncoder().encode(JSON.stringify([asset.data,asset.scene]));
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      return folder+'-'+Array.from(hash.slice(0,12),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
  });
  return directory();
}
