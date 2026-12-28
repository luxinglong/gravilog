// Both the editor preview and the journal image use the same static/animated SVG policy.
// Parsing is inert. The journal never inserts user-provided XML into its DOM.
const svgSource = (() => {
  const tags = new Set(['animate', 'animateTransform', 'animateMotion', 'mpath']);
  const properties = new Set(
    (
      'transform gradientTransform patternTransform x y x1 y1 x2 y2 cx cy r rx ry fx fy fr ' +
      'width height d points fill fill-opacity stroke stroke-opacity stroke-width stroke-dasharray stroke-dashoffset ' +
      'opacity color stop-color stop-opacity offset flood-color flood-opacity visibility display font-size letter-spacing ' +
      'viewBox stdDeviation dx dy rotate'
    ).split(' '),
  );

  function seconds(value) {
    const text = (value || '0').trim();
    const match = text.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(ms|s|min|h)?$/);
    if (match) return Number(match[1]) * ({ ms: 0.001, min: 60, h: 3600 }[match[2]] || 1);
    if (/^(?:\d+:)?\d{1,2}:\d{2}(?:\.\d+)?$/.test(text)) {
      return text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
    }
    throw Error('动画时间请用秒或毫秒表示，例如 2s 或 500ms。');
  }

  function validate(el) {
    if (el.localName === 'mpath') {
      if (el.parentElement?.localName !== 'animateMotion') throw Error('mpath 需要放在 animateMotion 内。');
      return;
    }
    const attr = el.getAttribute('attributeName');
    if (
      el.localName === 'animate'
        ? !properties.has(attr)
        : el.localName === 'animateTransform'
          ? !['transform', 'gradientTransform', 'patternTransform'].includes(attr)
          : attr !== null
    ) {
      throw Error('不支持该动画属性，请使用位置、形状、颜色或透明度等绘图属性。');
    }
    if (
      el.localName === 'animateTransform' &&
      !['rotate', 'scale', 'translate', 'skewX', 'skewY'].includes(el.getAttribute('type'))
    ) {
      throw Error('请指定 animateTransform 的变换类型。');
    }
    const duration = seconds(el.getAttribute('dur'));
    const count = el.getAttribute('repeatCount') || '1';
    if (
      !(duration > 0 && duration <= 86400) ||
      (count !== 'indefinite' && !(Number(count) > 0 && Number.isFinite(Number(count))))
    ) {
      throw Error('请设置有效的动画时长和重复次数，例如 dur="4s"。');
    }
    for (const name of ['begin', 'end', 'repeatDur']) {
      const value = el.getAttribute(name);
      if (value && !(name !== 'begin' && value === 'indefinite')) seconds(value);
    }
  }

  // Validate XML before preview. Static drawings stay in image mode. Only
  // checked animation elements are mounted inside a sandboxed shadow tree.
  const svgNamespace = 'http://www.w3.org/2000/svg';
  const svgElements = new Set(
    (
      'svg title desc defs g symbol use path rect circle ellipse line polyline polygon ' +
      'text tspan textPath style linearGradient radialGradient stop clipPath mask marker pattern ' +
      'filter feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix ' +
      'feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR ' +
      'feGaussianBlur feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting ' +
      'feSpotLight feTile feTurbulence'
    ).split(' '),
  );

  function checkPaint(value) {
    // Only references to definitions in this same drawing are supported.
    const local = value.replace(/url\(\s*(['"]?)#[\w.:-]+\1\s*\)/gi, '');
    if (/url\s*\(|@|\\|\/\*|image-set\s*\(/i.test(local)) throw Error('SVG 样式仅支持图内引用，请移除外部资源。');
  }

  function parseSvg(source, allowMotion) {
    if (!source.trim()) throw Error('请输入 SVG 源码。');
    if (source.length > 2_000_000) throw Error('SVG 源码过大，请先简化图形。');
    if (/<!DOCTYPE|<!ENTITY|<\?(?!xml\s)/i.test(source)) throw Error('请移除 SVG 文档声明、实体或外部样式表。');
    const parser = new DOMParser();
    let xml = parser.parseFromString(source.trim(), 'image/svg+xml');
    const error = xml.querySelector('parsererror');
    if (error) {
      const location = error.textContent.match(/line (\d+) at column (\d+)/);
      const where = location ? '（第 ' + location[1] + ' 行，第 ' + location[2] + ' 列）' : '';
      throw Error('SVG 格式错误' + where + '，请检查标签和属性。');
    }
    // Fragments copied from HTML often omit the default XML namespace.
    if (xml.documentElement.localName === 'svg' && !xml.documentElement.namespaceURI) {
      xml.documentElement.setAttribute('xmlns', svgNamespace);
      xml = parser.parseFromString(new XMLSerializer().serializeToString(xml.documentElement), 'image/svg+xml');
    }
    const root = xml.documentElement;
    if (root.localName !== 'svg' || root.namespaceURI !== svgNamespace) {
      throw Error('请粘贴完整的 <svg>…</svg> 源码。');
    }
    const elements = xml.querySelectorAll('*');
    if (elements.length > 20000) throw Error('SVG 元素过多，请先简化图形。');
    let animated = false,
      tracks = 0;
    for (const el of elements) {
      const motion = allowMotion && tags.has(el.localName);
      if (el.namespaceURI !== svgNamespace || (!svgElements.has(el.localName) && !motion)) {
        throw Error('不支持此 SVG 元素，请移除 <' + el.localName + '> 元素。');
      }
      if (motion) {
        if (++tracks > 1000) throw Error('动画数量过多，请简化图形。');
        validate(el);
        animated = true;
      }
      if (el.localName === 'style') {
        const css = el.textContent;
        const safe = allowMotion ? css.replace(/@(?:-webkit-)?keyframes\s+/gi, '') : css;
        if (css !== safe) animated = true;
        checkPaint(safe);
      }
      for (const attr of el.attributes) {
        const key = attr.localName.toLowerCase();
        if (/^on/.test(key) || key === 'base' || key === 'src' || (key === 'href' && !/^#[\w.:-]+$/.test(attr.value))) {
          throw Error('SVG 不支持事件、脚本和外部资源，请移除 ' + attr.name + ' 属性。');
        }
        if (key === 'style' || /url|\\|\/\*/i.test(attr.value)) checkPaint(attr.value);
      }
    }

    const box = root.viewBox.baseVal;
    const hasBox = root.hasAttribute('viewBox');
    if (hasBox && !(box.width > 0 && box.height > 0)) throw Error('viewBox 的宽度和高度必须大于零。');
    function length(key) {
      const value = root.getAttribute(key);
      if (value === null || value.endsWith('%') || value === 'auto') return null;
      const pixels = root[key].baseVal.value;
      if (!(pixels > 0)) throw Error('请为 SVG 设置有效的宽度和高度。');
      return pixels;
    }
    let width = length('width'),
      height = length('height');
    if (hasBox) {
      width ??= height ? (height * box.width) / box.height : box.width;
      height ??= (width * box.height) / box.width;
    }
    width = Math.ceil(width ?? 300);
    height = Math.ceil(height ?? 150);
    if (Math.max(width, height) > 32768) throw Error('SVG 尺寸过大，请缩小宽度或高度。');
    root.setAttribute('width', width);
    root.setAttribute('height', height);
    const result = { svg: new XMLSerializer().serializeToString(root), width, height };
    return { result, animation: animated ? root : null };
  }

  return { seconds, svgNamespace, parseSvg };
})();
