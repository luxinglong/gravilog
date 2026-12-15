const desktopDirectoryAPI=window.desktopDiarySync;

function nativeSyncDirectory({id,name,displayPath}){
  let revision;
  function checked(result){
    if(result?.error)throw new DOMException(result.error,'DiarySyncUnavailable');
    return result;
  }
  const directory=(prefix='')=>({
    id,name,displayPath,kind:'directory',nativeSync:true,
    unchangedResources:desktopDirectoryAPI.unchangedResources
      ?paths=>desktopDirectoryAPI.unchangedResources(id,paths):null,
    async hasExternalChange(){return (await desktopDirectoryAPI.revision(id))!==revision},
    async getDirectoryHandle(child){return directory(prefix+child+'/')},
    async getFileHandle(child,{create=false}={}){
      const file=prefix+child;
      const result=create?null:checked(await desktopDirectoryAPI.read(id,file));
      if(file==='diary.json'&&result)revision=result.revision;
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
            async write(value){data=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(await value.arrayBuffer())},
            async close(){
              const written=checked(await desktopDirectoryAPI.write(id,file,data,revision));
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
