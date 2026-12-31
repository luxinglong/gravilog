// Decorative SVGs are rendered on demand. No generated artwork is stored in the journal.
const libraryArtwork = (() => {
  const icons = {
    covers: 'M3 4h7v16H3z M14 4h7v16h-7z',
    previous: 'M21 12H3m7-7-7 7 7 7',
    next: 'M3 12h18m-7-7 7 7-7 7',
    plus: 'M5 12h14M12 5v14',
    filters: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6h4V4zM13 14v6h4v-6z',
    bookmark: 'M6 3h12v18l-6-4-6 4z',
    info: 'M12 11v5m0-9v.1M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    pen: 'M14 5l5 5M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15z',
    check: 'M7 12l3.5 3.5L17 9M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
    close: 'M6 6l12 12M18 6L6 18',
    book: 'M3 4q5-1 9 2 4-3 9-2v15q-5-1-9 2-4-3-9-2z M12 6v15',
  };
  const icon = (k) =>
    '<svg class="lib-icon" viewBox="0 0 24 24" aria-hidden="true" fill="' +
    (k === 'bookmark' ? 'currentColor' : 'none') +
    '" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="' +
    icons[k] +
    '"/></svg>';
  // A small seeded landscape gives the reading area a quiet edge at any width.
  function landscape(canvas) {
    const c = canvas.getContext('2d');
    if (!c) return;
    let seed = 902;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    c.scale(2, 2);
    c.fillStyle = '#fff9ed';
    c.beginPath();
    c.arc(498, 91, 37, 0, Math.PI * 2);
    c.fill();
    function pine(x, y, h) {
      c.beginPath();
      c.moveTo(x, y - h);
      c.lineTo(x + h * 0.012, y);
      c.lineTo(x - h * 0.012, y);
      c.fill();
      for (let i = 1; i < 26; i++) {
        const t = i / 27,
          w = h * (0.015 + t * 0.15) * (0.7 + rand() * 0.4),
          top = y - h * (1 - t);
        c.beginPath();
        c.moveTo(x, top - h * 0.08);
        c.lineTo(x - w, top + rand() * 0.07 * h);
        c.lineTo(x, top);
        c.lineTo(x + w, top + h * 0.05 * rand());
        c.fill();
      }
    }
    function ridge(points, col, rough, trees) {
      const ys = [];
      function sub(a, b, left, right, r) {
        if (b - a <= 1) {
          ys[a] = left;
          ys[b] = right;
          return;
        }
        const mid = (a + b) >> 1,
          v = (left + right) / 2 + (rand() - 0.5) * r;
        sub(a, mid, left, v, r * 0.68);
        sub(mid, b, v, right, r * 0.68);
      }
      for (let i = 1; i < points.length; i++)
        sub(points[i - 1][0], points[i][0], points[i - 1][1], points[i][1], rough);
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(0, 280);
      ys.forEach((v, x) => c.lineTo(x, v));
      c.lineTo(720, 280);
      c.fill();
      if (trees) for (let x = 0; x <= 720; x++) if (rand() < 0.52) pine(x, ys[x] + 2, 2 + trees * rand() ** 3);
      return ys;
    }
    ridge(
      [
        [0, 178],
        [181, 141],
        [250, 165],
        [332, 121],
        [370, 133],
        [411, 104],
        [460, 135],
        [537, 117],
        [589, 96],
        [637, 118],
        [720, 75],
      ],
      '#dfdaed',
      24,
    );
    ridge(
      [
        [0, 178],
        [145, 134],
        [209, 152],
        [309, 168],
        [378, 151],
        [454, 172],
        [532, 139],
        [575, 144],
        [669, 98],
        [720, 116],
      ],
      '#d2cce4',
      18,
    );
    ridge(
      [
        [0, 173],
        [180, 137],
        [244, 167],
        [334, 144],
        [407, 177],
        [477, 193],
        [580, 160],
        [720, 152],
      ],
      '#c3bbd8',
      16,
      4,
    );
    ridge(
      [
        [0, 183],
        [150, 222],
        [320, 184],
        [392, 203],
        [507, 184],
        [574, 157],
        [604, 164],
        [681, 128],
        [720, 115],
      ],
      '#afa5c9',
      13,
      8,
    );
    const haze = c.createLinearGradient(0, 152, 0, 235);
    haze.addColorStop(0, '#faf8ff00');
    haze.addColorStop(1, '#f3f0f9');
    c.fillStyle = haze;
    c.fillRect(0, 152, 720, 128);
    ridge(
      [
        [0, 210],
        [250, 182],
        [330, 201],
        [386, 195],
        [480, 221],
        [599, 195],
        [720, 157],
      ],
      '#b5accb',
      10,
      7,
    );
    ridge(
      [
        [0, 246],
        [159, 234],
        [263, 223],
        [376, 247],
        [507, 219],
        [593, 190],
        [660, 183],
        [720, 146],
      ],
      '#9689b1',
      9,
      11,
    );
    ridge(
      [
        [0, 261],
        [180, 231],
        [301, 222],
        [406, 236],
        [513, 265],
        [720, 222],
      ],
      '#8477a0',
      12,
      10,
    );
    const front = ridge(
      [
        [0, 284],
        [300, 310],
        [444, 275],
        [503, 261],
        [600, 231],
        [655, 222],
        [720, 191],
      ],
      '#695c88',
      8,
      20,
    );
    for (let x = 465; x < 720; x += 4 + Math.floor(rand() * 12))
      pine(x, front[x] + 7, (0.26 + (x - 465) / 250) * (10 + rand() ** 2 * 73));
    c.strokeStyle = '#786b91';
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    for (const [x, y, s] of [
      [358, 82, 1],
      [391, 68, 0.77],
      [378, 93, 0.6],
      [418, 83, 0.55],
      [344, 101, 0.44],
    ]) {
      c.save();
      c.translate(x, y);
      c.scale(s, s);
      c.beginPath();
      c.moveTo(-9, -4);
      c.quadraticCurveTo(-3, -4, 0, 1);
      c.quadraticCurveTo(4, -5, 10, -5);
      c.stroke();
      c.restore();
    }
    const pixels = c.getImageData(0, 0, 1440, 560);
    for (let i = 0; i < pixels.data.length; i += 4) {
      const v = (rand() - 0.5) * 13;
      for (let j = 0; j < 3; j++) pixels.data[i + j] += v;
    }
    c.putImageData(pixels, 0, 0);
  }
  const esc = (s) =>
    String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const repeat = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  function titleKey(title) {
    return title.normalize('NFKC').replace(/[《》\s]/g, '').toLowerCase();
  }
  function bookSeed(title) {
    return Array.from(titleKey(title)).reduce(
      (sum, ch) => (Math.imul(sum, 16777619) ^ ch.codePointAt(0)) >>> 0,
      2166136261,
    );
  }
  const palette = [
    ['#b1c2b7', '#1c3935'],
    ['#683347', '#fbdbc1'],
    ['#d5dfeb', '#263f5d'],
    ['#f4ede0', '#824a2b'],
    ['#423e64', '#f4e6d9'],
  ];
  // Alternate stocks use the same ink families as the generated covers.
  const paperbacks = [
    ['#f5f3e7', '#15423b'],
    ['#f6efe2', '#8d3025'],
    ['#f3f4f0', '#253b55'],
    ['#e9bf76', '#3a2422'],
    ['#e2dcd6', '#362f40'],
  ];
  const hardbacks = [
    ['#224b42', '#f4e6c8'],
    ['#aa402d', '#fff1d7'],
    ['#24364b', '#f6e7c6'],
    ['#854b34', '#fcf0d2'],
    ['#262629', '#f4ead3'],
  ];
  const editions = new Map([
    ['观看之道', 3],
    ['局外人', 4],
    ['写作这回事', 0],
    ['看不见的城市', 1],
  ]);
  // The optional crop is a text-free detail of the corresponding illustration.
  const illustrated = new Map([
    ['悉达多', ['#124946', '#f6dc9c', '28 97 144 152']],
    ['摄影师手册', ['#e9e6da', '#1e2124', '14 82 172 172']],
    ['先写再说', ['#ed5b30', '#fff6df']],
    ['研究是一门艺术', ['#233c65', '#faf2df', '26 136 148 164']],
    ['一个乐手的自我修养', ['#f1cf61', '#202021', '35 110 130 150']],
    ['演员的自我修养', ['#f0e4ce', '#8d3025', '24 112 152 156']],
    ['置身事内', ['#e9e5d9', '#203539', '18 128 165 172']],
    ['themakingoftheatomicbomb', ['#232224', '#e8dbba', '26 110 148 148']],
  ]);
  function colors(key, seed, spine) {
    if (illustrated.has(key)) return illustrated.get(key);
    if (editions.has(key)) return palette[editions.get(key)];
    const stock = spine ? [palette, paperbacks, hardbacks][(seed >>> 12) % 3] : palette;
    return stock[seed % palette.length];
  }
  function binding(title, seed) {
    return colors(titleKey(title), seed, true);
  }
  function hasCover(book) {
    return !book.designCover && /^data:image\/(jpeg|png|webp);base64,/i.test(book.cover || '');
  }
  function cover(b, detail = false) {
    const title = titleKey(b.title);
    const seed = bookSeed(title);
    const [base, ink, crop] = colors(title, seed, detail);
    const paper = detail ? '' : '<rect width="200" height="300" fill="' + base + '"/>';
    const txt = (s, y, z = 22, col = '#222', x = 100, style = '') =>
      detail ? '' : `<text x="${x}" y="${y}" fill="${col}" font-size="${z}" style="${style}">${esc(s)}</text>`;
    const dot = (x, y, r, col) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + col + '"/>';
    const serif = 'font-family:var(--lib-serif);font-weight:bold;',
      bold = 'font-weight:800;';
    let art = '';
    switch (title) {
      case '悉达多':
        art =
          paper +
          txt('悉 达 多', 60, 35, ink, 100, serif) +
          txt('S I D D H A R T H A', 83, 9, '#ebd9b2') +
          dot(103, 162, 48, '#e6a348') +
          '<path fill="#648b76" d="M0 122L23 138 40 134 78 166 108 180 153 142 167 153 200 128V300H0Z"/><path fill="#2d675e" d="M0 131L55 166 73 168 101 189 134 178 176 145 200 141V300H0Z"/><path fill="#123e3e" d="M0 147L55 180 85 191 155 181 200 155V300H0Z"/><path fill="#e6c58a" d="M132 187Q13 199 112 212T102 235Q63 243 80 253Q20 239 108 229T85 213Q12 198 132 187"/>' +
          repeat(
            21,
            (i) =>
              '<path d="M0 ' +
              (161 + i * 4) +
              'q55 39 77 42M200 ' +
              (167 + i * 4) +
              'q-35 28 -58 29" stroke="#edd49a" opacity=".38" stroke-width=".7" fill="none"/>',
          ) +
          txt('赫尔曼 · 黑塞', 280, 11, '#f9e2b7', 100, serif);
        break;
      case '摄影师手册':
        art =
          paper +
          txt('摄影师手册', 45, 30, ink, 100, bold) +
          txt('ON BEING A PHOTOGRAPHER', 64, 10, '#202428', 100, bold) +
          '<path fill="#242424" d="M0 82H200V255H0Z"/>' +
          dot(100, 168, 82, '#494946') +
          repeat(
            37,
            (i) =>
              '<circle cx="100" cy="168" r="' +
              (81 - i) +
              '" stroke="' +
              (i % 3 ? '#252624' : '#636463') +
              '" stroke-width=".9" fill="none"/>',
          ) +
          dot(100, 168, 47, '#141416') +
          repeat(
            9,
            (i) =>
              '<path d="M58 158Q73 119 112 124L77 162Z" transform="rotate(' +
              i * 40 +
              ' 100 168)" fill="#4b4b49" stroke="#19191a"/>',
          ) +
          dot(100, 168, 20, '#0d0d0e') +
          dot(91, 161, 5, '#fff6') +
          dot(178, 97, 7, '#df482d') +
          txt('D A V I D   H U R N   /   B I L L   J A Y', 283, 8);
        break;
      case '先写再说':
        art =
          paper +
          txt('Writing Down', 41, 19, '#fff2cd', 100, serif) +
          txt('the Bones', 63, 19, '#fff2cd', 100, serif) +
          txt('先写', 135, 64, ink, 100, bold) +
          txt('再说', 202, 64, ink, 100, bold) +
          '<path d="M35 232q128 -32 128 -15t-89 24q-30 5 24 4l73 -9" fill="none" stroke="#292527" stroke-width="3"/>' +
          txt('娜塔莉 · 戈德堡', 277, 11, '#fff4d8');
        break;
      case '研究是一门艺术':
        art =
          paper +
          txt('研 究 是', 50, 27, ink, 100, serif) +
          txt('一 门 艺 术', 88, 27, ink, 100, serif) +
          txt('THE CRAFT OF RESEARCH', 117, 10, '#f9ce7e') +
          dot(123, 192, 32, '#ecc575') +
          repeat(
            25,
            (i) =>
              '<ellipse cx="' +
              (32 + 4 * i) +
              '" cy="241" rx="85" ry="' +
              (14 + i * 2) +
              '" transform="rotate(-31 100 240)" stroke="#dae6ec" stroke-width=".9" fill="none"/>',
          );
        break;
      case '一个乐手的自我修养':
        art =
          paper +
          repeat(
            9,
            (i) =>
              '<path d="M-10 ' +
              (175 + i * 10) +
              'C70 ' +
              (55 + i * 8) +
              ' 123 ' +
              (333 + i * 6) +
              ' 220 ' +
              (130 + i * 5) +
              '" fill="none" stroke="#211f1b" stroke-width="4"/>',
          ) +
          dot(82, 153, 19, '#1e1f1b') +
          '<path d="M98 158V94" stroke="#211f1b" stroke-width="6"/>' +
          txt('一个乐手的', 43, 26, ink, 100, bold) +
          txt('自我修养', 76, 26, ink, 100, bold) +
          txt('E F F O R T L E S S   M A S T E R Y', 282, 9);
        break;
      case '演员的自我修养':
        art =
          paper +
          dot(100, 193, 76, '#af3425') +
          '<path d="M102 117Q52 128 60 180L38 206L60 207L61 227Q70 240 99 232L98 269H145L139 220Q199 122 102 117Z" fill="#272225"/><path d="M114 134Q150 159 126 188L148 211H129Q125 239 100 235L103 262Q166 217 152 161Z" fill="#eecb9d"/>' +
          txt('演员的自我修养', 51, 23, ink, 100, serif) +
          txt('AN ACTOR PREPARES', 75, 10) +
          txt('斯 坦 尼 斯 拉 夫 斯 基', 289, 9);
        break;
      case '置身事内':
        art =
          paper +
          repeat(
            8,
            (i) =>
              '<rect x="' +
              (18 + i * 21) +
              '" y="' +
              (130 + (i % 4) * 18) +
              '" width="18" height="180" fill="' +
              ['#153535', '#c26b45', '#d8b987', '#94978d'][i % 4] +
              '"/>',
          ) +
          txt('置 身 事 内', 62, 30, ink, 100, serif) +
          txt('中国政府与经济发展', 95, 13);
        break;
      case 'themakingoftheatomicbomb':
        art =
          paper +
          dot(100, 182, 74, '#ce542b') +
          repeat(
            35,
            (i) =>
              '<circle cx="100" cy="185" r="' +
              (12 + i * 2.45) +
              '" fill="none" stroke="#ead689" opacity=".65" stroke-width=".6"/>',
          ) +
          txt('THE MAKING OF', 40, 17, ink, 100, serif) +
          txt('THE ATOMIC', 66, 22, ink, 100, serif) +
          txt('BOMB', 93, 26, ink, 100, serif) +
          txt('R I C H A R D   R H O D E S', 284, 10, '#e8dbba');
        break;
      default: {
        const motif = editions.has(title) ? 0 : Math.floor(seed / palette.length) % 3;
        const chars = Array.from(b.title);
        art =
          paper +
          (motif === 1
            ? repeat(
                12,
                (i) =>
                  '<ellipse cx="100" cy="190" rx="68" ry="23" fill="none" stroke="' +
                  ink +
                  '" transform="rotate(' +
                  i * 15 +
                  ' 100 190)"/>',
              )
            : motif === 2
              ? dot(100, 166, 34, ink) +
                repeat(
                  10,
                  (i) =>
                    '<path d="M24 ' +
                    (206 + i * 5) +
                    ' q38 -18 76 0 t76 0" fill="none" stroke="' +
                    ink +
                    '" stroke-width="1.6"/>',
                )
              : repeat(
                  19,
                  (i) =>
                    '<path d="M20 ' +
                    (159 + i * 5) +
                    ' Q100 ' +
                    (90 + i * 10) +
                    ' 180 ' +
                    (178 + i * 4) +
                    '" stroke="' +
                    ink +
                    '" stroke-width="1.2" fill="none"/>',
                )) +
          txt(chars.slice(0, 6).join(''), 67, 26, ink, 100, serif) +
          txt(chars.slice(6, 12).join('') + (chars.length > 12 ? '…' : ''), 102, 23, ink, 100, serif) +
          txt(
            Array.from(b.author || '')
              .slice(0, 12)
              .join(''),
            279,
            11,
            ink,
          );
      }
    }
    const viewBox = detail ? crop || '25 118 150 150' : '0 0 200 300';
    return '<svg aria-hidden="true" viewBox="' + viewBox + '" text-anchor="middle">' + art + '</svg>';
  }
  const cat = `<svg class="lib-cat" aria-hidden="true" viewBox="0 0 72 40" fill="#df492f">
    <ellipse cx="39" cy="36.5" rx="29" ry="2" fill="#5b2c15" opacity=".18"/>
    <path class="lib-tail" d="M29 31C18 32 16 37 9 33S3 21 9 21q4 0 4 4" fill="none" stroke="#df492f" stroke-linecap="round" stroke-width="5"/>
    <path d="M16 31C14 16 32 10 45 19L57 34Q52 37 28 36Q17 36 16 31"/>
    <path fill="#b93823" d="M24 18q0 5 5 7l-1-9m3 0q0 5 4 6l1-6M19 33q10 4 15-4-2 8-15 4"/>
    <g class="lib-cat-head">
      <path d="M39 18 38 5Q38 3 40 4L50 11Q55 10 59 12L68 5Q70 4 69 8L67 22C69 36 41 38 38 27Q36 23 39 18"/>
      <path fill="#8d3027" d="M41 9l6 5-5 2m24-6-5 5 4 2"/>
      <path fill="#b93823" d="M50 11l2 6 2-6m1 0 1 5 2-5"/>
      <path d="M50 29q4 5 8 0l-4-4z" fill="#ffb77d"/>
      <g stroke="#33201e" stroke-width="1.45" fill="none" stroke-linecap="round">
        <path class="lib-closed-eyes" d="M44 23q3 3 6 0m8 0q3 3 6 0"/>
        <g class="lib-open-eyes" fill="#33201e"><ellipse cx="47" cy="22" rx="1.7" ry="2.4"/><ellipse cx="61" cy="22" rx="1.7" ry="2.4"/></g>
        <path d="M53 26h2l-1 1m-2 1q2 1 2-1 0 2 2 1"/>
      </g>
      <path stroke="#fff2db" stroke-width=".75" d="m43 26-10-2m10 4-10 1m31-3 7-1m-7 3 7 2"/>
    </g>
    <path d="M34 34q4-5 12 0c3 5-5 6-7 4zm18 0q6-4 10-1c4 5-6 7-8 4z" fill="#ef6442"/>
  </svg>`;
  return { icon, landscape, cover, hasCover, binding, bookSeed, cat };
})();
