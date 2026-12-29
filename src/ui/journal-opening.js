// Match the four-line logo's 64-unit grid inside the rounded tile.
const withJournalOpening = (() => {
  const widths = [48, 32, 48, 22];
  const tones = [1, 0.55, 0.22, 0.08];
  const gridScale = 4.75 / 360;
  const stroke = 3.6;
  const rowGap = 11;
  const movements = 2;
  const stepMillis = 1350;
  let active = false;

  function pose(row, opacity = tones[row], scale = 1) {
    return {
      transform: `translateY(${((row * rowGap) / stroke) * 100}%) scaleX(${scale})`,
      opacity,
    };
  }

  function createMark() {
    const mark = document.createElement('div');
    mark.className = 'opening-mark';
    mark.setAttribute('aria-hidden', 'true');
    for (const [row, width] of widths.entries()) {
      const line = document.createElement('i');
      Object.assign(line.style, pose(row), { width: (width + stroke) * gridScale * 100 + '%' });
      mark.append(line);
    }
    return mark;
  }

  // Recycle the lowest line only when invisible. Its replacement grows while
  // the other three settle. All four use one timeline and compositor properties.
  function keyframes(index) {
    const frames = [];
    for (let step = 0; step < movements; step++) {
      const row = (index + step) % widths.length;
      const add = (time, state, easing = 'linear') =>
        frames.push({ offset: (step + time) / movements, ...state, easing });
      if (row === widths.length - 1) {
        add(0, pose(row), 'cubic-bezier(.42,0,.7,.5)');
        add(0.28, pose(row + 0.86, 0));
        add(0.29, pose(0, 0, 0.065), 'ease-out');
        add(0.42, pose(0, 1, 0.23), 'cubic-bezier(.2,.43,.21,1)');
        add(1, pose(0));
      } else {
        const next = row + 1;
        const lag = (2 - row) * 0.035;
        if (step === 0) add(0, pose(row));
        add(0.015 + lag, pose(row), 'cubic-bezier(.42,0,.72,.44)');
        add(0.37 + lag, pose(next + 0.09, tones[next]), 'cubic-bezier(.15,.75,.3,1)');
        add(0.58 + lag, pose(next - 0.026, tones[next]), 'ease-in-out');
        add(0.87 + lag, pose(next));
        if (step === movements - 1) add(1, pose(next));
      }
    }
    return frames;
  }

  async function playOpeningSteps(mark, signal) {
    const animations = Array.from(mark.children, (line, index) =>
      line.animate(keyframes(index), { duration: movements * stepMillis, fill: 'forwards' }),
    );
    function visibility() {
      const hidden = document.hidden || window.gravilogAppearance?.windowVisible?.() === false;
      for (const animation of animations) {
        if (animation.playState === 'finished') continue;
        if (hidden) animation.pause();
        else if (animation.playState === 'paused') animation.play();
      }
    }
    document.addEventListener('visibilitychange', visibility, { signal });
    window.addEventListener('gravilog-window-visibility', visibility, { signal });
    signal.addEventListener('abort', () => animations.forEach((animation) => animation.cancel()), { once: true });
    visibility();
    await Promise.all(animations.map((animation) => animation.finished));
  }

  return async function withJournalOpening(open) {
    // Restoring a directory calls this function again for the actual read.
    if (active || !window.desktopDiarySync) return open();

    const events = new AbortController();
    const { signal } = events;
    const cover = document.createElement('dialog');
    cover.id = 'journalOpening';
    cover.setAttribute('aria-label', '正在打开日记');
    const mark = createMark();
    cover.innerHTML = '<strong>Gravilog</strong><span role="status">正在打开日记…</span>';
    cover.prepend(mark);
    function updateTheme() {
      cover.dataset.theme = systemIsDark() ? 'dark' : 'light';
    }
    updateTheme();
    systemAppearanceQuery.addEventListener('change', updateTheme, { signal });
    window.addEventListener('gravilog-system-appearance', updateTheme, { signal });
    cover.addEventListener('cancel', (event) => event.preventDefault());
    // A modal keeps clicks and typing out of the diary while it loads behind the logo.
    cover.addEventListener('keydown', (event) => event.stopPropagation());
    document.body.append(cover);
    try {
      cover.showModal();
    } catch {
      events.abort();
      cover.remove();
      return open();
    }

    active = true;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const playback = reduced
      ? null
      : playOpeningSteps(mark, signal).catch((error) => {
          if (!signal.aborted) console.warn('无法播放启动动画', error);
        });
    try {
      const result = await open();
      const message = document.getElementById('mountMsg');
      if (!reduced && !mountConflict && !message.classList.contains('err')) {
        cover.classList.add('ready');
        // OneDrive can restore a cached diary and report a conflict during playback.
        const errors = new MutationObserver(() => {
          if (message.classList.contains('err')) events.abort();
        });
        errors.observe(message, { attributes: true, attributeFilter: ['class'] });
        signal.addEventListener('abort', () => errors.disconnect(), { once: true });
        // Let a verified journal open immediately, even on a cache hit.
        // Keep the original animation for legacy diaries and the picker.
        if (syncReady && directoryHandle?.journal) {
          for (const animation of mark.getAnimations({ subtree: true })) animation.finish();
        }
        await playback;
        if (signal.aborted) return result;
        const fade = cover.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: syncReady && directoryHandle?.journal ? 120 : 300,
          easing: 'ease-in-out',
          fill: 'forwards',
        });
        signal.addEventListener('abort', () => fade.cancel(), { once: true });
        await fade.finished.catch(() => {});
      }
      return result;
    } finally {
      events.abort();
      active = false;
      cover.close();
      cover.remove();
      if (syncReady) {
        updateEditorEditability();
        // On phones, leave the keyboard closed until the user taps the editor.
        const mobile = document.body.classList.contains('android-app');
        if (!mobile && doc.isContentEditable && !document.querySelector('dialog[open]')) {
          doc.focus({ preventScroll: true });
        }
      }
    }
  };
})();
