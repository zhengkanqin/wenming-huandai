import yauzl from 'yauzl';
import { PNG } from 'pngjs';
import { crc32,deflateRawSync,inflateRawSync } from 'node:zlib';
import {createHash} from 'node:crypto';
import {cacheKey,fileKey} from '../public/folder.js';
import {regionPng} from './xaero-region.mjs';

const MiB = 1024 * 1024;
export const MAX_UPLOAD = 128 * MiB;
const reject = message => { throw new Error(message); };

// Read names in the central directory. Files from an archive are never written to disk.
async function unzip(buffer, budget, visit, inner = false) {
  const zip = await new Promise((resolve, fail) => {
    yauzl.fromBuffer(buffer, { lazyEntries:true, validateEntrySizes:true, strictFileNames:false },
      (e, z) => e ? fail(new Error('压缩包目录损坏')) : resolve(z));
  });
  if (zip.entryCount > 12000 || (inner && zip.entryCount > 4)) {
    zip.close();
    reject('压缩包内的文件过多');
  }
  try {
    await new Promise((resolve, fail) => {
      let ended = false;
      function stop(e) { if (!ended) { ended = true; fail(e); } }
      zip.once('error', () => stop(new Error('压缩包路径或目录无效')));
      zip.once('end', () => { ended = true; resolve(); });
      zip.on('entry', async entry => {
        try {
          const name = entry.fileName;
          if (name.length > 512 || --budget.entries < 0) reject('目录超出限制');
          if ((entry.generalPurposeBitFlag & 1) !== 0) reject('请使用未加密的地图压缩包');
          await visit(name, async () => {
            const max = (inner ? name==='region.xaero'?8:5 : 10) * MiB;
            if (entry.uncompressedSize > max || entry.uncompressedSize > budget.bytes) reject('地图解压数据超出限制，请分区上传');
            budget.bytes -= entry.uncompressedSize;
            const stream = await new Promise((ok, bad) => zip.openReadStream(entry, (e, s) => e ? bad(e) : ok(s)));
            const chunks = [];
            let len = 0;
            for await (const buf of stream) {
              len += buf.length;
              if (len > max || len > entry.uncompressedSize) reject('地图数据长度不符');
              chunks.push(buf);
            }
            const data = Buffer.concat(chunks);
            if (len !== entry.uncompressedSize || crc32(data) !== entry.crc32) reject('地图校验失败');
            return data;
          });
          if (!ended) zip.readEntry();
        } catch (e) { stop(e); }
      });
      zip.readEntry();
    });
  } finally { zip.close(); }
}

// Xaero World Map 1.47 cache.xaero, format 1.25. No world blocks or NBT are executed.
export function decodeCache(data, leaf, metadata) {
  let at = 0;
  function take(n) {
    const p = at;
    at += n;
    if (at > data.length || n < 0) reject('瓦片数据不完整');
    return p;
  }
  const u8 = () => data[take(1)];
  const int = () => data.readInt32BE(take(4));
  const count = () => { const n = int(); if (n < 0 || n > 4096) reject('地形色表异常'); return n; };
  if (int() !== 0x10019) reject('暂不支持该版本的 Xaero 缓存，请导出 PNG 或使用 1.47 的缓存');
  if (leaf) take(20);
  const meta = new Set();
  for (let id = u8(); id !== 255; id = u8()) {
    if ((id & 0x88) || meta.has(id)) reject('瓦片索引无效');
    meta.add(id);
    take(4);
  }
  for (let n = count(); n; --n) if (u8() !== 255) take(data.readUInt16BE(take(2)));
  const rgba = Buffer.alloc(512 * 512 * 4);
  let drawn = 0;
  for (let id = u8(); id !== 255; id = u8()) {
    if (!meta.delete(id)) reject('瓦片索引与图像不符');
    const bx = (id >> 4) * 64, bz = (id & 15) * 64;
    if (u8() !== 0 || int() !== 0x8058 || int() !== 16384) reject('地图采用了尚未支持的显卡纹理格式，请导出 PNG');
    // The stored buffer is light, red, green, blue. Using light as alpha hides almost the whole surface.
    let src = take(16384);
    for (let z = 0; z < 64; ++z) {
      let dst = ((bz + z) * 512 + bx) * 4;
      for (let x = 0; x < 64; ++x, src += 4, dst += 4) {
        if (!(data[src+1] || data[src+2] || data[src+3])) continue;
        rgba[dst] = data[src+1]; rgba[dst+1] = data[src+2]; rgba[dst+2] = data[src+3]; rgba[dst+3] = 255;
        drawn++;
      }
    }
    take(1 + 2 * 8192); // lighting flag and two height fields
    const n = count();
    for (let i = 0; i < n; ++i) if (int() !== -1) take(2);
    if (n && u8() === 1) take(8192);
    if (!leaf) take(16);
  }
  if (meta.size || at !== data.length) reject('瓦片尾部数据异常');
  if(metadata&&leaf&&drawn===512*512)metadata.complete=true;
  return drawn ? PNG.sync.write({ width:512, height:512, data:rgba }, { deflateLevel:3, filterType:0 }) : null;
}

