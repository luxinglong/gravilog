async function readSnapshotFromHandle(handle){
  if(!handle)return null;
  const file=await handle.getFile();
  const text=await file.text();
  if(!text.trim())return createEmptySnapshot();
  const raw=JSON.parse(text);
  if(raw?.format==='gravilog-journal')throw new Error('Open the complete journal directory');
  return migrateSnapshot(raw,{sanitizeHTML:normalizeEditorHTML});
}

async function writeSnapshotToHandle(handle,snapshot){
  const writable=await handle.createWritable();
  await writable.write(JSON.stringify(snapshotToV2(snapshot),null,2));
  await writable.close();
}

function canvasAssetFolderName(id){
  return String(id||'canvas_'+Date.now().toString(36)).replace(/[^\w-]/g,'')||'canvas_asset';
}

async function fileStoreGetChildDirectory(root,parts,create){
  let dir=root;
  for(const part of parts){
    if(!part)continue;
    dir=await dir.getDirectoryHandle(part,{create:!!create});
  }
  return dir;
}

async function fileStoreGetFileByPath(root,path,create){
  const parts=String(path||'').split('/').filter(Boolean);
  const name=parts.pop();
  if(!name)return null;
  const dir=await fileStoreGetChildDirectory(root,parts,create);
  return dir.getFileHandle(name,{create:!!create});
}

async function fileStoreWriteData(file,data){
  const writable=await file.createWritable();
  await writable.write(data);
  await writable.close();
}

async function fileStoreReadText(root,path){
  const file=await fileStoreGetFileByPath(root,path,false);
  return (await file.getFile()).text();
}

async function fileStoreReadDataURL(root,path){
  const file=await fileStoreGetFileByPath(root,path,false);
  const blob=await file.getFile();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(reader.error);
    reader.onload=()=>resolve(reader.result);
    reader.readAsDataURL(blob);
  });
}

function fileStoreDataURLToBlob(data){
  const separator=data.indexOf(',');
  if(separator<0)throw new Error('Invalid canvas image data');
  const header=data.slice(5,separator);
  const payload=data.slice(separator+1);
  const type=header.replace(/;base64$/i,'');
  if(type!==header){
    if(Uint8Array.fromBase64)return new Blob([Uint8Array.fromBase64(decodeURIComponent(payload))],{type});
    const decoded=atob(decodeURIComponent(payload));
    return new Blob([Uint8Array.from(decoded,character=>character.charCodeAt(0))],{type});
  }
  const encoded=new TextEncoder().encode(payload);
  let length=0;
  for(let offset=0;offset<encoded.length;offset++){
    if(encoded[offset]===37&&offset+2<encoded.length){
      const hex=String.fromCharCode(encoded[offset+1],encoded[offset+2]);
      if(/^[0-9a-f]{2}$/i.test(hex)){
        encoded[length++]=parseInt(hex,16);
        offset+=2;
        continue;
      }
    }
    encoded[length++]=encoded[offset];
  }
  return new Blob([encoded.subarray(0,length)],{type});
}

async function readSnapshotFromDirectoryHandle(handle,{requireDiary=false,migrating=false,metadataOnly=false,opening=false}={}){
  if(!handle)return null;
  let diary;
  try{
    diary=await handle.getFileHandle('diary.json',{create:false});
  }catch(e){
    if(e&&e.name==='NotFoundError'&&!requireDiary)return createEmptySnapshot();
    throw e;
  }
  const text=await (await diary.getFile()).text();
  if(!text.trim()&&!requireDiary)return createEmptySnapshot();
  const parsed=JSON.parse(text);
  if(parsed?.format==='gravilog-journal')return journalStore.read(handle,parsed,{verify:migrating,metadataOnly,opening});
  if(handle.journal||parsed?.version>SNAPSHOT_VERSION_V2)throw new Error('Unexpected diary format');
  if(requireDiary&&!(parsed?.version===SNAPSHOT_VERSION_V2?Array.isArray(parsed.blocks):typeof parsed?.doc==='string')){
    throw new Error('Invalid diary snapshot');
  }
  if(migrating && parsed.version===SNAPSHOT_VERSION_V2){
    const assets=parsed.assets||{};
    for(const block of parsed.blocks){
      if(!['html','legacy-html','table','image','code'].includes(block?.type))throw new Error('Unknown diary block');
      if(block.type==='image'&&!(block.src||assets[block.assetId]?.data||assets[block.assetId]?.preview))throw new Error('Missing image');
      for(const match of (block.html||'').matchAll(/<img\b[^>]*?\sdata-asset-id="([^"]+)"/gi)){
        if(!assets[match[1]]?.data&&!assets[match[1]]?.preview)throw new Error('Missing inline image');
      }
    }
  }
  const raw=await hydrateDirectorySnapshotAssets(parsed,handle,requireDiary);
  return migrateSnapshot(raw,{sanitizeHTML:normalizeEditorHTML});
}

