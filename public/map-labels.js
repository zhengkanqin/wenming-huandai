// Screen coordinates keep names legible at any zoom. Lines use the length
// actually on screen, so a distant endpoint never pulls the name off the map.
function clip([x,y],[u,v],w,h){
  let low=0,high=1;
  const dx=u-x,dy=v-y;
  for(const [at,step,limit] of [[x,dx,w],[y,dy,h]]){
    if(!step){if(at<0||at>limit)return;continue;}
    const a=-at/step,b=(limit-at)/step;
    low=Math.max(low,Math.min(a,b));high=Math.min(high,Math.max(a,b));
    if(high<=low)return;
  }
  const len=Math.hypot(dx,dy)*(high-low);
  if(len)return {x:x+low*dx,y:y+low*dy,dx:dx*(high-low),dy:dy*(high-low),len};
}
function onLine(points,w,h){
  const parts=[];let length=0;
  for(let i=1;i<points.length;i++){
    const part=clip(points[i-1],points[i],w,h);
    if(part){parts.push(part);length+=part.len;}
  }
  if(!length)return [];
  return [.5,.33,.67,.2,.8].map(f=>{
    let distance=length*f;
    for(const p of parts){
      if(distance<=p.len)return [p.x+p.dx*distance/p.len,p.y+p.dy*distance/p.len];
      distance-=p.len;
    }
  }).filter(Boolean);
}
// A concave area's bounding-box center can be outside it. Intersect a few
// horizontal rows with the polygon and favor wide interior spans near center.
function inside(points,w,h){
  let top=h,bottom=0;
  for(const [,y] of points){top=Math.min(top,y);bottom=Math.max(bottom,y);}
  top=Math.max(top,0);bottom=Math.min(bottom,h);
  if(bottom<=top)return [];
  const spans=[];
  for(const ratio of [.5,.375,.625,.25,.75,.125,.875]){
    const y=top+ratio*(bottom-top),cuts=[];
    for(let i=0;i<points.length;i++){
      const [x,z]=points[i],[x2,z2]=points[(i+1)%points.length];
      if((z>y)!==(z2>y))cuts.push(x+(x2-x)*(y-z)/(z2-z));
    }
    cuts.sort((a,b)=>a-b);
    for(let i=0;i+1<cuts.length;i+=2){
      const l=Math.max(0,cuts[i]),r=Math.min(w,cuts[i+1]);
      if(l<r)spans.push({at:[(l+r)/2,y],weight:(r-l)*(1-Math.abs(ratio-.5))});
    }
  }
  return spans.sort((a,b)=>b.weight-a.weight).map(s=>s.at);
}
export function anchors(kind,points,w,h){
  if(!points.length)return [];
  if(kind==='area'&&points.length>=3)return inside(points,w,h);
  if(points.length>=2)return onLine(points,w,h);
  const [x,y]=points[0];
  return x<0||x>w||y<0||y>h?[]:[[x,y]];
}
function dark(color){
  const n=parseInt(color.slice(1),16);
  return ((n>>16)*299+((n>>8)&255)*587+(n&255)*114)<143000;
}
const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
export function paintNames(g,{w,h},labels){
  // Spatial buckets keep collision checks local on maps with many waypoints.
  const buckets=new Map(),boxes=[];
  const cells=box=>{
    const ids=[];
    for(let j=box.y>>5;j<=((box.y+box.h+2)>>5);j++)
      for(let i=box.x>>6;i<=((box.x+box.w+2)>>6);i++)ids.push(i+j*65536);
    return ids;
  };
  // Do not cover edit handles when the length midpoint lands on a bend.
  for(const {points} of labels)for(const [x,y] of points){
    if(x<0||y<0||x>w||y>h)continue;
    const pin={x:x-4,y:y-4,w:8,h:8};
    for(const k of cells(pin)){if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(pin);}
  }
  const free=b=>cells(b).every(k=>!buckets.get(k)?.some(t=>b.x+b.w+2>t.x&&t.x+t.w+2>b.x&&b.y+b.h+2>t.y&&t.y+t.h+2>b.y));
  g.save();g.font='bold 12px "Microsoft Yahei", sans-serif';g.textBaseline='middle';g.textAlign='center';
  for(const entry of labels){
    const {points,item,title,kind}=entry,positions=anchors(kind,points,w,h);
    if(!positions.length)continue;
    const max=Math.min(222,Math.max(24,w-10));
    let label=title;
    if(g.measureText(label).width>max-14){
      const chars=Array.from(title);
      let i=0,j=chars.length;
      while(i+1<j){const n=(i+j)>>1;if(g.measureText(chars.slice(0,n).join('')+'…').width<=max-14)i=n;else j=n;}
      label=chars.slice(0,i).join('')+'…';
    }
    const width=Math.ceil(g.measureText(label).width)+14;
    const at=(cx,cy)=>({x:clamp(Math.round(cx-width/2),3,w-width-3),y:clamp(Math.round(cy-11),3,h-25),w:width,h:22,item});
    const [x,y]=positions[0];
    const choices=kind==='point'?
      [at(x,y-21),at(x,y+21),at(x+width/2+10,y),at(x-width/2-10,y)]
        .filter(b=>x<b.x-5||x>b.x+width+5||y<b.y-5||y>b.y+27):
      positions.map(p=>at(...p));
    const box=choices.find(free)||choices[0]||at(x,y);
    for(const k of cells(box)){if(!buckets.has(k))buckets.set(k,[]);buckets.get(k).push(box);}
    boxes.push(box);
    const ink=entry.textColor||'#ffffff';
    g.fillStyle=dark(ink)?'#fffdf4f5':'#153530f2';g.strokeStyle='#113a393e';g.lineWidth=1;
    g.beginPath();g.roundRect(box.x,box.y,width,22,5);g.fill();g.stroke();
    g.fillStyle=ink;g.fillText(label,box.x+width/2,box.y+11,width-10);
  }
  g.restore();
  return boxes;
}
