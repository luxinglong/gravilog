// Preferences and the optional image stay on this device, outside diary snapshots.
const journalGalleryArt = (() => {
  const titles = {
    lake: '松湖月影',
    coast: '海角灯塔',
    river: '烟雨江帆',
    orbit: '星环之旅',
    viaduct: '城市列车',
    lilies: '睡莲花池',
  };
  const scenes = Object.keys(titles);
  const key = 'gravilog.clock.gallery';
  const dialog = document.getElementById('journalGallery');
  const grid = dialog.querySelector('.gallery-grid');
  const status = dialog.querySelector('[role=status]');
  const daily = document.getElementById('galleryDaily');
  const lightMenu = dialog.querySelector('select');
  const fileInput = dialog.querySelector('[type=file]');
  const remove = document.getElementById('galleryRemove');
  const custom = document.getElementById('journalCustomArt');
  const canvas = document.querySelector('#journalClock canvas');
  const trigger = document.getElementById('galleryOpen');
  let customUrl;
  let initialized = false;
  let restored = false;
  let storageError = false;

  // Use the local calendar date even across daylight saving changes.
  function dayNumber(now) {
    return Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000;
  }
  function lightAt(hour) {
    if (hour < 6 || hour >= 19) return 'night';
    if (hour < 9) return 'dawn';
    return hour < 16 ? 'day' : 'twilight';
  }
  let prefs = {};
  try {
    prefs = JSON.parse(localStorage.getItem(key)) || {};
  } catch {
    /* Start with the original lake if settings are unavailable. */
  }
  let start = Number.isSafeInteger(prefs.start) ? prefs.start : null;
  let fixed = [...scenes, 'custom'].includes(prefs.fixed) ? prefs.fixed : '';
  let lighting = [...lightMenu.options].some((o) => o.value === prefs.lighting) ? prefs.lighting : 'auto';
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ start, fixed, lighting }));
      storageError = false;
    } catch {
      storageError = true;
    }
  }
  function sceneAt(day) {
    const index = (day - start) % scenes.length;
    return fixed || scenes[(index + scenes.length) % scenes.length];
  }
  function update(now = new Date()) {
    const day = dayNumber(now);
    if (start === null) {
      start = day;
      save();
    }
    const scene = sceneAt(day);
    const light =
      lighting === 'auto'
        ? document.body.classList.contains('dark')
          ? 'night'
          : 'day'
        : lighting === 'clock'
          ? lightAt(now.getHours())
          : lighting;
    const showCustom = scene === 'custom' && !!customUrl;
    custom.hidden = !showCustom;
    canvas.style.visibility = showCustom ? 'hidden' : '';
    if (!showCustom) paintJournalLandscape(canvas, light, scene === 'custom' ? 'lake' : scene);
    if (!dialog.open) return;
    daily.checked = !fixed;
    lightMenu.disabled = showCustom;
    lightMenu.value = lighting;
    remove.hidden = !customUrl;
    for (const tile of grid.children) {
      tile.setAttribute('aria-pressed', String(tile.dataset.scene === scene));
      if (tile.firstChild.nodeName === 'CANVAS') paintJournalLandscape(tile.firstChild, light, tile.dataset.scene);
    }
  }
  function apply() {
    save();
    update();
    describe();
  }
  function describe() {
    if (storageError) status.textContent = '暂时无法保存偏好，本次选择仅在当前窗口生效。';
    else if (fixed === 'custom') status.textContent = '已固定自定义画作，保留原色。';
    else
      status.textContent = fixed
        ? '已固定《' + titles[fixed] + '》。开启「每日一画」可恢复轮换。'
        : '每天零点更换画作，点击作品可固定显示。';
  }
  function tile(scene, title, picture) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.scene = scene;
    button.append(picture, title);
    button.onclick = () => {
      fixed = scene;
      apply();
    };
    grid.append(button);
  }
  function setCustom(url) {
    grid.querySelector('[data-scene=custom]')?.remove();
    if (customUrl) URL.revokeObjectURL(customUrl);
    customUrl = url;
    if (!url) {
      custom.removeAttribute('src');
      return;
    }
    custom.src = url;
    const thumb = new Image();
    thumb.alt = '';
    thumb.src = url;
    tile('custom', '自定义画作', thumb);
  }
  // Reuse the application's local IndexedDB store with a separate record key.
  async function imageRecord(value) {
    const db = await openHandleDB();
    try {
      return await (value === undefined ? getHandleRecord(db, key) : putHandleRecord(db, key, value));
    } finally {
      db.close();
    }
  }
  async function imageUrl(blob) {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
      return url;
    } catch {
      URL.revokeObjectURL(url);
      throw Error('图片无法读取，请换一张图片。');
    }
  }
  function busy(state) {
    document.getElementById('galleryImport').disabled = remove.disabled = state;
  }
  async function restore() {
    if (restored) return;
    restored = true;
    busy(true);
    try {
      const image = await imageRecord();
      if (image) setCustom(await imageUrl(image));
      else if (fixed === 'custom') {
        fixed = '';
        save();
        describe();
      }
      update();
    } catch {
      restored = false;
      if (fixed === 'custom') {
        fixed = '';
        update();
        status.textContent = '自定义画作无法读取，已暂时恢复每日一画。';
      }
    } finally {
      busy(false);
    }
  }
  trigger.onclick = () => {
    if (!initialized) {
      for (const name of scenes) {
        const thumb = document.createElement('canvas');
        thumb.width = canvas.width;
        thumb.height = canvas.height;
        tile(name, titles[name], thumb);
      }
      initialized = true;
    }
    dialog.showModal();
    update();
    describe();
    restore();
  };
  dialog.querySelector('header button').onclick = () => dialog.close();
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
  daily.onchange = () => {
    const day = dayNumber(new Date());
    if (daily.checked) {
      // Continue from the current scene so enabling daily mode doesn't skip it.
      start = day - Math.max(0, scenes.indexOf(fixed));
      fixed = '';
    } else fixed = sceneAt(day);
    apply();
  };
  window.addEventListener('gravilog-appearance-change', () => {
    if (lighting === 'auto' && (canvas.clientWidth || dialog.open)) update();
  });
  lightMenu.onchange = () => {
    lighting = lightMenu.value;
    apply();
  };
  document.getElementById('galleryImport').onclick = () => fileInput.click();
  fileInput.onchange = async () => {
    let [image] = fileInput.files;
    fileInput.value = '';
    if (!image) return;
    busy(true);
    let url;
    try {
      if (image.size > 10 * 1024 * 1024) throw Error('请使用不超过 10 MB 的图片。');
      if (image.type === 'image/svg+xml' || /\.svg$/i.test(image.name)) {
        const { result } = svgSource.parseSvg(await image.text(), true);
        image = new Blob([result.svg], { type: 'image/svg+xml' });
      } else if (!['image/png', 'image/jpeg', 'image/webp'].includes(image.type)) {
        throw Error('请选择 PNG、JPEG、WebP 或 SVG 文件。');
      }
      url = await imageUrl(image);
      await imageRecord(image);
      restored = true;
      setCustom(url);
      fixed = 'custom';
      apply();
    } catch (error) {
      if (url) URL.revokeObjectURL(url);
      status.textContent = url ? '本机无法保存画作，请检查可用空间。' : error.message;
    } finally {
      busy(false);
    }
  };
  remove.onclick = async () => {
    busy(true);
    try {
      await imageRecord(null);
      setCustom(null);
      if (fixed === 'custom') fixed = '';
      apply();
    } catch {
      status.textContent = '无法移除画作，请稍后重试。';
    } finally {
      busy(false);
    }
  };
  if (fixed === 'custom') restore();
  return { update };
})();
