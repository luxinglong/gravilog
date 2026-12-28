// Leave img.src and the serialized journal untouched. A transient image rule
// plays validated SVGs in image mode, without scripts or an iframe per diagram.
(() => {
  const selector = 'img[alt="SVG 动画"][data-canvas-id][data-canvas-scene]';
  const sheet = new CSSStyleSheet({ media: 'screen and (prefers-reduced-motion: no-preference)' });
  document.adoptedStyleSheets.push(sheet);
  const visible = new Map();
  const watched = new Set();

  function update(img, show) {
    const previous = visible.get(img);
    if (previous) {
      if (show && previous.scene === img.dataset.canvasScene && previous.id === img.dataset.canvasId) return;
      const index = Array.from(sheet.cssRules).indexOf(previous.rule);
      if (index >= 0) sheet.deleteRule(index);
      visible.delete(img);
    }
    if (!show || !doc.contains(img) || !img.matches(selector)) return;
    const id = img.dataset.canvasId;
    const scene = decodeCanvasScene(img.dataset.canvasScene);
    if (scene?.type !== 'svg' || !scene.animated || typeof scene.source !== 'string') return;
    try {
      const { result, animation } = svgSource.parseSvg(scene.source, true);
      if (!animation) return;
      const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(result.svg);
      const index = sheet.insertRule('#doc img[data-canvas-id="' + CSS.escape(id) + '"][alt="SVG 动画"] {}');
      const rule = sheet.cssRules[index];
      rule.style.content = 'url("' + url + '")';
      // Preserve the dimensions of the PNG placeholder when playback starts.
      if (img.naturalWidth) rule.style.width = img.naturalWidth + 'px';
      visible.set(img, { id, scene: img.dataset.canvasScene, rule });
    } catch {
      // Invalid or unsupported animations keep their PNG cover.
    }
  }
  const viewport = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) update(target, isIntersecting && watched.has(target));
  });
  function watch(img) {
    if (watched.has(img)) return;
    watched.add(img);
    viewport.observe(img);
  }
  function scan(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(selector)) watch(node);
    else node.querySelectorAll(selector).forEach(watch);
  }
  new MutationObserver((records) => {
    let prune = false;
    for (const change of records) {
      if (change.type === 'childList') {
        change.addedNodes.forEach(scan);
        if (change.removedNodes.length) prune = true;
      } else {
        const img = change.target;
        if (img.matches(selector)) {
          watch(img);
          if (visible.has(img)) update(img, true);
        } else prune = true;
      }
    }
    if (prune) {
      for (const img of watched) {
        if (doc.contains(img) && img.matches(selector)) continue;
        viewport.unobserve(img);
        watched.delete(img);
        update(img, false);
      }
    }
  }).observe(doc, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['alt', 'data-canvas-id', 'data-canvas-scene'],
  });
  doc.addEventListener(
    'load',
    (event) => {
      const img = event.target;
      if (visible.has(img) && img.naturalWidth) visible.get(img).rule.style.width = img.naturalWidth + 'px';
    },
    true,
  );
  scan(doc);
})();
