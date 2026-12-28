import {parentPort,workerData} from 'node:worker_threads';
import {PNG} from 'pngjs';
import {beadCrop,empty,raster,side} from '../public/beads.js';

try{
  const png=PNG.sync.read(Buffer.from(workerData));
  const pixels=beadCrop(png.data,png.width);
  if(pixels.every(v=>v===empty))parentPort.postMessage({error:'头像不能完全透明'});
  else parentPort.postMessage({body:PNG.sync.write({width:side,height:side,data:Buffer.from(raster(pixels))}).toString('base64')});
}catch{
  parentPort.postMessage({error:'无法读取头像图片'});
}
