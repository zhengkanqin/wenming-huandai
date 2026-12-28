// Small original landscapes for project covers, badges and the theme picker.
export const themes={rail:'铁路',town:'城镇',harbor:'港口',field:'农田',mill:'工厂'};
export function themeOf(p){
  if(Object.hasOwn(themes,p.theme))return p.theme;
  if(/铁|路|站|车/.test(p.name))return 'rail';
  if(/港|水|码头/.test(p.name))return 'harbor';
  if(/林|农|田/.test(p.name))return 'field';
  if(/工厂|生产|机械/.test(p.name))return 'mill';
  return Object.keys(themes)[[...p.id].reduce((n,x)=>(n*31+x.charCodeAt(0))%101,0)%5];
}
const rect=(x,y,w,h,c)=>`<path fill="#${c}" d="M${x} ${y}h${w}v${h}h-${w}z"/>`;
const tile=(color,d,cls='')=>`<path fill="#${color}" class="${cls}" d="${d}"/>`;
const at=(x,y,s,html,cls='')=>`<g transform="translate(${x} ${y}) scale(${s})"><g class="${cls}">${html}</g></g>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const trunk=rect(-1,-6,2,7,'664432');
const tree=trunk+tile('30705d','M-3 -14h2v-4h2v4h2v4h2v7H2v2H-4v-2h-2v-7h3z')+tile('619c53','M-4 -9h2v-5h2v-3h1v7h2v4H0v2h-4z')+tile('a4ca61','M-4 -8h2v2h-2zM-2 -13h2v3h-2z');
const cloud=tile('fffde9','M0 5h4V3h5V0h9v3h5v2h5v3H0z')+rect(4,8,19,1,'c9ebe7');
function building(w,h,roof='bf6546',wall='ffdd9a'){
  return rect(0,-h,w,h,'654938')+rect(1,1-h,w-2,h-2,wall)+rect(1,-3,w-2,2,'da985f')+
   rect(w-4,1-h,3,h-2,'c78449')+rect(1,1-h,w-2,2,'ce884a')+
   repeat(Math.floor((w-2)/6),i=>rect(3+6*i,4-h,3,4,'694330')+rect(3+6*i,4-h,2,3,'92cdcf')+rect(3+6*i,4-h,1,1,'fffbe0'))+
   repeat(5,i=>rect(i-2,-h-i*2,w+4-2*i,2,'613f34')+rect(i-1,-h-i*2,w+2-2*i,2,roof)+rect(i-1,-h-i*2,2,2,'ffaf5a'))+
   rect(3,-h-9,w-6,1,'633f31')+rect(3,-h-8,w-6,1,'ffbe6d');
}
const rail=repeat(6,i=>rect(13+32*i,48,5,16,'604639')+rect(14+32*i,48,2,16,'b8804c')+at(15+32*i,48,1,
 tile('724c36','M0 1h4v3h4v3h4v3h4V7h4V4h4V1h4v4h-4v3h-4v3h-4v3h-4v-3H8V8H4V5H0z'))) +
 rect(-4,45,198,5,'543c32')+rect(-4,46,198,2,'ab7044')+repeat(40,i=>rect(i*5,46,3,1,'f1b961'))+
 at(0,0,1,repeat(3,i=>at(19+i*29,0,1,rect(0,32,27,11,'433835')+rect(1,33,25,8,'cb5942')+rect(1,34,25,3,'f7c772')+
  repeat(4,n=>rect(3+6*n,34,4,4,'573c34')+rect(3+6*n,34,3,3,'86c5d5')+rect(3+6*n,34,2,1,'fcffff'))+
  rect(0,31,27,2,'555763')+rect(1,30,25,1,'f6dbb7')+rect(1,40,25,1,'f79653')+rect(22,42,4,3,'302d33')+rect(2,42,4,3,'302d33')))+
  tile('383740','M104 41h5V29h15v3h13v-6h5v6h4v5h3v4h3v3h-48z')+rect(110,29,13,12,'d05b43')+
  rect(112,31,8,6,'483533')+rect(113,32,6,4,'b3e0e5')+rect(108,27,17,2,'554239')+
  rect(124,33,21,7,'326665')+rect(124,34,21,2,'599587')+rect(128,33,2,7,'e9ac53')+rect(141,33,2,7,'e9ac53')+
  rect(136,25,7,2,'534639')+rect(109,40,40,2,'db6142')+rect(145,36,3,2,'fffaa0')+
  repeat(4,i=>rect(111+i*9,40,6,5,'393339')+rect(112+i*9,41,4,3,'a7856a')+rect(113+i*9,42,2,2,'e5bf76'))+
  at(133,21,1,tile('fff3d7','M4 2h4v3H4zM-6 -3h8v5h-8zM-13 -8h8v5h-8zM-24 -10h10v5h-10z'),'oa-smoke'),'oa-engine');
const mill=repeat(3,i=>at(68+i*20,18+i*4,1,rect(-1,-2,10,4,'52423a')+rect(0,2,8,24,'964c37')+rect(1,2,4,24,'e9884d')+rect(0,7,8,4,'ffe0a4')+rect(0,15,8,4,'ffe0a4')+at(0,-3,.55,cloud,'oa-smoke')))+
 at(38,54,1,building(28,13))+at(95,53,1,building(44,15,'597787','ce7d4a'))+
 rect(59,31,47,23,'654237')+rect(60,32,45,20,'ce7241')+rect(58,31,49,3,'514338')+rect(59,31,47,1,'ffdc80')+
 repeat(7,i=>rect(62+i*6,36,5,7,'7c4333')+rect(62+i*6,36,4,6,'ffe889')+rect(62+i*6,40,4,1,'e49a50'))+
 rect(75,45,15,9,'51392e')+rect(76,46,13,7,'89745a')+rect(76,48,13,1,'44352d')+rect(76,51,13,1,'44352d');
const town=repeat(5,i=>at(24+i*27,54,1,building(25,i%2?20:13,i%2?'487784':'bd5741')))+
 at(72,53,1,building(32,23,'428071'))+at(79,49,1,building(18,31))+
 rect(87,3,1,7,'4b4a3c')+rect(88,3,9,4,'df5141')+rect(83,21,10,10,'8d6340')+rect(84,22,8,8,'ffefbf')+
 tile('4a4746','M87 23h2v3h2v1h-4zM84 43h8v11h-8z')+rect(87,43,1,10,'bf9149');
const harbor=rect(25,47,68,4,'5c4234')+rect(26,47,66,2,'dda251')+repeat(5,i=>rect(30+i*12,51,4,9,'75503d'))+
 rect(54,21,11,26,'6d4b37')+rect(55,21,6,26,'fab748')+rect(55,38,6,2,'af692a')+rect(55,31,6,2,'af692a')+
 rect(56,10,5,11,'805531')+rect(33,17,79,6,'754c30')+rect(34,18,77,4,'ffb943')+
 repeat(13,i=>rect(34+i*6,19,2,2,'b3612e'))+rect(46,22,19,10,'774329')+rect(47,23,17,8,'ffa844')+rect(48,24,9,5,'365669')+rect(96,23,1,12,'604b37')+
 rect(90,34,13,6,'d5573a')+rect(91,35,10,1,'ffa466')+rect(117,34,9,17,'573d30')+rect(112,39,19,11,'fff0c5')+
 rect(112,41,19,3,'477683')+rect(80,45,31,6,'cd6843')+tile('363b4b','M71 49h69v4h-5v3h-6v2H78v-3h-4v-3h-3z')+rect(74,50,63,2,'db4933')+rect(82,58,45,1,'c5f4e8');
const field=repeat(6,i=>rect(0,44+i*4,180,2,i%2?'c49936':'e9cf61'))+
 at(45,51,1,building(30,13))+at(99,53,1,building(22,22))+
 rect(106,45,7,8,'70533a')+at(110,31,1,
 repeat(4,i=>`<g transform="rotate(${i*90})">${rect(-1,-20,2,21,'62432c')+rect(0,-19,6,11,'8c5933')+rect(1,-18,4,9,'fff4ce')+rect(1,-14,4,1,'d6ab68')}</g>`)+rect(-2,-2,5,5,'68492f')+rect(-1,-1,3,3,'ffda68'),'oa-wind');
const foreground={rail,mill,town,harbor,field};
const colors={rail:['83c9ef','abcfe0','6eabaf','368c87'],mill:['ffbc78','ecad78','bf8270','95765a'],field:['8adac8','b5ddab','80ba85','528d60'],town:['9fb9e4','b8bdd4','7f9eb2','4d8884'],harbor:['7fcde8','bfe2de','7db9bb','498d99']};
export function landscape(key='rail'){
  const [sky,c1,c2,c3]=colors[key]||colors.rail;
  const water=['rail','harbor'].includes(key);
  return `<svg class="oa-land" aria-hidden="true" viewBox="0 0 176 64" preserveAspectRatio="xMidYMid slice" shape-rendering="crispEdges">
  ${rect(0,0,176,64,sky)+rect(0,24,176,23,c1)+rect(0,36,176,12,'ffedbf')}
  ${tile('ffedac','M134 9h9v2h2v10h-2v2h-9v-2h-2V11h2z')+at(22,8,1,cloud)+at(145,16,.85,cloud)+at(68,16,.6,cloud)}
  ${tile(c2,'M0 19h10v3h6v3h8v4h9v4h6v4h12v5h34v-8h8v-4h6v-4h9v4h11v2h10v5h9v-5h8v-5h9v-3h8v-6h13v42H0z')}
  ${tile(c3,'M0 31h13v5h18v4h16v2h20v-4h11v-3h8v3h11v5h16v-6h10v4h17v-4h9v-4h14v-8h13v39H0z')}
  ${rect(0,44,176,20,water?'58a3bf':'89b752')+rect(0,44,176,2,water?'a3dacc':'c5d669')+
    repeat(18,i=>rect(i*29%175,46+(i*5)%17,i%5+2,1,water?'8dd3d8':'c7dd6f'))+
    at(15,48,1.2,tree)+at(25,47,.8,tree)+at(157,49,1.05,tree)+foreground[key]+
    at(4,62,1.8,tree)+at(13,66,1,tree)+at(172,62,1.6,tree)+at(161,65,1,tree)+
    tile('416e4c','M0 58h12v3h9v3H0zM152 64v-3h13v-3h11v6z')}</svg>`;
}