function dimensionOf(name, fallback) {
  if (/(^|\/)(?:DIM-1|the_nether|minecraft\$the_nether)\//i.test(name)) return 'the_nether';
  if (/(^|\/)(?:DIM1|the_end|minecraft\$the_end)\//i.test(name)) return 'the_end';
  if (/(^|\/)(?:null|DIM0|overworld|minecraft\$overworld)\//i.test(name)) return 'overworld';
  return fallback;
}

export function waypoints(text, dimension) {
  const result = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith('waypoint:')) continue;
    const [,label,,x,y,z] = line.split(':');
    if (!label || ![x,y,z].every(s => /^-?\d+$/.test(s) && Math.abs(+s) <= 30000000)) continue;
    result.push({ label:label.slice(0,48), kind:'point', color:'#d49239', dimension, points:[[+x,+y,+z]] });
    if (result.length > 500) reject('单次最多导入 500 个路标');
  }
  return result;
}

export async function readMap(buffer, options = {}) {
  const { file = 'map.zip', dimension = 'overworld', x = 0, z = 0, scale = 1, level = 0 } = options;
  if (!buffer.length || buffer.length > MAX_UPLOAD) reject('文件为空或超出 128 MiB');
  if (!['overworld','the_nether','the_end'].includes(dimension)) reject('维度无效');
  if (![x,z,scale,level].every(Number.isInteger) || Math.max(Math.abs(x),Math.abs(z)) > 30000000 || scale < 1 || scale > 256 || level < 0 || level > 8) reject('地图坐标或比例无效');
  const tiles = [], pins = [], used = new Set(),hashes={},seen=new Set();
  let unchanged=0;
  const budget = { entries:15000, bytes:1536*MiB };
  let skipped = 0, regions = 0, count = 0, output = 0;
  function add(tile) {
    const key = [tile.dimension,tile.x,tile.z,tile.scale].join(',');
    if (used.has(key)) {
      const prior=tiles.findIndex(t=>[t.dimension,t.x,t.z,t.scale].join(',')===key);
      if(tiles[prior]?.source==='region'&&tile.source==='native'){
        output+=tile.png.length-tiles[prior].png.length;
        if(output>MAX_UPLOAD)reject('底图过大，请分区更新');
        tiles[prior]=tile;return;
      }
      if(tile.source==='region')return;
      reject('同一地点包含多份底图，请只选一个服务器或存档');
    }
    used.add(key);
    output += tile.png.length;
    if (output > MAX_UPLOAD || tiles.length >= 640) reject('底图过大，请分区更新');
    tiles.push(tile);
  }
  async function read(name, load, direct = false) {
    if (/(^|\/)(caves|__MACOSX)(\/|$)/i.test(name)) { skipped++; return; }
    const dim = dimensionOf(name, dimension);
    if (/\.txt$/i.test(name) && (direct || /(?:^|\/)(?:waypoints?(?:_[\w-]+)?|mw\$-?\d+(?:_\d+)?)\.txt$/i.test(name))) {
      pins.push(...waypoints((await load()).toString('utf8'), dim));
      if (pins.length > 500) reject('路标过多，请分批导入');
      return;
    }
    const raw=name.match(/(?:^|\/)(-?\d+)_(-?\d+)\.zip$/i);
    if (raw) {
      if(Math.max(Math.abs(+raw[1]),Math.abs(+raw[2]))*512>30200000)reject('瓦片超出世界边界');
      regions++;
      let found=false;
      await unzip(await load(),budget,async (inner,unpack)=>{
        if(inner!=='region.xaero')return;
        if(found)reject('同一原始区块重复');
        found=true;
        const png=regionPng(await unpack());
        if(!png){skipped++;return;}
        add({dimension:dim,x:+raw[1]*512,z:+raw[2]*512,scale:1,width:512,height:512,png,source:'region'});
      },true);
      if(!found)reject('未找到 region.xaero');
      return;
    }
    if (name === 'region.xaero') { regions++; return; }
    const m = name.match(/(?:^|\/)(-?\d+)_(-?\d+)\.xwmc$/i);
    if (!m) { if (name === 'cache.xaero') reject('请保留原始坐标文件名并使用 .xwmc 扩展名'); return; }
    if (++count > 640) reject('一次最多导入 640 个地图文件');
    const l = name.match(/(?:^|\/)cache\/(\d+)\//i);
    const lod = l ? +l[1] : /(^|\/)cache_\d+\//i.test(name) ? 0 : level;
    if (lod > 8 || Math.max(Math.abs(+m[1]),Math.abs(+m[2])) * 512 * 2**lod > 30200000) reject('瓦片超出世界边界');
    const data = await load();
    let found = false;
    await unzip(data, budget, async (n, unpack) => {
      if (n !== 'cache.xaero') return;
      if (found) reject('同一瓦片重复');
      found = true;
      const metadata={};
      const png = decodeCache(await unpack(), lod === 0,metadata);
      if (png) add({ dimension:dim, x:+m[1] * 512 * 2**lod, z:+m[2] * 512 * 2**lod, scale:2**lod, width:512, height:512, png, source:'native',...metadata });
      else skipped++;
    }, true);
    if (!found) reject('未找到 cache.xaero');
  }
  if (/\.png$/i.test(file)) {
    if (buffer.length < 32 || !buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))) reject('PNG 文件损坏');
    const w = buffer.readUInt32BE(16), h = buffer.readUInt32BE(20);
    if (!w || !h || w > 8192 || h > 8192 || w*h > 16777216) reject('PNG 最多支持 1600 万像素');
    const image = PNG.sync.read(buffer, { checkCRC:true });
    for (let j = 0; j < h; j += 512) for (let i = 0; i < w; i += 512) {
      const tile = new PNG({ width:Math.min(512,w-i), height:Math.min(512,h-j) });
      PNG.bitblt(image,tile,i,j,tile.width,tile.height,0,0);
      add({x:x+i*scale,z:z+j*scale,dimension,scale,width:tile.width,height:tile.height,png:PNG.sync.write(tile,{deflateLevel:3})});
    }
  } else if (/\.pmap$/i.test(file)) {
    if(buffer.length<8)reject('地图清单不完整');
    const length=buffer.readUInt32BE(0);
    if(length>128*1024||length>buffer.length-4)reject('地图清单长度错误');
    let entries;
    try{entries=JSON.parse(buffer.subarray(4,4+length).toString('utf8'));}catch{reject('地图清单格式错误');}
    if(!Array.isArray(entries)||!entries.length||entries.length>1140)reject('文件数量无效');
    const nativeKeys=new Set(options.complete||[]);
    for(const entry of entries){
      const n=entry?.[0];
      if(typeof n==='string'&&n.length<=140&&/^[A-Za-z0-9_$-]+\/cache_\d+\/-?\d+_-?\d+\.xwmc$/i.test(n))
        nativeKeys.add(cacheKey(n,dimension));
    }
    let cursor=4+length;
    for(const entry of entries){
      if(!Array.isArray(entry)||entry.length!==2)reject('文件清单损坏');
      const [name,bytes]=entry;
      if(typeof name!=='string'||name.length>140||!/^[A-Za-z0-9_$-]+\/(?:waypoints_\d+\.txt|(?:cache_\d+|cache\/[1-8])\/-?\d+_-?\d+\.xwmc|region\/-?\d+_-?\d+\.zip)$/i.test(name))reject('无效的缓存名');
      const isRegion=/\.zip$/i.test(name);
      if(!Number.isInteger(bytes)||bytes<1||bytes>(isRegion?8:5)*MiB||cursor+bytes>buffer.length)reject('缓存文件长度异常');
      const block=buffer.subarray(cursor,cursor+bytes);
      cursor+=bytes;
      const isMarker=/\.txt$/i.test(name);
      if(options.surfaceOnly&&isMarker)reject('只允许更新 Xaero 地表缓存');
      const key=fileKey(name,dimension);
      if(isRegion&&nativeKeys.has(cacheKey(name,dimension))){unchanged++;continue;}
      if(seen.has(key))reject('同一地点包含多份底图，请选择一个世界');
      seen.add(key);
      const hash=createHash('sha256').update(block).digest('hex');
      if(options.known?.[key]===hash){unchanged++;continue;}
      await read(name,async()=>block);
      // An empty but valid XWMC must not cause an upload on every update.
      hashes[key]=hash;
    }
    if(cursor!==buffer.length)reject('多余的地图数据');
  } else if (/\.(xwmc|txt)$/i.test(file)) {
    if (buffer.length > 5*MiB) reject('单个缓存或路标文件过大');
    await read(file, async () => buffer, true);
  } else if (/\.zip$/i.test(file)) {
    await unzip(buffer, budget, read);
  } else reject('支持 Xaero 缓存 ZIP、.xwmc、路标 TXT 和 PNG');
  if (!tiles.length&&!pins.length&&!unchanged&&!(options.allowEmpty&&seen.size))reject(regions ? '只找到了原始区块。请在地图中浏览后，打包同一世界下的 cache 和 cache_1 文件夹，或导出 PNG' : '未找到可用地表缓存或路标');
  return { tiles, pins, skipped, regions,hashes,unchanged };
}

