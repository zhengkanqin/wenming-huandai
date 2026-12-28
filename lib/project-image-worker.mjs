import {workerData,parentPort} from 'node:worker_threads';
import {readFileSync,writeFileSync} from 'node:fs';
import {PNG} from 'pngjs';

// Only the browser's rasterized PNG is accepted inline. Decode off the main
// thread and reencode both sizes. Resource files are never served inline.
try{
  const source=readFileSync(workerData.file);
  if(source.length<40||source.toString('hex',0,8)!=='89504e470d0a1a0a'||source.toString('ascii',12,16)!=='IHDR'||
    source.readUInt32BE(8)!==13||source.readUInt32BE(16)>1920||source.readUInt32BE(20)>1920||
    !source.readUInt32BE(16)||!source.readUInt32BE(20)||source[24]!==8||source[28]!==0)throw Error();
  const img=PNG.sync.read(source);
  if(img.width>1920||img.height>1920)throw Error();
  const png=(obj)=>PNG.sync.write(obj,{deflateLevel:3});
  const data=png(img),factor=Math.min(1,460/Math.max(img.width,img.height));
  const width=Math.max(1,Math.round(img.width*factor)),height=Math.max(1,Math.round(img.height*factor));
  const thumb=new PNG({width,height});
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=4*(Math.floor((y+.5)*img.height/height)*img.width+Math.floor((x+.5)*img.width/width));
    thumb.data.writeUInt32LE(img.data.readUInt32LE(i),(y*width+x)*4);
  }
  writeFileSync(workerData.file,data);
  writeFileSync(workerData.file+'.thumb',factor===1?data:png(thumb),{mode:0o600});
  parentPort.postMessage({bytes:data.length});
}catch{parentPort.postMessage({error:true});}
