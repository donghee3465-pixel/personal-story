import {rollup} from 'rollup';
import {nodeResolve} from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';

async function bundle(entry, plugins = []) {
  const build = await rollup({input: entry, plugins: [...plugins, nodeResolve({browser: true}), commonjs()], onwarn(warning, warn) { if (warning.code !== 'CIRCULAR_DEPENDENCY') warn(warning); }});
  try {
    const {output} = await build.generate({format: 'es', inlineDynamicImports: true});
    return output[0].code;
  } finally {
    await build.close();
  }
}

await mkdir('dist/.openai', {recursive: true});
await mkdir('dist/server', {recursive: true});
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
const assets = {};
for (const [path, file, type] of [
  ['/', 'index.html', 'text/html'],
  ['/style.css', 'style.css', 'text/css'],
  ['/app.js', 'app.js', 'text/javascript'],
  ['/passkeys.css', 'passkeys.css', 'text/css'],
]) {
  assets[path] = {body: await readFile('public/' + file, 'utf8'), type};
}
assets['/passkeys.js'] = {body: await bundle('public/passkeys.js'), type: 'text/javascript'};
const entry = await bundle('worker.mjs', [{
  name: 'inline-public-assets',
  transform(source, id) {
    if (id.endsWith('worker.mjs')) return {code: source.replace('PUBLIC_ASSETS', JSON.stringify(assets).replaceAll('$', '$$$$')), map: null};
  },
}]);
await writeFile('dist/server/index.js', entry);
