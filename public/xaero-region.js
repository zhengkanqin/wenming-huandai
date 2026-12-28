// Xaero World Map 1.47, surface region 6.8. This reader only accepts the
// block-state NBT subset (Name and string-valued Properties). No world files
// or mod code are loaded. Coordinates are local to a 512 x 512 region.
const utf=new TextDecoder('utf-8',{fatal:true});
const bad=()=>{throw Error('Xaero 地表区块数据异常');};
const cells=512*512;
export function decodeRegion(bytes){
  if(bytes.byteLength>8*1024*1024)bad();
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let pos=0;
  function byte(){if(pos>=bytes.length)bad();return bytes[pos++];}
  function int(){const value=view.getUint32(pos);pos+=4;return value;}
  function string(){
    const n=view.getUint16(pos);pos+=2;
    if(n>1024||pos+n>bytes.length)bad();
    pos+=n;return utf.decode(bytes.subarray(pos-n,pos));
  }
  if(byte()!==255||int()!==0x60008)throw Error('不支持该版本的 Xaero 地表区块');
  const states=[],blocks=['','minecraft:grass_block','minecraft:water'],ids=new Map(blocks.map((s,i)=>[s,i]));
  const biomes=[''],base=new Uint16Array(cells),top=new Uint16Array(cells);
  const biome=new Uint16Array(cells),height=new Int16Array(cells),depth=new Uint8Array(cells);
  function state(fresh){
    if(!fresh){const index=int();return states[index]===undefined?bad():states[index];}
    if(states.length>=65535||byte()!==10||string()!=='')bad();
    let name='';
    for(let type=byte();type;type=byte()){
      const key=string();
      if(type===8&&key==='Name')name=string();
      else if(type===10&&key==='Properties'){
        for(let t=byte();t;t=byte()){if(t!==8)bad();string();string();}
      }else bad();
    }
    if(!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name))bad();
    let id=ids.get(name);
    if(!id){if(blocks.length>=65536)bad();id=blocks.length;ids.set(name,id);blocks.push(name);}
    states.push(id);
    return id;
  }
  const sections=new Set();
  let count=0;
  while(pos<bytes.length){
    const part=byte();
    if((part&0x88)||sections.has(part))bad();
    sections.add(part);
    for(let tile=0;tile<16;tile++){
      if(view.getUint32(pos)===0xffffffff){pos+=4;continue;}
      const bx=(part>>4)*64+(tile>>2)*16,bz=(part&15)*64+(tile&3)*16;
      for(let x=0;x<16;x++)for(let z=0,i=(bz<<9)+bx+x;z<16;z++,i+=512){
        const bits=int();
        if(bits>>>29)bad();
        base[i]=bits&1?state(bits&0x200000):1;
        const y=(((bits>>>12&255)|(bits>>>25&15)<<8)<<20)>>20;
        height[i]=y;
        if(bits&0x1000000)depth[i]=(byte()-y)&255;
        if(bits&2){
          let n=byte();
          for(;n>0;n--){
            const flags=int();
            const block=flags&1?state(flags&1024):2;
            if(!top[i]||top[i]===2)top[i]=block;
          }
        }
        if(bits&0x100000){
          if(bits&0x400000){
            if(biomes.length>=65536)bad();
            biomes.push(string());biome[i]=biomes.length-1;
          }else{
            const index=int()+1;
            if(index>=biomes.length)bad();
            biome[i]=index;
          }
        }
      }
      byte();
      if(int()!==0x7fffffff)throw Error('仅同步已探索的地表区块');
      byte();count+=256;
    }
  }
  return {count,blocks,biomes,base,biome,top,height,depth};
}
