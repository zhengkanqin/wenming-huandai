export const projectKinds={gallery:'图册',progress:'进度',activity:'动态'};

export function homeDefaults(p,disabled=[]){
  const kinds=Object.keys(projectKinds).filter(kind=>!disabled.includes('home-'+kind));
  const gallery=kinds.includes('gallery');
  const modules=kinds.map((kind,i)=>{
    const layout=kind==='gallery'?{x:0,y:0,w:kinds.length===1?12:8,h:10}:
      gallery?{x:8,y:(i-1)*5,w:4,h:kinds.length===2?10:5}:
      {x:6*i,y:0,w:kinds.length===1?12:6,h:5};
    return {id:'home-'+kind+'-'+p.id,kind,layout};
  });
  return {version:1,modules};
}
// An empty array is a deliberately cleared home. Only fill in missing data.
export function readHome(p){
  const value=p.homeLayout;
  if(!Array.isArray(value?.modules))return homeDefaults(p);
  const version=Number.isSafeInteger(value.version)&&value.version>0?value.version:1;
  return {version,modules:value.modules};
}
