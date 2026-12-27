// A Mac trackpad keeps emitting wheel events during native momentum.
// Add one bounded fall per flick, never another fall for each trailing event.
function createMacGravity(editor) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0, lastInput = -Infinity, direction = 0, recent = 0;
  let start = 0, lastFrame = 0, distance = 0, pending = 0, remainder = 0;
  let launched = false, boost = 0, initial = 0;

  function stop() {
    cancelAnimationFrame(frame);
    frame = direction = recent = pending = remainder = 0;
    launched = false;
    lastInput = -Infinity;
  }

  function move(pixels) {
    const limit = editor.scrollHeight - editor.clientHeight;
    const target = editor.scrollTop + pixels + remainder;
    editor.scrollTop = Math.min(limit, Math.max(0, target));
    // Keep subpixel deltas even when the viewport rounds scrollTop.
    remainder = target - editor.scrollTop;
    if (target <= 0 || target >= limit) stop();
  }

  // Integrated velocity. Keep accelerating after the initial trackpad flick.
  // The upward stroke starts at full speed and loses momentum immediately.
  function progress(ms) {
    if (direction < 0) return 1 - Math.pow(1 - Math.min(1, ms / 220), 3);
    const peak = 340, duration = 720;
    if (ms < peak) return ms * ms / (peak * duration);
    const remaining = Math.max(0, duration - ms);
    return 1 - remaining * remaining / ((duration - peak) * duration);
  }

  function tick(now) {
    now = Math.max(lastFrame, now);
    const end = progress(now - start);
    const fall = distance * (end - progress(lastFrame - start));
    const follow = pending * (1 - Math.exp(-(now - lastFrame) / 42));
    pending -= follow;
    lastFrame = now;
    frame = 0;
    if (fall + follow > 0) move(direction * (fall + follow));
    if (launched && (end < 1 || pending > 0.5)) frame = requestAnimationFrame(tick);
  }

  function wheel(e) {
    if (e.ctrlKey || e.metaKey || e.shiftKey || reduced.matches || !e.cancelable) return stop();
    if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    const now = performance.now();
    const sign = Math.sign(e.deltaY);
    if (direction !== sign || now - lastInput > 90) stop();
    direction = sign;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? editor.clientHeight : 1;
    const amount = Math.min(editor.clientHeight, Math.abs(e.deltaY) * unit);
    recent = recent * Math.exp(-(now - lastInput) / 42) + amount;
    lastInput = now;

    // A trackpad typically crosses the threshold before reaching peak speed.
    const threshold = direction > 0 ? 46 : 56;
    const strength = Math.min(1, Math.max(0, (recent - threshold) / (direction > 0 ? 80 : 100)));
    if (frame) {
      if (direction > 0 && now - start < 160) {
        distance = Math.max(distance, initial + boost * strength);
      }
      pending += amount;
      return;
    }
    if (launched || recent <= threshold) return move(direction * amount);

    const depth = editor.scrollTop / Math.max(1, editor.scrollHeight - editor.clientHeight);
    boost = Math.min(900, editor.clientHeight) * (direction > 0 ? 2.2 + 0.35 * depth : 0.14);
    initial = amount;
    distance = initial + boost * strength;
    launched = true;
    start = lastFrame = now;
    frame = requestAnimationFrame(tick);
  }

  window.addEventListener('pointerdown', stop, true);
  window.addEventListener('keydown', stop, true);
  window.addEventListener('blur', stop);
  reduced.addEventListener('change', stop);
  return { wheel, stop };
}
