import {crc32} from 'node:zlib';
import {packEntries,fingerprint} from '../public/folder.js';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
// Stored ZIP entries for deterministic binary cache fixtures without third-party game data.
export function zip(entries){
  const parts=[],catalog=[];
  let offset=0;
  for(const [path,data] of entries){
    const name=Buffer.from(path),local=Buffer.alloc(30),dir=Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50);local.writeUInt16LE(20,4);
    local.writeUInt32LE(crc32(data),14);local.writeUInt32LE(data.length,18);local.writeUInt32LE(data.length,22);local.writeUInt16LE(name.length,26);
    dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);local.copy(dir,6,4,30);dir.writeUInt32LE(offset,42);
    catalog.push(dir,name);parts.push(local,name,data);offset+=30+name.length+data.length;
  }
  const end=Buffer.alloc(22),index=Buffer.concat(catalog);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);
  end.writeUInt32LE(index.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...parts,index,end]);
}
export function sample(leaf,pixels=[0,190,80,123]){
  const num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
  const image=Buffer.alloc(16384);image.set(pixels);
  const data=Buffer.concat([num(0x10019),Buffer.alloc(leaf?20:0),Buffer.from([0]),num(0),Buffer.from([255]),num(0),Buffer.from([0,0]),num(0x8058),num(16384),image,Buffer.alloc(16385),num(0),Buffer.alloc(leaf?0:16),Buffer.from([255])]);
  return zip([['cache.xaero',data]]);
}

export async function testWorld(folder,world='Harbor'){
  const tiles=[-2,0].map(x=>{
    const data=sample(true),name='DIM0/cache_1/'+x+'_0.xwmc';
    return {name,size:data.length,file:new File([data],x+'_0.xwmc')};
  });
  let root;
  if(folder){
    root=join(folder,'xaero');
    const dir=join(root,'world-map',world,'DIM0','cache_1');
    await mkdir(dir,{recursive:true});
    for(const tile of tiles)await writeFile(join(dir,tile.file.name),Buffer.from(await tile.file.arrayBuffer()));
  }
  return {root,body:Buffer.from(await packEntries(tiles).arrayBuffer()),source:await fingerprint(world.toLowerCase())};
}