async function writeSnapshotToDirectoryHandle(handle,snapshot){
  if(handle.journal)return journalStore.publish(handle,snapshot);
  const file=await handle.getFileHandle('diary.json',{create:true});
  const externalized=await externalizeDirectorySnapshotAssets(snapshotToV2(snapshot),handle);
  const encoded=await handle.encodeDiary?.(snapshot,externalized);
  await fileStoreWriteData(file,encoded?.bytes??JSON.stringify(externalized,null,2));
  await cleanupOrphanCanvasResources(handle,externalized);
  return encoded?.fingerprint;
}

async function hydrateDirectorySnapshotAssets(raw,handle,strict=false){
  if(!raw||raw.version!==SNAPSHOT_VERSION_V2||!raw.assets)return raw;
  const out={...raw,assets:{...raw.assets}};
  let cached;
  for(const [id,source] of Object.entries(out.assets)){
    if(source?.type!=='excalidraw')continue;
    const asset=out.assets[id]={...source};
    try{
      // Only reuse a matching content-addressed pair from this cloud directory.
      // Legacy paths and changed diagrams still go through the normal reader.
      if(handle.offlineSync?.cachedCanvases&&!asset.data&&asset.preview&&typeof asset.scene==='string'){
        if(cached===undefined)cached=handle.offlineSync.cachedCanvases(handle.id);
        const prior=cached?.[id];
        if(prior?.type==='excalidraw'&&prior.data&&prior.scene){
          const folder=await handle.canvasResourceFolder(canvasAssetFolderName(id),prior);
          const prefix='resources/'+folder+'/';
          if(asset.preview===prefix+'preview.png'&&asset.scene===prefix+'scene.excalidraw.json'){
            asset.data=prior.data;
            asset.scene=prior.scene;
          }
        }
      }
      if(!asset.data&&asset.preview)asset.data=await fileStoreReadDataURL(handle,asset.preview);
      if(typeof asset.scene==='string')asset.scene=JSON.parse(await fileStoreReadText(handle,asset.scene));
      if(strict&&(!asset.data||!asset.scene||typeof asset.scene!=='object'))throw new Error('Incomplete canvas resource');
      asset.mime=asset.mime||'image/png';
      asset.type='excalidraw';
    }catch(e){
      if(strict)throw e;
      console.warn('Failed to load canvas resource',id,e);
    }
  }
  return out;
}

async function externalizeDirectorySnapshotAssets(snapshot,handle){
  if(!snapshot?.assets)return snapshot||createEmptySnapshot();
  const out={...snapshot,assets:{...snapshot.assets}};
  const resources=[];
  for(const [id,source] of Object.entries(snapshot.assets)){
    if(source?.type!=='excalidraw')continue;
    const asset=out.assets[id]={...source};
    const baseFolder=canvasAssetFolderName(id);
    const folder=handle.nativeSync?await handle.canvasResourceFolder(baseFolder,asset):baseFolder;
    const base='resources/'+folder;
    const previewPath=base+'/preview.png';
    const scenePath=base+'/scene.excalidraw.json';
    resources.push({asset,previewPath,scenePath});
  }
  const paths=resources.flatMap(({previewPath,scenePath})=>[previewPath,scenePath]);
  const known=new Set(paths.length&&handle.unchangedResources?await handle.unchangedResources(paths):[]);
  for(const {asset,previewPath,scenePath} of resources){
    try{
      if(!known.has(previewPath)&&asset.data&&/^data:image\//i.test(asset.data)){
        const previewFile=await fileStoreGetFileByPath(handle,previewPath,true);
        await fileStoreWriteData(previewFile,fileStoreDataURLToBlob(asset.data));
      }
      if(!known.has(scenePath)&&asset.scene&&typeof asset.scene==='object'){
        const sceneFile=await fileStoreGetFileByPath(handle,scenePath,true);
        await fileStoreWriteData(sceneFile,JSON.stringify(asset.scene,null,2));
      }
      asset.preview=previewPath;
      asset.scene=scenePath;
      delete asset.data;
    }catch(e){
      if(handle.nativeSync)throw e;
      console.warn('Failed to externalize canvas resource',previewPath,e);
    }
  }
  return out;
}

function activeCanvasResourceFolders(snapshot){
  const folders=new Set();
  Object.entries(snapshot&&snapshot.assets||{}).forEach(([id,asset])=>{
    if(!asset||asset.type!=='excalidraw')return;
    folders.add(canvasAssetFolderName(id));
    [asset.preview,asset.scene].forEach(path=>{
      const match=String(path||'').match(/^resources\/([^/]+)\//);
      if(match)folders.add(match[1]);
    });
  });
  return folders;
}

async function cleanupOrphanCanvasResources(handle,snapshot){
  if(!handle||!handle.getDirectoryHandle)return;
  let resources;
  try{
    resources=await handle.getDirectoryHandle('resources',{create:false});
  }catch(e){
    return;
  }
  if(!resources||typeof resources.entries!=='function'||typeof resources.removeEntry!=='function')return;
  const active=activeCanvasResourceFolders(snapshot);
  for await(const [name,entry] of resources.entries()){
    if(!entry||entry.kind!=='directory'||!/^canvas_/.test(name)||active.has(name))continue;
    try{
      await resources.removeEntry(name,{recursive:true});
    }catch(e){
      console.warn('Failed to remove orphan canvas resource',name,e);
    }
  }
}
