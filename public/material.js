// The canvas and the non-operable preview always use the same materials.
import {modules,family} from './module-defs.js';
export const papers={paper:'#fffef5',mint:'#ecf7e3',ice:'#e9f6fd',cream:'#fcedd6'};
export function surfaceColor(m){
  const a=m.config;
  if(a.surface&&a.surface!=='#fffef5')return a.surface;
  return m.type==='text'?'#f5dcaa':papers[a.skin]||papers.paper;
}
export function paintMaterial(node,m){
  const a=m.config,sign=m.type==='text';
  const normal=(key,value,wood)=>sign&&(!a[key]||a[key]===value)?wood:a[key]||value;
  const kind=family(m.type);
  node.dataset.type=kind;
  node.dataset.model=m.type;
  node.classList.toggle('single-key',!!modules[m.type].solo);
  node.dataset.shadow=a.shadow||'soft';
  node.dataset.wood=String(sign&&a.wood!==false);
  node.classList.toggle('untitled',a.showName===false);
  if(kind==='switch'||kind==='button'||kind==='bar'){
    const rgb=parseInt(surfaceColor(m).slice(1),16);
    const dark=(rgb>>16)*.299+(rgb>>8&255)*.587+(rgb&255)*.114<130;
    node.classList.toggle('control-night',dark);
    node.classList.toggle('control-light-title',dark&&(!a.titleColor||a.titleColor==='#253d46'));
  }
  const props={
    '--surface':surfaceColor(m),'--border-color':normal('borderColor','#668684','#976639'),
    '--title-color':normal('titleColor','#253d46','#62432a'),
    '--title-size':(a.titleSize??18)+'px','--radius':(a.radius??9)+'px','--module-padding':(a.padding??14)+'px'
  };
  for(const [key,value] of Object.entries(props))if(node.style.getPropertyValue(key)!==value)node.style.setProperty(key,value);
}

export const labelColor=c=>(parseInt(c.slice(1,3),16)*.3+parseInt(c.slice(3,5),16)*.59+parseInt(c.slice(5),16)*.11)>159?'#152b32':'#fffef5';
