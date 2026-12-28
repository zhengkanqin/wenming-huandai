// Weighted Voronoi cells, clipped to a unit square. The same sites are used
// after each update; only the borders move when the readings change.
const maxSites=24;
function sites(n){
  if(n===1)return [[.5,.5]];
  if(n===2)return [[.25,.43],[.75,.57]];
  if(n===3)return [[.25,.48],[.7,.24],[.72,.76]];
  const columns=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/columns),out=[];
  for(let y=0;y<rows;y++){
    const count=Math.round((y+1)*n/rows)-out.length;
    for(let x=0;x<count;x++){
      const i=out.length;
      out.push([(x+.5+.14*Math.sin(i*12.99+1))/count,(y+.5+.14*Math.cos(i*8.17))/rows]);
    }
  }
  return out;
}
function clip(poly,a,b,c){
  if(!poly.length)return poly;
  const out=[];
  let [x,y]=poly.at(-1),d=a*x+b*y-c;
  for(const point of poly){
    const [u,v]=point,f=a*u+b*v-c;
    if((f<=0)!==(d<=0)){
      const t=d/(d-f);
      out.push([x+t*(u-x),y+t*(v-y)]);
    }
    if(f<=0)out.push(point);
    x=u;y=v;d=f;
  }
  return out;
}
function cell(centers,weights,i){
  const [x,y]=centers[i];
  let poly=[[0,0],[1,0],[1,1],[0,1]];
  for(let j=0;j<centers.length&&poly.length;j++){
    if(i===j)continue;
    const [u,v]=centers[j];
    poly=clip(poly,2*(u-x),2*(v-y),u*u+v*v-x*x-y*y+weights[i]-weights[j]);
  }
  let area=0;
  for(let j=0;j<poly.length;j++){
    const [a,b]=poly[j],[c,d]=poly[(j+1)%poly.length];
    area+=a*d-b*c;
  }
  return {poly,area:area/2};
}
export function voronoi(values){
  if(!values.length||values.length>maxSites)return [];
  const centers=sites(values.length),weights=values.map(()=>0);
  const peak=Math.max(...values);
  if(peak<=0)return [];
  const sum=values.reduce((s,v)=>s+v/peak,0);
  const target=values.map(v=>v/peak/sum);
  let cells;
  // Bounded solve with an early exit. Never run on pointer moves or RAF.
  for(let step=0;step<32;step++){
    cells=centers.map((_,i)=>cell(centers,weights,i));
    let error=0;
    cells.forEach(({area},i)=>{
      const delta=target[i]-area;
      error+=Math.abs(delta);
      weights[i]+=delta*(values.length<4?.48:.31);
    });
    if(error<.003)break;
  }
  return cells;
}
const round=n=>Math.round(n*1000)/1000;
const point=(t,r)=>[round(50+Math.sin(t*Math.PI*2)*r),round(50-Math.cos(t*Math.PI*2)*r)];
export function sector(start,end,hole=false){
  const a=point(start,49),b=point(end,49),flag=end-start>.5?1:0;
  if(end-start>.999999)return 'M50 1A49 49 0 1 1 50 99A49 49 0 1 1 50 1Z'+
    (hole?'M50 24A26 26 0 1 0 50 76A26 26 0 1 0 50 24Z':'');
  return 'M'+a+'A49 49 0 '+flag+' 1 '+b+(hole?'L'+point(end,26)+'A26 26 0 '+flag+' 0 '+point(start,26):'L50 50')+'Z';
}
export const cellPath=poly=>poly.length?'M'+poly.map(([x,y])=>round(x*100)+' '+round(y*100)).join('L')+'Z':'';
