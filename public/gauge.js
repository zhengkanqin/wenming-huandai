// Each instrument is 240 drawing units wide. Keep the artwork in the DOM while
// the reading changes, so a second update can interrupt a sweep in progress.
const ink='#28455b';
const list=(n,make)=>Array.from({length:n},(_,i)=>make(i)).join('');
const rangeFormat=new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:8});
const pixels='shape-rendering="crispEdges"';

function glint(x,y,k=1,tone='#ffbc43'){
  return `<g transform="translate(${x} ${y}) scale(${k})" ${pixels}>
    <path class="g-spark" fill="${tone}" d="M-1-6h2v3h2v2h3v2H3v2H1v3h-2V3h-2V1h-3v-2h3v-2h2z"/>
    <path fill="#fffde7" d="M-1-2h2v4h-2z"/></g>`;
}

function cloud(x,y,k=1){
  return `<g transform="translate(${x} ${y}) scale(${k})" ${pixels}>
    <path fill="#98d2ed" d="M0 10h7V6h5V2h13v4h6v4h9v4h-4v2H4v-2H0z"/>
    <path fill="#e1f6ff" d="M0 9h6V5h6V0h13v5h6v4h9v3H0zM-7 9h4v3h-4z"/>
    <path fill="#cceafa" d="M25 5h4v5h8v2H20V9h5z"/>
  </g>`;
}

// A single little bird belongs to the instrument. The pivot, counter and
// floating marker share its silhouette, while each has its own motion.
function chick(x,y,scale=1){
  return `<g transform="translate(${x} ${y}) scale(${scale})" ${pixels}>
    <g class="g-chick">
      <path fill="#67443b" d="M-6-14h-2v-5h6v3h2v-4h6v5H3v2h5v2h4v3h2v4h2V4h-2v5h-4v3H6v2H-6v-2h-5v-3h-3V5h-2v-9h2v-4h2v-3h4v-2h2z"/>
      <path fill="#faa234" d="M-6-17h3v4h-3zm8-1h2v4H2zM-8-9h16v1h4v5h2v7h-2v4H9v2H5v2H-5v-2h-5V7h-2V4h-2v-7h2v-4h4z"/>
      <path fill="#ffda52" d="M-7-11H7v2h3v3h2v4h2V2h-3v4H8v2H3v2h-8V8h-5V6h-2V3h-2v-5h2v-4h2v-3h3z"/>
      <path fill="#ffed89" d="M-7-10H4v2h-9v2h-4v4h-2v-4h2v-2h2z"/>
      <path fill="#fff7bd" d="M-8-8h4v2h-4z"/>
      <path fill="#ff9771" d="M-11 2h5v3h-5zm17 0h5v3H6z"/>
      <g class="g-eyes"><path fill="#433332" d="M-8-3h3v5h-3zm13 0h3v5H5z"/>
        <path fill="#fff" d="M-8-3h1v1h-1zM5-3h1v1H5z"/></g>
      <path fill="#bf5b29" d="M-4 1h8v3H2v2h-4V4h-2z"/>
      <path fill="#ff9234" d="M-3 1h6v2h-6z"/>
    </g>
  </g>`;
}

function spruce(x,y,k=1){
  return `<g transform="translate(${x} ${y}) scale(${k})" ${pixels}>
    <path fill="#926041" d="M-2-9h4V1h-4z"/>
    <path fill="#266168" d="M-2-28h4v5h3v6h2v3H5v3h3v4h2v3h-20v-3h2v-4h3v-3h-2v-3h2v-6h3z"/>
    <path fill="#409379" d="M-2-26h3v5h2v4h2v2H1v3h3v3h2v3H-8v-3h3v-3h2v-3h-3v-2h2v-4h2z"/>
    <path fill="#79bb6e" d="M-2-24h2v6h-3v2h-2v-2h2v-3h1zM-3-13h3v3h-3v2h-3v-2h3z"/>
  </g>`;
}

function daisy(x,y,fill='#fffdf0'){
  return `<g transform="translate(${x} ${y})" ${pixels}>
    <path fill="#4c9456" d="M-1 3h2v3h3v-2h2v3H2v2h-3zM-4 5h3v2h-3z"/>
    <path fill="${fill}" d="M-1-4h3v2h2v4H2v2h-4V2h-2v-4h3z"/>
    <path fill="#f49a38" d="M-1-1h3v3h-3z"/></g>`;
}

