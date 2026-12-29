// Exercise the real canvas and PNG decoder with a deliberately stalled map.
// Interception here is only for timing control, not for measuring HTTP cache hits.
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {startBrowser,watch} from './browser.mjs';
import {fixture} from './test-service.mjs';

const f=await fixture(),browser=await startBrowser(),errors=[];
const page=await browser.newPage();
watch(page,errors);
function png(color,transparent=false){
  const p=new PNG({width:512,height:512});
  for(let i=0;i<p.data.length;i+=4)p.data.writeUInt32BE(transparent&&i%2048<1024?0:color,i);
  return PNG.sync.write(p);
}
const green=png(0x008844ff),blue=png(0x2055ccff),partial=png(0x008844ff,true);
const traffic=[],gate=Promise.withResolvers();
try{
  await page.route('**/api/tiles/*',async route=>{
    const id=route.request().url().split('/').at(-1);
    traffic.push(id);
    if(id.startsWith('leaf'))await gate.promise;
    await route.fulfill({contentType:'image/png',body:id==='partial'?partial:id==='wide'||id==='base'?blue:green});
  });
  await page.goto(f.base);
  await page.evaluate(async()=>{
    const {tileLayer,tileIndex}=await import('/map-tiles.js');
    const tile=(id,scale=1,x=0,z=0)=>({id,x,z,scale,width:512,height:512});
    const map=tileIndex(Array.from({length:6},(_,i)=>tile('leaf'+i,1,i%3*512,Math.floor(i/3)*512)),
      [tile('near',2),tile('wide',4)]);
    function mount(rows,w=1536,h=1024){
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      let frame=0;
      const layer=tileLayer(()=>{if(!frame)frame=requestAnimationFrame(draw);});
      function draw(){
        frame=0;ctx.clearRect(0,0,w,h);
        layer.draw(ctx,rows,{w,h,k:1,ox:0,oz:0},1);
      }
      draw();
      return {pixel:(x,y)=>ctx.getImageData(x,y,1,1).data[1],
        close(){cancelAnimationFrame(frame);layer.release();}};
    }
    window.demo={map,mount,tile,tileIndex,first:mount(map),second:mount(map)};
  });
  await page.waitForFunction(()=>demo.first.pixel(20,20)===85&&demo.second.pixel(800,800)===85);
  assert.equal(traffic.filter(id=>id==='wide').length,1);
  assert(!traffic.includes('near'));
  assert(traffic[0].startsWith('leaf'));
  gate.resolve();
  await page.waitForFunction(()=>[demo.first,demo.second].every(v=>[20,600,1300].every(x=>
    v.pixel(x,20)===136&&v.pixel(x,800)===136)));
  assert.equal(traffic.length,7);
  const colors=await page.evaluate(()=>{
    demo.first.close();demo.second.close();
    const v=demo.mount(demo.map);
    const pixels=[v.pixel(10,10),v.pixel(1333,744)];v.close();
    demo.mixed=demo.mount(demo.tileIndex([demo.tile('partial'),demo.tile('base',2)],[]),512,512);
    return pixels;
  });
  assert.deepEqual(colors,[136,136]);
  await page.waitForFunction(()=>demo.mixed.pixel(100,200)===85&&demo.mixed.pixel(400,200)===136);
  await page.evaluate(()=>demo.mixed.close());
  assert.equal(traffic.length,9);
  assert.deepEqual(errors,[]);
  console.log('OK 弱网只补一张概览，双视图共用六张高清瓦片，重开首帧清晰，透明区域保留原始地形');
}finally{
  gate.resolve();await browser.close();await f.close();
}
