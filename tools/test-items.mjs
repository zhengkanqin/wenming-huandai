import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PNG } from 'pngjs';

// Small geometric test markers exercise the catalogue without client assets.
export async function testItems(root) {
  const dir = join(root, 'test-icons');
  await mkdir(dir, {recursive: true});
  const examples = [
    ['minecraft:iron_ingot', '铁锭'], ['minecraft:cut_red_sandstone', '切制红砂岩'],
    ['minecraft:apple', '苹果'], ['minecraft:rail', '铁轨'], ['create:iron_sheet', '铁板'],
    ['minecraft:copper_ingot', '铜锭'], ['minecraft:clock', '时钟'], ['minecraft:gold_ingot', '金锭'],
    ['minecraft:stone', '石头'], ['minecraft:diamond', '钻石'], ['minecraft:redstone', '红石粉']
  ];
  const size = 48, cols = 16, page = new PNG({width: cols * size, height: cols * size});
  page.data.fill(0);
  const items = examples.map(([id, name], i) => {
    for (let y = 6; y < 42; y++) for (let x = 6; x < 42; x++) {
      const offset = ((y * page.width) + i * size + x) * 4;
      const border = Math.min(x, y, 47 - x, 47 - y) < 10;
      page.data.set(border ? [51, 72, 81, 255] : [211 - (i * 37 % 150), 206, 205 - i * 8, 255], offset);
    }
    return [id, name, i, 'test', ''];
  });
  for (let i = 0; i < 1024; i++) items.push(['test:item_' + i, '样品 ' + i, -1, 'missing', '']);
  const png = PNG.sync.write(page);
  const hash = createHash('sha256').update(png).digest('hex').slice(0, 20);
  await writeFile(join(dir, hash + '.png'), png);
  await writeFile(join(dir, 'catalog.json'), JSON.stringify({hash, size, cols, pages: [hash], items}));
  return dir;
}
