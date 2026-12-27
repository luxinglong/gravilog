(() => {
  const api = window.gravilogSettings;
  if (!api) return;

  document.body.classList.add('desktop-client', api.platform === 'darwin' ? 'macos-client' : 'windows-client');
  const header = document.createElement('header');
  header.className = 'desktop-titlebar';
  header.innerHTML = `<div class="desktop-titlebar-content">
    <div class="desktop-brand"><img src="./src/assets/symbol-print.svg" alt="Gravilog" draggable="false"></div>
  </div>`;
  document.body.prepend(header);
})();