function meadow(){
  return `<g ${pixels}>
    <path fill="#b6e6fa" d="M60 102h6V89h8V78h12v-8h12v-5h13v-3h18v3h15v6h13v7h11v12h8v14h4v34H60z"/>
    <path fill="#d5f4fa" d="M60 104h6V93h9v4h28v-6h20v4h19V85h17v6h12v5h5v8h4v25H60z"/>
    <path fill="#8fc8d0" d="M53 135v-12h7v-10h9v-6h5v-5h8v-6h9v7h5v5h8v5h8v6h9v-6h8v-4h8v-6h6v-6h7v-5h8v6h5v6h5v5h5v6h6v12h5v8z"/>
    <path fill="#66b29b" d="M59 128v-11h14v-6h7v-7h5v-6h6v7h5v5h6v5h10v6h15v-7h11v-8h10v-6h5v-8h5v7h5v7h5v6h7v16z"/>
    <path fill="#499077" d="M55 140v-7h9v-10h8v-5h8v-4h9v5h10v6h10v6h20v-6h10v-6h9v-6h11v-5h7v5h6v5h8v10h5v12z"/>
    <g class="g-cloud">${cloud(61,80,.75)}${cloud(145,71,.64)}</g>
    ${spruce(65,144,.85)}${spruce(77,145,1.22)}${spruce(90,144,.68)}
    ${spruce(154,144,.78)}${spruce(167,145,1.28)}${spruce(179,145,.76)}
    <path fill="#569853" d="M50 144h10v-5h15v-3h24v3h38v-3h23v3h15v3h11v4h11v3h-12v3H59v-2H45v-4h5z"/>
    <path fill="#a6d958" d="M53 144h9v-4h15v-3h21v3h38v-3h20v3h18v3h10v3h10v2H49v-2h4z"/>
    <path fill="#77ba54" d="M63 146h18v2H63zm22-4h9v2h-9zm9 4h33v2H94zm54-3h7v2h-7zm18 3h11v2h-11z"/>
    <path fill="#e1f487" d="M57 144h7v2h-7zm22-5h8v2h-8zm65 0h8v2h-8zm33 6h6v2h-6z"/>
    ${daisy(70,137)}${daisy(86,135,'#ff9770')}${daisy(160,136)}${daisy(174,138,'#ffc941')}
  </g>`;
}

// Start left of centre and leave the bottom of the arc free for the readout.
const sweep=226;
const angle=p=>(p-.5)*sweep;
const polar=(p,r)=>[120+r*Math.sin(angle(p)*Math.PI/180),122-r*Math.cos(angle(p)*Math.PI/180)].map(x=>Number(x.toFixed(2))).join(' ');
const arc=r=>`M${polar(0,r)}A${r} ${r} 0 1 1 ${polar(1,r)}`;
const ticks=list(33,i=>`M${polar(i/32,81)}L${polar(i/32,i%4===0?74:78)}`);
const joins=list(19,i=>`M${polar((i+1)/20,87)}L${polar((i+1)/20,105)}`);
function scaleLabel(where,x,y,maxWidth=50){
  return `<text data-scale="${where}" data-room="${maxWidth}" class="g-scale" x="${x}" y="${y}" text-anchor="middle"></text>`;
}

