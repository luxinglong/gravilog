// Runs only in the isolated preview. Keep SMIL and CSS on one controllable clock.
const svgAnimation = (() => {
  let player;
  const { seconds } = svgSource;
  function timing(root, animations) {
    let duration = 0,
      loop = false;
    const periods = [];
    function include(begin, length, repeats, limit = Infinity) {
      if (!Number.isFinite(length) || length <= 0) return;
      if (!Number.isFinite(repeats) && limit === Infinity) {
        loop = true;
        periods.push(Math.max(1, Math.round(length * 1000)));
        duration = Math.max(duration, Math.max(0, begin) + length);
      } else duration = Math.max(duration, Math.min(limit, begin + length * repeats));
    }
    for (const el of root.querySelectorAll('animate,animateMotion,animateTransform')) {
      const start = seconds(el.getAttribute('begin'));
      const limit = (name) =>
        !el.hasAttribute(name) || el.getAttribute(name) === 'indefinite' ? Infinity : seconds(el.getAttribute(name));
      include(
        start,
        seconds(el.getAttribute('dur')),
        el.getAttribute('repeatCount') === 'indefinite' ? Infinity : Number(el.getAttribute('repeatCount') || 1),
        Math.min(limit('end'), start + limit('repeatDur')),
      );
    }
    for (const a of animations) {
      const t = a.effect.getComputedTiming();
      include(t.delay / 1000, t.duration / 1000, t.iterations);
    }
    // Use a common cycle where practical so several repeating tracks wrap together.
    function gcd(a, b) {
      return b ? gcd(b, a % b) : a;
    }
    let cycle = 1;
    for (const p of periods) {
      cycle = (cycle / gcd(cycle, p)) * p;
      if (cycle > 120000) break;
    }
    if (loop && cycle <= 120000) duration = (Math.ceil((duration * 1000) / cycle) * cycle) / 1000;
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400)
      throw Error('请检查动画时长，最长支持 24 小时。');
    return { duration, loop };
  }

  function stop() {
    if (player) cancelAnimationFrame(player.raf);
    player = null;
  }

  function mount(xml, result) {
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const root = document.importNode(xml, true);
    const original = root.getAttribute('style');
    if (!root.hasAttribute('viewBox')) root.setAttribute('viewBox', '0 0 ' + result.width + ' ' + result.height);
    const ratio = result.width / result.height;
    host.style.cssText = 'overflow:hidden; width:min(95vw,' + 94 * ratio + 'vh); aspect-ratio:' + ratio;
    root.style.cssText += ';display:block;width:100%!important;height:100%!important;pointer-events:none';
    shadow.append(root);
    stage.replaceChildren(host);
    root.pauseAnimations();
    const css = root.getAnimations({ subtree: true });
    if (!css.length && !root.querySelector('animate,animateTransform,animateMotion')) {
      // Unused keyframes do not turn an otherwise static file into an animation.
      send({ revision, ...result });
      return;
    }
    if (css.length > 1000) throw Error('动画数量过多，请简化图形。');
    css.forEach((a) => a.pause());
    const { duration, loop } = timing(root, css);
    const p = { root, original, duration, loop, css, time: 0, playing: false, rate: 1, last: 0 };
    player = p;
    send({ revision, ...result, duration, loop });
    setTime(0);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
  }

  function setTime(value) {
    const p = player;
    p.time = Math.min(p.duration, Math.max(0, value));
    p.root.setCurrentTime(p.time);
    for (const a of p.css) a.currentTime = p.time * 1000;
  }
  function report() {
    const { time, playing, loop } = player;
    send({ revision, playback: { time, playing, loop } });
  }
  function tick(now) {
    const p = player;
    let next = p.time + (Math.max(0, now - p.last) / 1000) * p.rate;
    p.last = now;
    if (next >= p.duration) {
      if (p.loop) next %= p.duration;
      else p.playing = false;
    }
    setTime(next);
    if (!p.playing || now - p.update >= 50) {
      report();
      p.update = now;
    }
    if (p.playing) p.raf = requestAnimationFrame(tick);
  }
  function play() {
    const p = player;
    if (p.playing) return;
    if (p.time >= p.duration) setTime(0);
    p.playing = true;
    p.last = p.update = performance.now();
    p.raf = requestAnimationFrame(tick);
    report();
  }

  // SVG images rasterize at t=0. Offset each track to sample the displayed
  // frame while keeping the original animation intact for the SVG download.
  function snapshot() {
    const { root, original, time, css } = player;
    const copy = root.cloneNode(true);
    if (original === null) copy.removeAttribute('style');
    else copy.setAttribute('style', original);
    for (const el of copy.querySelectorAll('animate,animateTransform,animateMotion')) {
      for (const name of ['begin', 'end']) {
        if (name === 'end' && (!el.hasAttribute(name) || el.getAttribute(name) === 'indefinite')) continue;
        el.setAttribute(name, (seconds(el.getAttribute(name)) - time).toFixed(6) + 's');
      }
    }
    if (css.length) {
      const elements = [root, ...root.querySelectorAll('*')];
      const clones = [copy, ...copy.querySelectorAll('*')];
      for (const el of new Set(css.map((a) => a.effect.target))) {
        const style = clones[elements.indexOf(el)].style;
        const delays = getComputedStyle(el)
          .animationDelay.split(',')
          .map((delay) => seconds(delay) - time + 's');
        style.setProperty('animation-delay', delays.join(','), 'important');
        style.setProperty('animation-play-state', 'paused', 'important');
      }
    }
    return new XMLSerializer().serializeToString(copy);
  }

  function control(action, value) {
    const p = player;
    if (!p) return;
    if (action === 'frame') {
      try {
        send({ revision, frame: snapshot() });
      } catch {
        send({ revision, frame: null });
      }
      return;
    }
    if (action === 'toggle' && !p.playing) return play();
    if (action === 'seek' || action === 'toggle' || action === 'restart') {
      cancelAnimationFrame(p.raf);
      p.playing = false;
      if (action === 'seek' && Number.isFinite(value)) setTime(value);
      if (action === 'restart') {
        setTime(0);
        return play();
      }
    }
    if (action === 'loop') p.loop = !p.loop;
    if (action === 'rate' && [0.5, 1, 1.5, 2].includes(value)) p.rate = value;
    report();
  }
  return { stop, mount, control };
})();