// An unexplored pixel in one player's cache carries no information about the
// corresponding pixel in another player's cache. Only explicit replacement
// is allowed to erase land already surveyed.
export function mergeExplored(incoming,prior,coverage){
  if(!coverage&&incoming.equals(prior))return prior;
  const a=PNG.sync.read(incoming),b=PNG.sync.read(prior);
  if(a.width!==b.width||a.height!==b.height)reject('底图尺寸不一致，需管理员替换');
  // Only mixed tiles need a mask. A new survey can change a fallback pixel
  // even if the neighbouring pixel has already been supplied by an XWMC.
  const length=Math.ceil(a.width*a.height/8);
  const mask=coverage?.mask?inflateRawSync(Buffer.from(coverage.mask,'base64'),{maxOutputLength:length}):null;
  if(mask&&mask.length!==length)reject('地图覆盖索引异常');
  const next=coverage?Buffer.alloc(length):null;
  let merged=false,native=0,raw=0;
  for(let i=3;i<a.data.length;i+=4){
    const byte=i>>>5,bit=1<<((i>>>2)&7);
    const protectedPixel=coverage&&b.data[i]&&(mask?mask[byte]&bit:coverage.previousNative);
    if(next&&(a.data[i]||b.data[i])){
      if(protectedPixel||coverage.incomingNative&&a.data[i]){next[byte]|=bit;native++;}
      else raw++;
    }
    if(!b.data[i]||a.data[i]&&(!protectedPixel||coverage.incomingNative))continue;
    a.data.writeUInt32LE(b.data.readUInt32LE(i-3),i-3);merged=true;
  }
  if(coverage){
    coverage.next=native&&raw?deflateRawSync(next).toString('base64'):null;
    coverage.complete=native===a.width*a.height;
  }
  // The file header, lighting or heights can change while the rendered
  // surface remains identical. Keep the existing tile URL in that case.
  if(a.data.equals(b.data))return prior;
  return merged?PNG.sync.write(a,{deflateLevel:3,filterType:0}):incoming;
}
