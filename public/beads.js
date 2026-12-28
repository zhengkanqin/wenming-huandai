// Avatar pixels are deliberately small. 32×32 keeps profile data light while
// retaining the pixel-bead look at every display size.
export const side=32,empty=232;
export const palette=Array.from({length:233},(_,i)=>{
  if(i===empty)return [0,0,0,0];
  if(i>=216)return [...Array(3).fill((i-216)*17),255];
  return [Math.floor(i/36)*51,Math.floor(i/6)%6*51,i%6*51,255];
});
export function nearest(r,g,b,a=255){
  if(a<100)return empty;
  const index=Math.round(r/51)*36+Math.round(g/51)*6+Math.round(b/51);
  const gray=216+Math.round((r+g+b)/51);
  const dist=i=>[r,g,b].reduce((sum,v,j)=>sum+(v-palette[i][j])**2,0);
  return dist(gray)<dist(index)?gray:index;
}
export function raster(indices){
  const data=new Uint8ClampedArray(side*side*4);
  for(let i=0;i<indices.length;i++)data.set(palette[indices[i]],i*4);
  return data;
}
// Box-filter the final square crop. Use the same palette in the preview and
// worker, and give transparent pixels no weight in the RGB average.
export function beadCrop(data,size){
  const pixels=new Uint8Array(side*side);
  for(let y=0;y<side;y++)for(let x=0;x<side;x++){
    const x0=Math.floor(x*size/side),y0=Math.floor(y*size/side);
    const x1=Math.max(x0+1,Math.floor((x+1)*size/side)),y1=Math.max(y0+1,Math.floor((y+1)*size/side));
    let r=0,g=0,b=0,a=0;
    for(let j=y0;j<y1;j++)for(let i=x0;i<x1;i++){
      const p=(j*size+i)*4,alpha=data[p+3];
      r+=data[p]*alpha;g+=data[p+1]*alpha;b+=data[p+2]*alpha;a+=alpha;
    }
    pixels[y*side+x]=a?nearest(r/a,g/a,b/a,a/((x1-x0)*(y1-y0))):empty;
  }
  return pixels;
}
export function fromImage(img,rect){
  const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
  const g=canvas.getContext('2d'),size=rect?.size??Math.min(img.width,img.height);
  g.imageSmoothingQuality='high';
  g.drawImage(img,rect?.x??(img.width-size)/2,rect?.y??(img.height-size)/2,size,size,0,0,side,side);
  const data=g.getImageData(0,0,side,side).data;
  return Uint8Array.from({length:side*side},(_,i)=>nearest(data[4*i],data[4*i+1],data[4*i+2],data[4*i+3]));
}
export function initials(name){
  const letter=Array.from(name.trim())[0]?.toUpperCase()||'?';
  const base=[56,51,123,91,79,21,55,87][Array.from(name).reduce((a,x)=>a+x.codePointAt(0),0)%8];
  // Center the visible pixels, independently of font ascent and side bearings.
  const canvas=document.createElement('canvas');canvas.width=canvas.height=32;
  const g=canvas.getContext('2d');
  g.textBaseline='middle';g.textAlign='center';g.font='900 16px "Microsoft YaHei",Arial';
  g.fillText(letter,16,16,18);
  const data=g.getImageData(0,0,32,32).data;
  const ink=(x,y)=>data[(y*32+x)*4+3]>=112;
  let left=32,top=32,right=-1,bottom=-1;
  for(let y=0;y<32;y++)for(let x=0;x<32;x++)if(ink(x,y)){
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  if(right<0&&letter!=='?')return initials('?');
  const pixels=new Uint8Array(side*side).fill(base);
  if(right<0)return pixels;
  const width=right-left+1,height=bottom-top+1;
  const scale=Math.min(2,24/Math.max(width,height));
  const w=Math.round(width*scale),h=Math.round(height*scale);
  const dx=Math.floor((side-w)/2),dy=Math.floor((side-h)/2);
  for(const shadow of [true,false]){
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      if(ink(left+Math.floor(x*width/w),top+Math.floor(y*height/h))){
        const yy=dy+y+(shadow?1:0),xx=dx+x+(shadow?1:0);
        if(yy>=0&&yy<side&&xx>=0&&xx<side)pixels[yy*side+xx]=shadow?44:215;
      }
    }
  }
  return pixels;
}
const cache=new Map();
export function initialURL(name){
  if(!cache.has(name)){
    const c=document.createElement('canvas');c.width=c.height=side;
    c.getContext('2d').putImageData(new ImageData(raster(initials(name)),side),0,0);
    if(cache.size>=256)cache.clear();
    cache.set(name,c.toDataURL());
  }
  return cache.get(name);
}
