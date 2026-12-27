(() => {
  if (!window.gravilogWindows) return;

  document.body.classList.add('windows-client');
  const header = document.createElement('header');
  header.className = 'windows-titlebar';
  header.innerHTML = `<div class="windows-titlebar-content">
    <div class="windows-brand"><img src="./gravilog.png" alt="" draggable="false"><span>Gravilog</span></div>
  </div>`;
  document.body.prepend(header);
})();
