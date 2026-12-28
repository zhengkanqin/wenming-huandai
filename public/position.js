import {icon} from './ui.js';

// The last destination is scoped to this browser and this account. No form data is stored.
export function positions(screen,member){
  let place={},timer=0,frame=0,visible=false;
  const key=()=>'v:recent:'+member();
  const strip=document.createElement('div');
  strip.className='return-strip';strip.hidden=true;
  strip.innerHTML='<div><button type="button" class="icon-btn mobile-menu" data-act="drawer" aria-label="打开导航">'+icon('menu')+'</button>'+
    '<strong class="ellip"></strong><span></span><button class="to-start" type="button" aria-label="回到顶部">'+icon('up',17)+'回到顶部</button><i></i></div>';
  screen.after(strip);
  const title=strip.querySelector('strong'),percent=strip.querySelector('span'),line=strip.querySelector('i');
  strip.querySelector('.to-start').onclick=()=>{
    screen.focus({preventScroll:true});
    screen.scrollTo({top:0,behavior:'smooth'});
  };
  function read(){
    try{const x=JSON.parse(localStorage.getItem(key()));return typeof x?.route==='string'?x:{};}catch{return {};}
  }
  function persist(){
    clearTimeout(timer);
    if(!member()||!place.route)return;
    try{localStorage.setItem(key(),JSON.stringify(place));}catch{}
  }
  function set(fields){
    Object.assign(place,fields);
    clearTimeout(timer);timer=setTimeout(persist,200);
  }
  function begin(route){
    clearTimeout(timer);cancelAnimationFrame(frame);frame=0;
    visible=false;strip.hidden=true;
    const last=read();
    place=last.route===route?last:{route};
    persist();
  }
  function render(){
    frame=0;
    const y=screen.scrollTop;
    const show=y>=Math.max(44,screen.querySelector('.page-head')?.offsetHeight||0);
    if(visible!==show){visible=show;strip.hidden=!show;}
    if(!show)return;
    const label=screen.querySelector('.page-head h1')?.textContent||'';
    if(title.textContent!==label)title.textContent=label;
    const ratio=Math.min(1,y/Math.max(1,screen.scrollHeight-screen.clientHeight));
    const text=Math.round(100*ratio)+'%';
    if(percent.textContent!==text)percent.textContent=text;
    line.style.transform='scaleX('+ratio+')';
  }
  function queue(){if(!frame)frame=requestAnimationFrame(render);}
  screen.addEventListener('scroll',()=>{
    if(!member()||!screen.querySelector('.page-head')||screen.querySelector('.oa-loader'))return;
    set({y:Math.round(screen.scrollTop)});queue();
  },{passive:true});
  window.addEventListener('resize',queue);
  window.addEventListener('pagehide',persist);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)persist();});
  return {read,begin,set,persist,queue,get current(){return place;},
    restore(){if(place.y>0)screen.scrollTop=place.y;queue();},
    clear(){persist();place={};cancelAnimationFrame(frame);frame=0;strip.hidden=true;visible=false;}
  };
}
