(() => {
  const api = window.gravilogSettings;
  if (!api) return;

  document.body.classList.add('desktop-client', api.platform === 'darwin' ? 'macos-client' : 'windows-client');
  const header = document.createElement('header');
  header.className = 'desktop-titlebar';
  if (api.platform !== 'darwin') {
    header.innerHTML = `<div class="desktop-titlebar-content">
      <div class="desktop-brand"><img src="./gravilog.png" alt="" draggable="false"><span>Gravilog</span></div>
    </div>`;
  }
  document.body.prepend(header);
})();
