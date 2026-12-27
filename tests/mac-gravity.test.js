const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup(reduce = false) {
  let now = 0;
  const listeners = {}, frames = new Map();
  const editor = { scrollTop: 0, clientHeight: 800, scrollHeight: 8800 };
  const context = {
    editor,
    window: { addEventListener: (type, fn) => { listeners[type] = fn; } },
    matchMedia: () => ({ matches: reduce, addEventListener() {} }),
    performance: { now: () => now },
    requestAnimationFrame: fn => { frames.set(1, fn); return 1; },
    cancelAnimationFrame: id => frames.delete(id),
  };
  const source = fs.readFileSync(path.join(__dirname, '../src/core/mac-gravity.js'), 'utf8');
  const gravity = vm.runInNewContext(source + '\ncreateMacGravity(editor)', context);
  function tick(ms) {
    now += ms;
    const frame = frames.get(1);
    frames.clear();
    frame?.(now);
    return editor.scrollTop;
  }
  function wheel(deltaY, options = {}) {
    let prevented = false;
    gravity.wheel({ deltaY, deltaX: 0, cancelable: true, preventDefault: () => { prevented = true; }, ...options });
    return prevented;
  }
  return { editor, tick, wheel, listeners };
}

test('a firm flick accelerates through 340 ms and settles after 720 ms at any frame rate', () => {
  const { wheel, tick } = setup();
  wheel(120);
  tick(0);
  const a = tick(100), b = tick(100), c = tick(100);
  expect(b - a).toBeGreaterThan(a);
  expect(c - b).toBeGreaterThan(b - a);
  const peak = tick(40);
  const coast = tick(40);
  expect((peak - c) / 40).toBeGreaterThan((c - b) / 100);
  const end = tick(340);
  expect(end).toBeGreaterThan(2 * 800);
  expect(end - coast).toBeLessThan(peak);
  expect(tick(100)).toBe(end);
  const other = setup();
  other.wheel(120);
  expect(other.tick(720)).toBeCloseTo(end);
});

test('slow scrolling tracks input, a reversal cancels the fall, and a click stops motion', () => {
  const { wheel, tick, listeners, editor } = setup();
  wheel(4);
  expect(tick(150)).toBe(4);
  editor.scrollTop = 2000;
  wheel(120);
  const turn = tick(110);
  wheel(-120);
  const a = tick(50), b = tick(50);
  expect(turn - a).toBeGreaterThan(a - b);
  expect(a).toBeGreaterThan(b);
  listeners.pointerdown();
  expect(tick(500)).toBe(b);
});

test('momentum events do not stack multiple falls and the bottom edge releases immediately', () => {
  const { wheel, tick, editor } = setup();
  for (let i = 0; i < 15; i++) {
    wheel(60);
    tick(16);
  }
  const total = tick(600);
  expect(total).toBeGreaterThan(15 * 60 + 800 * 2);
  expect(total).toBeLessThanOrEqual(15 * 60 + 800 * 2.2);
  editor.scrollTop = 7995;
  wheel(120);
  expect(tick(80)).toBe(8000);
  wheel(-3);
  expect(tick(100)).toBe(7997);
});

test('native zoom, horizontal gestures and reduced motion stay available', () => {
  const { wheel } = setup();
  expect(wheel(120, { ctrlKey: true })).toBe(false);
  expect(wheel(1, { deltaX: 50 })).toBe(false);
  expect(setup(true).wheel(120)).toBe(false);
});
