// Keep the three optional engines local and independently loadable by a sandboxed iframe.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const dir = 'src/canvas/mermaid/engines';
await mkdir(dir, { recursive: true });
const entries = {
  markmap: "export { Transformer } from 'markmap-lib/no-plugins'",
  d2: "export { D2 } from '@d2lang/d2'",
  vegaLite: `export { compile } from 'vega-lite';
    export { View, parse } from 'vega';
    export { expressionInterpreter } from 'vega-interpreter'`,
};
// Chromium cannot CORS-load module workers from blob:null URLs in a
// sandbox. D2's bundled worker is self-contained, so build it as a classic
// worker, dropping its unused export. Fail if the upstream wrapper changes.
const classicWorker = {
  name: 'd2-sandbox-worker',
  setup(build) {
    build.onLoad({ filter: /@d2lang[\\/]d2[\\/]dist[\\/]browser[\\/]index\.js$/ }, async ({ path }) => {
      const code = await readFile(path, 'utf8');
      const worker = /new Worker\((\w+),\{type:"module"\}\),releaseURL/;
      const unused = /export\{\w+ as setupMessageHandler\};/;
      if (!worker.test(code) || !unused.test(code)) throw Error('Check D2 worker compatibility');
      return { contents: code.replace(worker, 'new Worker($1),releaseURL').replace(unused, '') };
    });
  },
};
const packages = new Set();
for (const [name, contents] of Object.entries(entries)) {
  const { metafile } = await build({
    stdin: { contents, resolveDir: process.cwd() },
    bundle: true,
    plugins: name === 'd2' ? [classicWorker] : [],
    minify: true,
    format: 'iife',
    platform: 'browser',
    globalName: 'DiagramEngine_' + name,
    outfile: dir + '/' + name + '.min.js',
    metafile: true,
  });
  for (const name of Object.keys(metafile.inputs)) {
    const folder = name.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0];
    if (folder) packages.add(folder);
  }
}
const notices = [];
for (const folder of [...packages].sort()) {
  const pkg = JSON.parse(await readFile(path.join(folder, 'package.json'), 'utf8'));
  const files = (await readdir(folder)).filter((f) =>
    /^(license|licence|copying|third_party_notices)(\..*)?$/i.test(f),
  );
  const terms = await Promise.all(files.map((f) => readFile(path.join(folder, f), 'utf8')));
  notices.push(
    [
      pkg.name + ' ' + pkg.version + ' · ' + pkg.license,
      'https://registry.npmjs.org/' + pkg.name + '/-/' + pkg.name.split('/').at(-1) + '-' + pkg.version + '.tgz',
      ...terms,
    ]
      .join('\n')
      .trim(),
  );
}
await writeFile(dir + '/NOTICE.txt', notices.join('\n\n').replace(/[ \t]+$/gm, '') + '\n');
