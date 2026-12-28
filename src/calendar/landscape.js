// Each print has a stable seed. Redraw only when the scene or light changes.
function paintJournalLandscape(canvas, light, scene) {
  if (canvas.dataset.light === light && canvas.dataset.scene === scene) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const [sky, haze, horizon, hills, forest] = {
    dawn: ['#7369aa', '#ffc1a3', '#fff3ce', '#987e94', '#493c67'],
    night: ['#0a1645', '#214e9a', '#87b8d2', '#355989', '#081939'],
    twilight: ['#3e4e84', '#c78183', '#ffcd86', '#99606f', '#273352'],
    day: ['#386da3', '#85b6cb', '#ffe5a7', '#558492', '#123749'],
  }[light];
  let seed = 31;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function gradient(top, bottom, colors) {
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    colors.forEach((color, i) => fill.addColorStop(i / (colors.length - 1), color));
    return fill;
  }
  const night = light === 'night';
  const lowSun = light === 'twilight' || light === 'dawn';
  function disc(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function path(d, color, stroke, width = 1) {
    const shape = new Path2D(d);
    if (color) {
      ctx.fillStyle = color;
      ctx.fill(shape);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = width;
      ctx.stroke(shape);
    }
  }
  function skyLight(x, y, r) {
    ctx.fillStyle = gradient(0, 200, [sky, haze, horizon]);
    ctx.fillRect(0, 0, width, height);
    const glow = ctx.createRadialGradient(x, y, r, x, y, r * 3.8);
    glow.addColorStop(0, '#ffdc8799');
    glow.addColorStop(1, '#ffdd8700');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    disc(x, y, r, '#fff2c6');
    for (let i = 0; i < 120; i++) {
      const xx = random() * width,
        yy = random() * 139;
      if (night) disc(xx, yy, random() * 1.55, '#fffce6c4');
      else {
        ctx.fillStyle = '#fff9de24';
        ctx.fillRect(xx, yy, random() * 115, random() * 3);
      }
    }
  }
  function lakeScene() {
    const lake = 184;
    ctx.fillStyle = gradient(0, lake, [sky, haze, horizon]);
    ctx.fillRect(0, 0, width, lake);
    ctx.fillStyle = gradient(lake, height, [horizon, haze, sky]);
    ctx.fillRect(0, lake, width, height - lake);

    const xSun = 318,
      ySun = lowSun ? 111 : 78;
    const glow = ctx.createRadialGradient(xSun, ySun, 23, xSun, ySun, 106);
    glow.addColorStop(0, '#ffce6b94');
    glow.addColorStop(1, '#ffdf9c00');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, lake);
    ctx.fillStyle = '#fff1ae';
    ctx.beginPath();
    ctx.arc(xSun, ySun, 25, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 135; i++) {
      const x = random() * width,
        y = random() * 145;
      if (light === 'day') {
        ctx.fillStyle = '#fffbe21c';
        ctx.fillRect(x, 50 + Math.sin(x / 75) * 16 + y * 0.42, random() * 90, 1 + random() * 2);
      } else {
        const r = i % 16 === 0 ? 5 : random() * 1.8;
        ctx.fillStyle = i % 16 === 0 ? '#ffe590' : '#ffffefaa';
        ctx.fillRect(x - r, y, r * 2, 1.3);
        ctx.fillRect(x, y - r, 1.3, r * 2);
      }
    }
    // Translucent ripples break up the reflection at the waterline.
    for (let i = 0; i < 550; i++) {
      const x = random() * width,
        y = lake + random() * (height - lake);
      ctx.fillStyle = Math.abs(x - xSun) < random() * 42 ? '#fff2aab0' : '#fffce42a';
      ctx.fillRect(x, y, random() * 24, random() * 2);
    }
    function ridge(points, color, trees = 0) {
      ctx.fillStyle = color;
      const step = width / (points.length - 1);
      let noise = 0;
      for (let x = 0; x < width; x++) {
        const k = Math.floor(x / step);
        noise = noise * 0.93 + random() * 4 - 2;
        const y = points[k] + (points[k + 1] - points[k]) * (x / step - k) + noise;
        const base = trees ? height : lake;
        ctx.fillRect(x, Math.floor(y), 1, Math.max(0, base - Math.floor(y)));
        if (trees && y < height && x % 3 === 0) {
          const h = trees * random() ** 3 + 4;
          ctx.beginPath();
          ctx.moveTo(x, y - h);
          ctx.lineTo(x - h * 0.12, y + 6);
          ctx.lineTo(x + h * 0.12, y + 6);
          ctx.fill();
        }
      }
    }
    ridge([138, 119, 128, 91, 122, 148, 135, 158, 142, 150, 130, 115, 123], hills);
    ridge([112, 144, 153, 171, 167, 183, 196, 179, 166, 145, 125], forest + 'a8');
    ridge([125, 157, 178, 189, 204, 256, 275, 235, 217, 175, 158], forest, 52);
    ridge([176, 211, 223, 254, 279, 250, 205], '#081622', 88);
  }
  function coast() {
    skyLight(145, lowSun ? 118 : 73, 32);
    path('M0 167Q63 141 119 166L234 184H0Z', hills);
    ctx.fillStyle = gradient(166, 256, [night ? '#3d75ac' : '#42a8ad', forest]);
    ctx.fillRect(0, 166, width, 90);
    for (let i = 0; i < 610; i++) {
      const x = random() * width;
      ctx.fillStyle = Math.abs(x - 145) < random() * 40 ? '#ffe5a8be' : '#fffaff3b';
      ctx.fillRect(x, 167 + random() * 89, random() * 24, random() * 2);
    }
    for (const [x, y, k] of [
      [64, 101, 1],
      [91, 91, 0.7],
      [102, 114, 0.56],
      [222, 66, 0.6],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(k, k);
      path('M-12 -5Q-1 -4 0 2Q2 -6 12 -9', null, forest, 2.5);
      ctx.restore();
    }
    ctx.save();
    ctx.translate(345, 0);
    if (night) path('M-9 71L-352 22V112L-9 83', '#fff29a52');
    path('M-13 94L-23 165H24L13 94Z', '#fff1d4');
    path('M-15 110H16L19 131H-18Z', '#d54f36');
    path('M2 94H13L24 166H7Z', '#2e243e55');
    path('M-19 92H19V98H-19ZM-11 71H11V92H-11ZM-18 71L0 56L18 71Z', forest);
    ctx.fillStyle = '#ffe38c';
    ctx.fillRect(-8, 74, 16, 13);
    ctx.fillStyle = forest;
    ctx.fillRect(-1, 74, 2, 14);
    ctx.fillRect(-5, 142, 8, 18);
    path('M25 161V137H65V161', '#f5dcc0');
    path('M20 138L36 122H55L70 138Z', '#ac402c');
    ctx.restore();
    path('M199 240L241 213L262 189L301 182L311 159L360 150L403 156L444 129L480 119V256H177Z', forest);
    path('M241 213L262 189L301 182L311 159L360 150L325 171L311 195L269 201ZM403 156L444 129L480 119L457 148Z', hills);
    path('M0 216Q44 246 88 223T185 227T304 203Q342 183 403 220L480 195V256H0Z', '#93deda');
    path('M0 221Q44 252 88 230T185 234T304 211Q342 190 403 228L480 202V256H0Z', forest);
  }

  function river() {
    ctx.fillStyle = gradient(0, 256, night ? ['#172a47', '#88a4b7', '#c8cebc'] : [haze, '#f7ecd5', '#e9dbbd']);
    ctx.fillRect(0, 0, width, height);
    disc(295, 65, 26, night ? '#fff3db' : '#d65a3d');
    for (let j = 0; j < 4; j++) {
      let jitter = 0;
      ctx.fillStyle = gradient(80 + j * 32, 182 + j * 20, [forest, night ? '#abc7cc' : '#f8efd7']);
      ctx.globalAlpha = 0.38 + j * 0.2;
      for (let x = 0; x < width; x++) {
        jitter = jitter * 0.89 + random() * 6 - 3;
        const peak = Math.sin(x * 0.024 + j * 5) * 29 + Math.sin(x * 0.071 + j) * 11;
        const y =
          116 + j * 33 + peak + jitter - 65 * Math.cos(x * 0.014 - j * 0.42) + 66 * Math.exp(-(((x - 290) / 82) ** 2));
        ctx.fillRect(x, y, 1.1, Math.max(0, 177 + j * 20 - y));
      }
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 230; i++) {
      ctx.fillStyle = i % 2 ? '#fffaee54' : '#24273d1c';
      ctx.fillRect(random() * 480, 174 + random() * 82, random() * 56, 1);
    }
    path('M241 224Q276 228 309 220L295 230H252Z', forest);
    path('M274 225V148', null, forest, 2);
    path('M270 152Q248 181 246 215L270 210ZM279 170L301 212L279 209Z', night ? '#ffe6a8' : '#ac3824');
    path('M0 171L16 192L52 207L74 231L135 256H0ZM384 256L425 232L449 212L480 192V256Z', forest);
    for (const [x, y, h] of [
      [17, 198, 95],
      [49, 219, 69],
      [83, 241, 41],
      [455, 231, 62],
      [476, 219, 79],
    ]) {
      for (let i = 0; i < 110; i++) {
        const t = random();
        disc(x + (random() - 0.5) * h * t * 0.58, y - h + t * h, h * 0.057, forest);
      }
    }
    for (let i = 0; i < 8; i++) {
      const x = 142 + i * 12,
        y = 58 + Math.sin(i * 0.63) * 14;
      path('M' + x + ' ' + y + 'q5 1 6 5q1 -5 7 -7', null, forest, 1.7);
    }
  }

  function orbit() {
    ctx.fillStyle = gradient(0, 256, [night ? '#110f34' : sky, night ? '#463b89' : haze, horizon]);
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 380; i++) disc(random() * 480, random() * 216, random() ** 3 * 2, '#fffbd9b3');
    ctx.save();
    ctx.translate(246, 112);
    ctx.rotate(-0.32);
    function rings(front) {
      for (const [r, c, w] of [
        [130, '#ffe4bb', 5],
        [141, '#e6865e', 11],
        [152, '#ffd997', 3],
        [166, '#fff0cb', 6],
        [175, '#ffdfb7', 1],
      ]) {
        ctx.strokeStyle = c;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.205, 0, front ? 0 : Math.PI, front ? Math.PI : 2 * Math.PI);
        ctx.stroke();
      }
    }
    rings(false);
    disc(0, 0, 78, gradient(-78, 78, ['#fff7bf', '#ff906a', '#a64161', forest]));
    ctx.save();
    ctx.clip();
    for (let i = 0; i < 50; i++) {
      ctx.fillStyle = i % 3 ? '#ffefd332' : '#6e1b4628';
      ctx.fillRect(-80, random() * 156 - 78, 160, random() * 4);
    }
    path('M-30 -94C47 -62 56 46 -20 93H93V-94Z', '#21173665');
    ctx.restore();
    rings(true);
    ctx.restore();
    disc(69, 55, 15, '#fff8cc');
    disc(62, 51, 13, hills);
    path('M0 163L65 205L98 193L166 222L264 229L316 212L358 215L443 154L480 170V256H0Z', hills);
    path('M0 202L79 222L106 216L209 247L337 232L376 207L413 202L480 176V256H0Z', forest);
    path('M0 226L142 251L212 256H0ZM314 256L480 211V256Z', '#100f28');
  }
  function viaduct() {
    skyLight(356, lowSun ? 97 : 70, 36);
    for (let row = 0; row < 3; row++) {
      for (let x = 0; x < 480; ) {
        const w = 13 + Math.floor(random() * 38);
        const y = 84 + row * 43 + random() * 88 + 32 * Math.sin(x / 75);
        ctx.fillStyle = [hills + 'a8', forest, '#151734'][row];
        ctx.fillRect(x, y, w, 256 - y);
        ctx.fillRect(x + 6, y - random() * 26, 2, 32);
        for (let i = x + 5; i < x + w - 3; i += 7)
          for (let j = y + 6; j < 250; j += 9) {
            if (random() < 0.5) continue;
            ctx.fillStyle = random() > 0.55 ? '#ffda89' : '#ffc47a69';
            ctx.fillRect(i, j, 3, 4);
          }
        x += w;
      }
    }
    path('M0 173H480V190H0Z', '#121632');
    for (let x = 0; x < 520; x += 111) {
      path('M' + (x - 45) + ' 186q36 4 38 38v34h14v-34q2 -34 38 -38Z', '#121632');
    }
    path('M0 173H480M0 113Q111 128 224 113T480 113', null, '#211d36', 2);
    for (let x = 17; x < 480; x += 207) {
      ctx.fillStyle = '#211d36';
      ctx.fillRect(x, 98, 4, 76);
      ctx.fillRect(x - 7, 106, 18, 3);
    }
    for (let x = 54; x < 330; x += 94) {
      ctx.fillStyle = '#cf492e';
      ctx.fillRect(x, 139, 91, 32);
      ctx.fillStyle = '#ffdda0';
      ctx.fillRect(x, 136, 91, 4);
      ctx.fillRect(x, 160, 91, 3);
      for (let i = 0; i < 8; i++) {
        ctx.fillStyle = i % 3 ? '#ffebad' : '#3f3a4e';
        ctx.fillRect(x + 5 + 10.7 * i, 144, 8, 12);
      }
    }
    disc(333, 164, 3, '#fff7bd');
    path('M0 239Q92 223 159 256H0ZM300 256Q406 223 480 234V256Z', '#14132a');
  }

  function lilies() {
    ctx.fillStyle = gradient(0, 256, [forest, haze, night ? '#35436f' : '#8ccaba', forest]);
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 3800; i++) {
      const x = random() * width,
        y = random() * height;
      ctx.fillStyle = [hills + '66', forest + '33', horizon + '52', '#ffe4bf50', '#b6c5ea57'][i % 5];
      ctx.fillRect(x, y, random() * 22, random() * 5);
    }
    function oval(x, y, w, h, r, color) {
      ctx.beginPath();
      ctx.ellipse(x, y, w, h, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    for (let i = 0; i < 88; i++) {
      const x = random() * width,
        y = random() * 256;
      if (Math.abs(225 - x + 100 * Math.cos(y / 58)) < 65) continue;
      const w = 12 + random() * 42;
      oval(x, y + 5, w, w * 0.34, 0, '#19364765');
      oval(x, y, w, w * 0.34, 0, ['#275854', '#599586', '#7aa672', '#9fb668'][i % 4]);
      oval(x - 4, y - 3, w * 0.75, w * 0.19, -0.07, '#ebec9c46');
    }
    for (const [x, y, s] of [
      [74, 91, 0.62],
      [367, 115, 0.67],
      [168, 191, 1.08],
      [301, 50, 0.38],
      [421, 224, 0.95],
      [51, 242, 0.52],
    ]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(s, s);
      oval(0, 4, 42, 9, 0, '#251d434f');
      for (let i = -4; i <= 4; i++) {
        oval(i * 5, -9 - Math.cos(i / 3) * 9, 7, 21, i * 0.32, i % 2 ? '#f0849d' : '#ffd1c8');
      }
      for (let i = -2; i <= 2; i++) oval(i * 7, -6, 7, 16, i * 0.6, '#fff5dc');
      oval(0, -8, 9, 5, 0, '#ffbc54');
      ctx.restore();
    }
    ctx.fillStyle = night ? '#1b205445' : lowSun ? '#ff9e6a24' : '#ffffff05';
    ctx.fillRect(0, 0, width, height);
  }
  const draw = { lake: lakeScene, coast, river, orbit, viaduct, lilies };
  draw[scene]();

  // A screen of type and fine grain gives the miniature its printed texture.
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = scene === 'lake' ? '#fff9d548' : '#fff9d51f';
  const type = '·.:+×*ox';
  for (let y = 9; y < height; y += 10) {
    for (let x = 0; x < width; x += 8) {
      const n = Math.sin(x / 38 + y / 19) + Math.cos(y / 14 - x / 51) + random();
      ctx.fillText(type[Math.floor(((n + 2) * type.length) / 5)], x, y);
    }
  }
  const print = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < print.data.length; i += 4) {
    const grain = (random() - 0.5) * 30;
    for (let c = 0; c < 3; c++) print.data[i + c] += grain;
  }
  ctx.putImageData(print, 0, 0);
  canvas.dataset.scene = scene;
  canvas.dataset.light = light;
}
