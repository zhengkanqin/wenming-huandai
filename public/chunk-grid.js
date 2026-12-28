// Same screen-space tolerances as the portable AFN map. Coarsen the
// displayed grid at low zoom so that every snap target has a visible line.
export function chunkStep(k){
  let step=16;
  while(step<2**26&&step*k<12)step*=2;
  return step;
}

export function drawChunks(g,{k,ox,oz,w,h}){
  const stride=chunkStep(k)*k;
  g.save();
  for(const major of [false,true]){
    g.beginPath();
    for(let n=Math.ceil(-ox/stride);n<=(w-ox)/stride;n++){
      if((n%4===0)!==major)continue;
      const x=Math.floor(ox+n*stride)+.5;
      g.moveTo(x,0);g.lineTo(x,h);
    }
    for(let n=Math.ceil(-oz/stride);n<=(h-oz)/stride;n++){
      if((n%4===0)!==major)continue;
      const y=Math.floor(oz+n*stride)+.5;
      g.moveTo(0,y);g.lineTo(w,y);
    }
    g.strokeStyle=major?'#19344299':'#213c5161';g.lineWidth=major?1.4:1;g.stroke();
    g.translate(1,1);g.strokeStyle=major?'#fffad97a':'#fffad93a';g.lineWidth=1;g.stroke();g.translate(-1,-1);
  }
  g.restore();
}

// Build once when the set of visible features changes, never on pointermove.
export function vertexIndex(features){
  return features.flatMap(shape=>shape.points.map(point=>({point,id:shape.id}))).sort((a,b)=>a.point[0]-b.point[0]);
}
export function snappedPoint([sx,sy],m,grid,vertices=[],draft={}){
  const {k,ox,oz,w,h}=m,x=(sx-ox)/k,z=(sy-oz)/k;
  const round=(a,b)=>[Math.round(a)||0,64,Math.round(b)||0];
  if(grid){
    const step=chunkStep(k),gx=Math.round(x/step)*step,gz=Math.round(z/step)*step;
    const px=gx*k+ox,pz=gz*k+oz;
    const dx=px<0||px>w?Infinity:Math.abs(sx-px),dz=pz<0||pz>h?Infinity:Math.abs(sy-pz);
    if(dx*dx+dz*dz<=36)return {point:round(gx,gz),hit:'corner'};
    if(dx<=dz&&dx<=3)return {point:round(gx,z),hit:'x'};
    if(dz<=3)return {point:round(x,gz),hit:'z'};
  }
  const radius=9/k,limit=x+radius;
  let lo=0,hi=vertices.length,nearest=null,best=81;
  while(lo<hi){
    const i=(lo+hi)>>>1;
    if(vertices[i].point[0]<x-radius)lo=i+1;else hi=i;
  }
  const consider=p=>{
    const d=((p[0]-x)**2+(p[2]-z)**2)*k*k;
    if(d<=best){nearest=p;best=d;}
  };
  for(let i=lo;i<vertices.length&&vertices[i].point[0]<=limit;i++){
    const v=vertices[i];
    if(!draft.pin||draft.pin.id!==v.id)consider(v.point);
  }
  if(draft.kind!=='point'&&draft.points)for(let i=0;i<draft.points.length-1;i++)consider(draft.points[i]);
  return nearest?{point:[...nearest],hit:'vertex'}:{point:round(x,z),hit:''};
}