function dial(){
  const ring=arc(96);
  const innerTicks=list(9,i=>`M${polar(i/8,81)}L${polar(i/8,74)}`);
  return `<g fill="none">
    <path d="${ring}" transform="translate(0 3)" stroke="#b2c9c4" stroke-width="23"/>
    <path d="${ring}" stroke="${ink}" stroke-width="23"/>
    <path d="${ring}" stroke="#cee1df" stroke-width="18"/>
    <path d="${ring}" class="g-meter" pathLength="100" stroke="var(--accent)" stroke-width="18" stroke-dasharray="100 100"/>
    <path d="${arc(102)}" stroke="#ffffff" stroke-width="4" opacity=".52"/>
    <path d="${arc(89)}" stroke="#152f46" stroke-width="3" opacity=".16"/>
    <path d="M${polar(0,85)}L${polar(0,107)}M${polar(1,85)}L${polar(1,107)}" stroke="${ink}" stroke-width="2.5"/>
    <path d="${joins}" stroke="${ink}" stroke-width="2"/>
    <path d="${ticks}" stroke="#789898" stroke-width="1.8"/>
    <path d="${innerTicks}" stroke="${ink}" stroke-width="3.5"/>
  </g>
  ${glint(23,30,.95)}${glint(34,19,.56,'#83cbbc')}
  ${glint(208,19,.62,'#83cbbc')}${glint(219,31,1.05)}
  <g transform="translate(7.2 15) scale(.94)">${meadow()}</g>
  ${scaleLabel(0,28,182,45)}${scaleLabel(.25,18,60,30)}${scaleLabel(.5,120,11,46)}${scaleLabel(.75,222,60,30)}${scaleLabel(1,212,182,45)}
  <g class="g-pointer">
    <path fill="#375456" opacity=".18" transform="translate(2 3)" d="M120 39l7 79-7 6-7-6z"/>
    <path fill="#fc6556" stroke="#593f3a" stroke-width="2.6" stroke-linejoin="round" d="M120 39l7 75-7 10-7-10z"/>
    <path fill="#ffd997" d="M119 61l2 43h-5z"/>
    <path fill="#b63c37" d="M123 87l2 21h-3z"/>
  </g>
  <g ${pixels}>
    <path fill="#5da050" d="M101 148h7v-2h24v2h7v2h-7v1h-24v-1h-7z"/>
    <g class="g-pivot">
      <path fill="#86472b" d="M111 134h4v8h2v4h-10v-4h4zm14 0h4v8h4v4h-11v-4h3z"/>
      <path fill="#ff922e" d="M109 143h6v2h-6zm15 0h7v2h-7z"/>
      ${chick(120,123,1.16)}
      <g class="g-wing"><path fill="#754631" d="M101 123h7v3h3v7h-7v-3h-3z"/><path fill="#ffbd35" d="M103 125h4v2h2v4h-4v-3h-2z"/></g>
      <g transform="translate(240 0) scale(-1 1)"><g class="g-wing"><path fill="#754631" d="M101 123h7v3h3v7h-7v-3h-3z"/><path fill="#ffbd35" d="M103 125h4v2h2v4h-4v-3h-2z"/></g></g>
    </g>
  </g>
  ${readout(120,190,36,132)}`;
}

function digital(){
  return `<g ${pixels}>
    <g class="g-cloud">${cloud(25,32,.9)}${cloud(182,17,.8)}</g>
    ${glint(17,21,.8)}${glint(173,34,1.1)}
    <path fill="#a3c876" d="M12 184h20v-5h38v3h26v6h53v-4h38v-6h29v5h13v7h-17v5H22v-4H10z"/>
    <path fill="#6aab59" d="M21 189h17v-5h35v7h87v-5h51v3h9v3h-15v3H21z"/>
    ${spruce(23,181,1.16)}${spruce(215,182,1.04)}
    <path fill="#694131" d="M40 155h19v32H40zm141 0h19v32h-19z"/>
    <path fill="#be7747" d="M43 157h13v27H43zm141 0h13v27h-13z"/>
    <path fill="#e79b59" d="M44 168h4v16h-4zm141 0h4v16h-4z"/>
    ${chick(120,32,1.2)}
    <path fill="#613f36" d="M19 44h202v5h5v108h-5v5H19v-5h-5V49h5z"/>
    <path fill="#bd7448" d="M22 47h196v5h5v102h-5v5H22v-5h-5V52h5z"/>
    <path fill="#f3b95e" d="M22 47h196v5h5v97h-5v5H22v-5h-5V52h5z"/>
    <path fill="#ffe8a6" d="M22 47h196v4H22zM17 52h4v49h-4zM17 115h4v13h-4z"/>
    <path fill="#e1994a" d="M29 52h42v3H29zm61 2h16v2H90zm99 0h18v2h-18zM23 88h8v2h-8zm6 57h22v4H29zm118 3h32v3h-32zm62-43h12v4h-12z"/>
    <path fill="${ink}" d="M32 57h176v4h5v79h-5v4H32v-4h-5V61h5z"/>
    <path fill="#345365" d="M33 64h174v72H33z"/>
    <path fill="#456576" d="M34 64h44l-44 44zM88 64h10l-64 64v-9z"/>
    <path fill="#1b3748" d="M31 62h178v4H31zm0 4h4v70h-4z"/>
    <path class="g-gloss" fill="#bae2d7" opacity=".28" d="M151 67h12l-46 45h-12zm19 0h6l-46 45h-6z"/>
    <path fill="#bae2d7" d="M35 137h170v2H35z"/>
    <path fill="#db8d48" d="M106 42h10v5h-10zm18 0h10v5h-10z"/>
    <path fill="#ffe18a" d="M106 42h10v2h-10zm18 0h10v2h-10z"/>
    ${daisy(30,184)}${daisy(39,179,'#ff9e75')}
    ${daisy(201,182,'#ffca56')}${daisy(211,185)}
    <path fill="#193444" d="M44 119h152v12H44z"/>
    <path fill="#527684" d="M46 121h148v8H46z"/>
    <path class="g-meter" stroke="var(--accent)" stroke-width="8" pathLength="100" stroke-dasharray="100 100" d="M46 125h148"/>
    <path class="g-meter" stroke="#fff8c3" opacity=".52" stroke-width="2" pathLength="100" stroke-dasharray="100 100" d="M46 122h148"/>
    <path stroke="#193444" stroke-width="2" d="${list(14,i=>`M${55+i*10} 120v10`)}"/>
  </g>
  ${scaleLabel(0,82,180,42)}${scaleLabel(1,158,180,42)}
  ${readout(120,91,34,151)}`;
}

