const appUpdater=window.gravilogUpdater;
let checkingForUpdate=false;

if(appUpdater){
  appUpdater.onCheck(async()=>{
    if(checkingForUpdate)return;
    checkingForUpdate=true;
    let restarting=false;
    try{
      if(!await appUpdater.prepare())return;
      document.body.inert=true;
      flushEditorDraft();
      let timeout;
      try{
        const finished=await Promise.race([
          fileWritePromise.then(()=>true),
          new Promise(resolve=>{timeout=setTimeout(()=>resolve(false),15000)}),
        ]);
        if(!finished||fileWritePending||hasPendingSync()||mountConflict||latestFileSnapshot){
          document.body.inert=false;
          alert('日记还有待同步的内容或冲突。请处理后再次选择「检查更新」。');
          return;
        }
      }finally{clearTimeout(timeout)}
      await appUpdater.install();
      restarting=true;
    }catch(error){
      console.error('应用更新失败',error);
      document.body.inert=false;
      alert('无法安装更新，请稍后重试。');
    }finally{
      if(!restarting){
        document.body.inert=false;
        checkingForUpdate=false;
      }
    }
  });
}
