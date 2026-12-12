(() => {
  const toolbar = document.getElementById('fbar');
  const tooltip = document.getElementById('toolbarTooltip');
  const name = tooltip.querySelector('.toolbar-tooltip-name');
  const help = tooltip.querySelector('.toolbar-tooltip-help');
  let target = null;
  let timer;

  function hide() {
    clearTimeout(timer);
    target?.removeAttribute('aria-describedby');
    target = null;
    tooltip.hidden = true;
  }

  function show(button) {
    name.textContent = button.getAttribute('aria-label');
    help.textContent = button.dataset.help;
    tooltip.hidden = false;
    button.setAttribute('aria-describedby', tooltip.id);
    const rect = button.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const below = rect.bottom + 8;
    tooltip.style.left = `${Math.max(8, Math.min(rect.left + (rect.width - width) / 2, innerWidth - width - 8))}px`;
    tooltip.style.top = `${below + height < innerHeight - 8 ? below : Math.max(8, rect.top - height - 8)}px`;
  }

  function prepare(event, delay) {
    const button = event.target.closest('button[data-help]');
    if (!button || target === button) return;
    hide();
    target = button;
    if (delay) timer = setTimeout(() => show(button), delay);
    else show(button);
  }

  toolbar.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') prepare(event, 450);
  });
  toolbar.addEventListener('pointerout', event => {
    if (target?.contains(event.target) && !target.contains(event.relatedTarget)) hide();
  });
  toolbar.addEventListener('focusin', event => {
    if (event.target.matches(':focus-visible')) prepare(event, 0);
  });
  toolbar.addEventListener('focusout', hide);
  toolbar.addEventListener('scroll', hide, { passive: true });
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  window.addEventListener('resize', hide);
  window.addEventListener('blur', hide);
})();