function tank(){
  // A straight-sided jar keeps the liquid height proportional to the reading.
  return `<g ${pixels}>
    <g class="g-cloud">${cloud(14,40,.78)}${cloud(180,18,.92)}</g>
    ${glint(40,21)}${glint(200,104,.85)}${glint(213,93,.56,'#62c7c3')}
    <path fill="#d4e9c8" d="M38 152h25v-5h107v3h30v7h-11v4H51v-4H38z"/>
    ${spruce(47,148,1.12)}${spruce(35,150,.7)}${spruce(188,151,.80)}
    <path fill="#a0cf63" d="M27 151h8v-4h18v-4h127v4h23v3h10v3h5v3H31v-2h-4z"/>
    <path fill="${ink}" d="M69 39h102v6h8v6h5v93h-5v7H61v-7h-5V51h5v-6h8z"/>
    <path fill="#a5ccd8" d="M72 41h96v7h8v6h5v87h-5v7H64v-7h-5V54h5v-6h8z"/>
    <path fill="#f5ffff" d="M71 45h98v5h6v6h3v83h-4v5H66v-5h-4V56h3v-6h6z"/>
    <path fill="#d8f3fa" d="M67 55h106v84H67z"/>
    <svg x="66" y="16" width="108" height="123" viewBox="0 0 108 123" overflow="hidden">
      <g class="g-liquid">
        <path fill="var(--accent)" d="M0 39h108v88H0z"/>
        <path fill="#ffffff" opacity=".33" d="M0 39h108v18H0zm0 18h36v6H0zm89 0h19v7H89z"/>
        <path fill="${ink}" opacity=".15" d="M0 103h25v7h32v-5h27v-6h24v27H0z"/>
        <path class="g-bubbles" fill="#fff" opacity=".65" d="M30 74h4v4h-4zM40 95h5v5h-5zm-4 10h2v2h-2zm41-35h4v4h-4zm6 17h6v6h-6z"/>
        <path fill="#fff" class="g-ripple" opacity=".66" d="M0 39h32v3h-9v2H6v-2H0zm85 2h23v3H89v2H77v-3h8z"/>
      </g>
    </svg>
    <path fill="${ink}" d="M64 39h112v7h-5v5H69v-5h-5z"/>
    <path fill="#96bac5" d="M67 41h106v3h-5v4H72v-4h-5z"/>
    <path fill="#fff" d="M71 41h98v3H71zM71 59h4v29h-4zm0 34h4v7h-4zm91 19h5v20h-5z" opacity=".84"/>
    <path fill="#45657a" d="${list(9,i=>`M174 ${55+10.5*i}h-${i%4===0?15:i%2===0?10:6}v2h${i%4===0?15:i%2===0?10:6}z`)}"/>
    <g class="g-liquid"><g class="g-float">
      ${chick(120,41,1.16)}
      <path fill="#ffffff" d="M89 55h13v-2h5v2h26v-2h5v2h13v2H89z"/>
    </g></g>
    ${daisy(50,148)}${daisy(190,147,'#ffb16b')}${daisy(201,145)}
  </g>
  ${scaleLabel(1,210,60,44)}${scaleLabel(0,211,138,39)}
  ${readout(120,188,34,190)}`;
}

