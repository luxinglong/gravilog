// Browsing is transient. Only opening the detail dialog records a visit.
function libraryBrowser({ shelf, grid, focus, hasBottomBar, preview, art, showTools, revealEntry }) {
  const query = shelf.querySelector('#libraryQuery');
  const main = shelf.querySelector('main');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let entries = [];
  let index = -1;
  let total = 0;
  let pending, hoverTimer, pulled, swipe;

  // Move only the visual binding. The original button keeps its exact hit area,
  // so a projecting jacket can't catch the pointer meant for the next spine.
  function putBack() {
    if (!pulled) return;
    const entry = pulled;
    const { open } = entry;
    open.classList.remove('lib-pulled');
    const cover = open.querySelector('.lib-jacket > .lib-art');
    if (cover) entry.cleanup = setTimeout(() => cover.remove(), 300);
    pulled = null;
  }

  function takeOut(entry) {
    if (entry === pulled) return;
    putBack();
    if (reduced.matches || !entry.open.closest('.lib-tier') || entry.open.hasAttribute('data-select-book')) return;
    clearTimeout(entry.cleanup);
    const jacket = entry.open.querySelector('.lib-jacket');
    if (jacket && !jacket.firstChild) jacket.append(art(entry.book));
    entry.open.classList.add('lib-pulled');
    pulled = entry;
  }

  function stop() {
    clearTimeout(hoverTimer);
    pending = null;
    putBack();
  }

  function choose(next, reveal = false, pull = false) {
    const entry = entries[next];
    if (!entry) return;
    if (!entry.open.isConnected) revealEntry(next);
    if (pull) takeOut(entry);
    if (index !== next) {
      const before = entries[index]?.open;
      if (before) {
        before.removeAttribute('aria-current');
        before.tabIndex = -1;
      }
      index = next;
      entry.open.setAttribute('aria-current', 'true');
      entry.open.tabIndex = 0;
      preview(entry.book, entry.order, total);
    }
    if (reveal) {
      const box = entry.open.getBoundingClientRect();
      const bounds = main.getBoundingClientRect();
      const bottom = hasBottomBar() && !focus.hidden ? focus.getBoundingClientRect().top : bounds.bottom;
      if (box.top < bounds.top + 6 || box.bottom > bottom - 6) {
        entry.open.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'instant' : 'smooth' });
      }
    }
  }

  function reset(items, preferred) {
    stop();
    const previous = entries[index]?.open;
    if (previous) {
      previous.removeAttribute('aria-current');
      previous.tabIndex = -1;
    }
    const rebuilt = entries !== items;
    entries = items;
    index = -1;
    total = 0;
    entries.forEach((entry, i) => {
      if (rebuilt) {
        entry.open.dataset.position = i;
        entry.open.tabIndex = -1;
      }
      entry.order = entry.dim ? -1 : total++;
    });
    if (!total) {
      if (entries.length) preview(null);
      return;
    }
    const initial = entries.findIndex((entry) => !entry.dim && entry.book.id === preferred);
    choose(initial < 0 ? entries.findIndex((entry) => !entry.dim) : initial);
  }

  // A dimmed book can still be inspected. Paging stays within the highlighted set.
  function step(delta, pull = false) {
    if (!total) return;
    stop();
    let next = index;
    do {
      next = (next + delta + entries.length) % entries.length;
    } while (entries[next].dim);
    choose(next, true, pull);
  }

  focus.addEventListener(
    'touchstart',
    (event) => {
      swipe = event.touches.length === 1 ? event.touches[0] : null;
    },
    { passive: true },
  );
  focus.addEventListener(
    'touchend',
    (event) => {
      if (!swipe || !event.changedTouches.length || total < 2) return;
      const dx = event.changedTouches[0].clientX - swipe.clientX;
      const dy = event.changedTouches[0].clientY - swipe.clientY;
      if (Math.abs(dx) > Math.max(42, Math.abs(dy) * 1.5)) step(dx < 0 ? 1 : -1);
      swipe = null;
    },
    { passive: true },
  );

  // Use the real positions for vertical movement, including stacks and group boundaries.
  function vertical(direction) {
    const here = entries[index].open.getBoundingClientRect();
    const x = here.x + here.width / 2;
    let closest = index,
      distance = Infinity;
    entries.forEach(({ open, dim }, i) => {
      if (dim || !open.isConnected) return;
      const box = open.getBoundingClientRect();
      const dy = direction > 0 ? box.top - here.bottom : here.top - box.bottom;
      if (dy < -1) return;
      const score = Math.hypot(box.x + box.width / 2 - x, dy * 2);
      if (score < distance) {
        closest = i;
        distance = score;
      }
    });
    return closest;
  }

  shelf.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey) return;
    const target = event.target;
    const key = event.key;
    const search = (event.ctrlKey || event.metaKey) && key.toLowerCase() === 'f';
    if (search || (key === '/' && !target.matches('input, select'))) {
      event.preventDefault();
      stop();
      showTools(true);
      query.focus();
      query.select();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (target === query && key === 'Escape' && query.value) {
      event.preventDefault();
      query.value = '';
      query.dispatchEvent(new Event('input'));
      return;
    }
    if (!total || target.matches('select') || target.closest('#libraryMenu')) return;
    const onGrid = grid.contains(target);
    if (target === query && !['Enter', 'ArrowDown'].includes(key)) return;
    if (target === query || (onGrid && key === 'Home'))
      choose(
        entries.findIndex((e) => !e.dim),
        true,
        true,
      );
    else if (key === 'Enter' && (target === shelf || target.id === 'libraryTitle')) entries[index].open.click();
    else if (key === 'ArrowLeft' || key === 'ArrowRight') step(key === 'ArrowLeft' ? -1 : 1, true);
    else if (onGrid && key === 'End')
      choose(
        entries.findLastIndex((e) => !e.dim),
        true,
        true,
      );
    else if (onGrid && (key === 'ArrowUp' || key === 'ArrowDown'))
      choose(vertical(key === 'ArrowUp' ? -1 : 1), true, true);
    else return;
    event.preventDefault();
    entries[index].open.focus({ preventScroll: true });
  });

  grid.addEventListener('focusin', (event) => {
    const open = event.target.closest('.lib-open');
    if (open?.matches(':focus-visible')) {
      clearTimeout(hoverTimer);
      pending = null;
      choose(Number(open.dataset.position), false, true);
    }
  });
  grid.addEventListener('focusout', (event) => {
    if (event.target === pulled?.open) putBack();
  });
  grid.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || event.buttons || grid.classList.contains('lib-sizing')) return;
    const open = event.target.closest('.lib-card')?.querySelector('.lib-open');
    if (open === pending) return;
    stop();
    if (!open) return;
    pending = open;
    hoverTimer = setTimeout(() => choose(Number(open.dataset.position), false, true), 60);
  });
  grid.addEventListener('pointerdown', stop);
  grid.addEventListener('pointerleave', stop);
  main.addEventListener('scroll', stop, { passive: true });
  shelf.addEventListener('close', stop);
  window.addEventListener('blur', stop);
  return { reset, step, stop, choose };
}
