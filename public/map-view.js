// X/Z refer to block coordinates, k is CSS pixels per block. A partial camera
// fixes just the specified property. The other follows the visible geometry.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export function fitBox(points,width,height,margin=.8,anchor={},cover=false){
  let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
  for(const [x,,z] of points){
    if(!Number.isFinite(x)||!Number.isFinite(z))continue;
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,z);b=Math.max(b,z);
  }
  const empty=l===Infinity;
  const x=anchor.x??(empty?0:(l+r)/2),z=anchor.z??(empty?0:(t+b)/2);
  if(anchor.k!=null)return {x,z,k:anchor.k};
  if(empty)return {x,z,k:1};
  const spanX=2*Math.max(x-l,r-x),spanZ=2*Math.max(z-t,b-z);
  if(!spanX&&!spanZ)return {x,z,k:2};
  const scale=cover?Math.max(width/Math.max(1,r-l),height/Math.max(1,b-t)):Math.min(width/Math.max(1,spanX),height/Math.max(1,spanZ));
  return {x,z,k:clamp(scale*margin,.000002,4)};
}

export function followCamera(width,height,signals,markers,base,camera={}){
  // Distant background tiles and old waypoints must not drown out a live route.
  const features=signals.length?signals:markers;
  if(!features.length)return fitBox(base,width,height,1,camera,true);
  const w=width-2*Math.min(64,width*.23),h=height-2*Math.min(width<=510?98:84,height*.30);
  return fitBox(features,w,h,.97,camera);
}

export function roundedView({x,z,k}){
  return {x:clamp(Math.round(x),-3e7,3e7),z:clamp(Math.round(z),-3e7,3e7),k:clamp(+k.toFixed(7),.000002,20)};
}
