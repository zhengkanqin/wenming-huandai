// Assemble the runtime from a clean checkout. Keeping the deployment tree
// separate prevents a source archive from picking up a local data directory.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = fileURLToPath(new URL('../', import.meta.url));
const output = join(base, 'build', 'Server');
const files = new Set(['server.mjs', 'LICENSE', 'cct/afn_gateway.lua', 'cct/startup.lua']);
const generated = ['package.json', 'package-lock.json'];
function directory(path) {
  if (!existsSync(path)) mkdirSync(path);
  if (!lstatSync(path).isDirectory()) throw Error('Expected a local directory: ' + path);
}
directory(join(base, 'build'));
directory(output);
for (const name of ['lib', 'public', 'cct']) {
  if (!lstatSync(join(base, name)).isDirectory()) throw Error('Invalid source directory: ' + name);
  if (name !== 'cct') {
    for (const file of readdirSync(join(base, name))) {
      if (/^[\w-]+\.(?:m?js|css|svg|html)$/.test(file)) files.add(name + '/' + file);
    }
  }
}
const manifest = JSON.parse(readFileSync(join(base, 'package-lock.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(base, 'package.json'), 'utf8'));
delete pkg.devDependencies;
delete manifest.packages[''].devDependencies;
pkg.scripts = {start: pkg.scripts.start};
for (const [name, meta] of Object.entries(manifest.packages)) {
  if (!name) continue;
  if (meta.dev) { delete manifest.packages[name]; continue; }
  if (!/^node_modules\/[\w-]+$/.test(name)) throw Error('Unexpected dependency: ' + name);
  const folder = join(base, name);
  if (!lstatSync(folder).isDirectory()) throw Error('Expected a local dependency: ' + name);
  if (JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).version !== meta.version) {
    throw Error('Run npm ci before building: ' + name);
  }
  for (const path of readdirSync(folder, {recursive: true})) {
    const stat = lstatSync(join(folder, path));
    if (stat.isDirectory()) continue;
    const key = path.replaceAll('\\', '/');
    if (!stat.isFile() || !/^(?:package\.json|(?:lib\/)?[\w.-]+\.js|(?:LICENSE|COPYING)(?:\.\w+)?)$/i.test(key)) continue;
    files.add(name + '/' + key);
  }
}
const allowed = new Set([...files, ...generated]);
const directories = new Set();
for (const key of allowed) {
  for (let path = dirname(key); path !== '.'; path = dirname(path)) directories.add(path.replaceAll('\\', '/'));
}
// Never overlay existing instance data, unrelated files or filesystem links.
function inspect(folder = '') {
  for (const entry of readdirSync(join(output, folder), {withFileTypes: true})) {
    const key = folder ? folder + '/' + entry.name : entry.name;
    if (entry.isDirectory() && directories.has(key)) inspect(key);
    else if (!entry.isFile() || !allowed.has(key) || lstatSync(join(output, key)).nlink !== 1) {
      throw Error('请先将已有的 build/Server 移到别处，发现额外文件或链接 ' + key);
    }
  }
}
inspect();
for (const key of files) {
  const src = join(base, key), dest = join(output, key);
  if (!lstatSync(src).isFile()) throw Error('Invalid source: ' + key);
  mkdirSync(dirname(dest), {recursive: true});
  copyFileSync(src, dest);
}
for (const [name, data] of [['package.json', pkg], ['package-lock.json', manifest]]) {
  writeFileSync(join(output, name), JSON.stringify(data, null, 2) + '\n');
}
console.log('文明环带 ' + pkg.version + ' 已生成到 build/Server');