// Small bitmap numerals remain legible without an external pixel font.
const digits={
  0:'011110/110011/110011/110011/110011/110011/011110',
  1:'00110/01110/00110/00110/00110/00110/11111',
  2:'011110/110011/000011/000110/011000/110000/111111',
  3:'111110/000011/000011/011110/000011/000011/111110',
  4:'000110/001110/011110/110110/111111/000110/000110',
  5:'111111/110000/110000/111110/000011/000011/111110',
  6:'011110/110000/110000/111110/110011/110011/011110',
  7:'111111/000011/000110/001100/011000/011000/011000',
  8:'011110/110011/110011/011110/110011/110011/011110',
  9:'011110/110011/110011/011111/000011/000011/011110',
  '-':'0000/0000/0000/1111/0000/0000/0000',
  '.':'00/00/00/00/00/11/11',
  ',':'00/00/00/00/00/11/01/10',
  '%':'1100001/1100011/0000110/0001100/0011000/0110011/1100011',
  '—':'00000/00000/00000/11111/00000/00000/00000'
};

function readout(x,y,h,width){
  return `<g transform="translate(${x} ${y})" class="g-read" data-height="${h}" data-width="${width}">
    <g class="g-number"><g class="g-bitmap" ${pixels}>
      <path class="g-relief" transform="translate(0 .48)"/><path class="g-digits"/>
    </g><text class="g-numeric" text-anchor="middle"></text><text class="g-unit"></text></g>
  </g>`;
}

function fittedText(el,text,x,y,room,height){
  el.textContent=text;
  const count=[...text].reduce((n,c)=>n+(c.charCodeAt(0)>255?1:.64),0);
  const size=Math.min(height,room/(count||1));
  el.setAttribute('font-size',size.toFixed(2));
  el.setAttribute('x',x);
  el.setAttribute('y',y+size*.34);
}

function drawValue(block,value,unit){
  const width=+block.dataset.width,cap=+block.dataset.height;
  const target=block.querySelector('.g-bitmap'),fallback=block.querySelector('.g-numeric');
  const unitEl=block.querySelector('.g-unit');
  const longUnit=unit.length>3,unitH=longUnit?12:16;
  const unitW=unit&&!longUnit?[...unit].reduce((w,c)=>w+(c.charCodeAt(0)>255?16:11),0)+6:0;
  const max=width-unitW,limit=longUnit?cap*.78:cap;
  const shift=longUnit?-6:0;
  let w=0,d='';
  for(const c of value){
    const pattern=digits[c]?.split('/');
    if(!pattern){w=Infinity;break;}
    pattern.forEach((row,y)=>{
      for(const m of row.matchAll(/1+/g))d+=`M${w+m.index} ${y}h${m[0].length}v1h-${m[0].length}z`;
    });
    w+=pattern[0].length+1;
  }
  w--;
  const scale=Math.min(limit/7,max/w);
  if(scale>=2){
    target.setAttribute('transform',`translate(${-(w*scale+unitW)/2} ${shift-3.5*scale}) scale(${scale})`);
    for(const path of target.children)path.setAttribute('d',d);
    fallback.textContent='';
    fittedText(unitEl,unit,longUnit?0:(w*scale-unitW)/2+7,longUnit?limit/2+5:shift+scale*3.3-unitH/2,longUnit?width:unitW-6,unitH);
    unitEl.setAttribute('text-anchor',longUnit?'middle':'start');
  }else{
    for(const path of target.children)path.removeAttribute('d');
    const n=Number(value.replaceAll(',',''));
    const short=value.length>13&&Number.isFinite(n)?n.toExponential(4):value;
    fittedText(fallback,short,0,shift-(unit&&!longUnit?6:0),width,limit*.92);
    fittedText(unitEl,unit,0,12,width,12);
    unitEl.setAttribute('text-anchor','middle');
  }
}

function minimal(){
  const track=arc(94),notches=list(21,i=>`M${polar(i/20,78)}L${polar(i/20,i%5===0?68:73)}`);
  return `<g fill="none" stroke-linecap="round">
    <path d="${track}" stroke="currentColor" stroke-width="17" opacity=".12"/>
    <path d="${track}" class="g-meter" pathLength="100" stroke="var(--accent)" stroke-width="17" stroke-dasharray="100 110"/>
    <path d="${notches}" stroke="currentColor" stroke-width="2.7" stroke-linecap="butt" opacity=".58"/>
    <g class="g-pointer"><circle cx="120" cy="28" r="10" fill="var(--accent)" stroke="var(--surface,#fffef5)" stroke-width="3"/>
      <circle cx="120" cy="28" r="3.6" fill="#ffffee"/></g>
  </g>
  ${readout(120,114,35,133)}
  ${scaleLabel(0,36,188,65)}${scaleLabel(1,204,188,65)}`;
}
const artwork={dial,digital,tank,minimal};
export function mountGauge(root,style){
  const button=document.createElement('button');
  button.type='button';
  button.className='gauge-face gauge-'+style;
  button.dataset.do='percent';
  button.innerHTML=`<svg viewBox="${style==='minimal'?'0 8 240 192':'0 -5 240 225'}" aria-hidden="true">${artwork[style]()}</svg>`;
  root.append(button);
  const labels=[...button.querySelectorAll('[data-scale]')];
  const block=button.querySelector('.g-read'),num=button.querySelector('.g-number');
  let lastText,lastScale,lastSurface,pop,settle,lastPct;
  return (name,a,n,unit,percent)=>{
    const surfaceKey=a.surface+'/'+a.titleColor;
    if(surfaceKey!==lastSurface){
      const rgb=(a.surface||'#fffef5').slice(1).match(/../g).map(h=>parseInt(h,16));
      const dark=rgb[0]*.299+rgb[1]*.587+rgb[2]*.114<148;
      root.classList.toggle('g-night',dark);
      root.classList.toggle('g-light-title',dark&&(!a.titleColor||a.titleColor==='#253d46'));
      lastSurface=surfaceKey;
    }
    const lo=a.auto?Math.min(0,n??0):a.min,hi=a.auto?Math.max(a.max,n??0,1):a.max;
    const valid=hi>lo&&Number.isFinite(n);
    const pct=valid?Math.max(0,Math.min(1,(n-lo)/(hi-lo))):0;
    const value=valid?n.toLocaleString('zh-CN',{minimumFractionDigits:a.digits,maximumFractionDigits:a.digits}):'—';
    const shown=percent&&valid?Math.round(pct*100)+'%':value;
    const suffix=percent||!valid?'':unit;
    const scaleKey=[lo,hi,percent].join('/');
    if(lastScale!==scaleKey){
      for(const label of labels){
        const t=+label.dataset.scale,x=(1-t)*lo+t*hi;
        let text=percent?String(t*100):rangeFormat.format(x);
        const space=+label.dataset.room;
        if(text.length>5&&t!==0&&t!==1)text='';
        else if(text.length>6)text=x.toExponential(1).replace('e+','e');
        label.setAttribute('font-size',Math.min(13,space/Math.max(.64*text.length,1)));
        label.textContent=text;
      }
      lastScale=scaleKey;
    }
    const textKey=shown+'/'+suffix;
    if(lastText!==textKey){
      drawValue(block,shown,suffix);
      if(lastText!=null){
        pop?.cancel();
        pop=num.animate([{transform:'translateY(2px) scale(.975)'},{transform:'translateY(-1px) scale(1.02)',offset:.55},{transform:'none'}],
          {duration:225,easing:'ease-out'});
      }
      lastText=textKey;
    }
    if(valid&&lastPct!=null&&lastPct!==pct&&style==='tank'){
      const direction=pct>lastPct?1:-1;
      settle?.cancel();
      settle=button.querySelector('.g-float').animate([
        {transform:'none'}, {transform:'translateY('+(direction*1.8)+'px) rotate('+(direction*4)+'deg)',offset:.36},
        {transform:'translateY('+(-direction*1.3)+'px) rotate('+(-direction*2.5)+'deg)',offset:.71},{transform:'none'}
      ],{duration:860,easing:'ease-out'});
    }
    lastPct=valid?pct:null;
    button.classList.toggle('g-empty',!valid);
    button.setAttribute('aria-label',name+' '+shown+suffix);
    button.setAttribute('aria-pressed',String(percent));
    button.ariaDescription=valid?`${value}${unit}（${Math.round(pct*100)}%）\n${lo} – ${hi}\n点击切换${percent?'数值':'百分比'}`:'暂无读数';
    button.style.setProperty('--sweep',angle(pct)+'deg');
    button.style.setProperty('--remain',String(100-pct*100));
    button.style.setProperty('--rise',84*(1-pct)+'px');
  };
}
