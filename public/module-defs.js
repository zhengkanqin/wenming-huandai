// Each entry is a distinct, immutable module type. Families share binding and
// renderer code only. The catalog, editor and server use the same constraints.
const model=(family,name,size,min,options={})=>({family,name,size,min,...options});
export const modules={
  switch:model('switch','拟态拉杆',[3,3],[2,2],{face:'lever',ratio:[.6,1.6],max:[6,7]}),
  rocker:model('switch','俯视滑动开关',[4,3],[2,2],{face:'rocker',ratio:[.8,2],max:[7,5]}),
  analog:model('switch','模拟拉杆',[4,3],[3,2],{face:'analog',ratio:[1,3],max:[9,5]}),
  'analog-real':model('switch','拟物模拟拉杆',[4,3],[3,2],{face:'analog-real',ratio:[.85,2.8],max:[9,5]}),
  'analog-bank':model('switch','模拟拉杆组',[5,3],[3,2],{face:'analog-bank',multi:true}),
  compact:model('switch','简约开关',[3,2],[2,2],{face:'compact',ratio:[.85,2],max:[6,4]}),
  'switch-bank':model('switch','开关组',[4,3],[3,2],{face:'bank',multi:true}),
  key:model('button','立体键帽',[3,3],[2,2],{face:'keycap',solo:true,ratio:[.7,2],max:[6,6]}),
  arcade:model('button','俯视像素按钮',[3,3],[2,2],{face:'top',solo:true,ratio:[.65,1.6],max:[6,6]}),
  button:model('button','键帽按钮组',[4,3],[2,2],{face:'keycap'}),
  'top-group':model('button','俯视按钮组',[4,3],[2,2],{face:'top'}),
  stock:model('stock','物品存量',[5,3],[3,2]),
  gauge:model('gauge','指针仪表盘',[3,4],[3,3],{face:'dial',ratio:[.6,1.5],max:[7,8]}),
  minimal:model('gauge','简约仪表盘',[3,3],[2,2],{face:'minimal',ratio:[.75,2],max:[7,6]}),
  digital:model('gauge','数字仪表盘',[4,4],[3,3],{face:'digital',ratio:[.65,1.6],max:[7,8]}),
  tank:model('gauge','液位计',[3,4],[3,3],{face:'tank',ratio:[.55,1.35],max:[6,8]}),
  trend:model('trend','趋势图',[6,4],[4,3],{ratio:[.65,3.5]}),
  map:model('map','地图',[12,9],[4,4]),
  bar:model('bar','柱状图',[5,4],[3,3],{face:'bars'}),
  line:model('bar','折线图',[5,4],[3,3],{face:'line',ratio:[.7,3.5]}),
  pie:model('bar','饼图',[5,4],[3,3],{face:'pie',ratio:[.6,2.2]}),
  donut:model('bar','环形图',[5,4],[3,3],{face:'donut',ratio:[.6,2.2]}),
  voronoi:model('bar','泰森多边形图',[5,4],[3,3],{face:'voronoi',ratio:[.6,2.2]}),
  logistics:model('logistics','物流订单',[6,5],[4,4]),
  text:model('text','木质告示牌',[6,2],[3,2],{face:'sign'}),
  card:model('text','信息卡片',[5,3],[3,2],{face:'card'}),
  ticker:model('text','滚动字幕',[7,2],[3,2],{face:'ticker',ratio:[1.5,6],max:[12,4]}),
  paper:model('text','便签纸',[4,4],[3,2],{face:'paper'}),
  terminal:model('text','终端显示屏',[5,3],[3,2],{face:'terminal'}),
  divider:model('divider','分割线',[12,1],[12,1],{max:[12,1]}),
  dialogue:model('dialogue','信道对话',[6,5],[4,4])
};
export const shareTypes=new Set(['pie','donut','voronoi']);
export const analogTypes=new Set(['analog','analog-real','analog-bank']);
export const isAnalogType=type=>analogTypes.has(type);
export const legends={side:'常驻图例',hover:'悬浮显示',inside:'图内标注',none:'不显示'};
// Extra grid models never enter the normal catalog or the module API.
export const homeModels={
  'home-gallery':{family:'home',min:[3,2],size:[8,6],name:'图册'},
  'home-progress':{family:'home',min:[3,2],size:[4,5],name:'进度'},
  'home-activity':{family:'home',min:[3,2],size:[4,5],name:'动态'},
  'home-signal':{family:'home',min:[3,2],size:[4,4],name:'信道模块'}
};
export const gridModels={...modules,...homeModels};
// A reference is governed by the actual module it points to.
export const placeableModels=Object.fromEntries(Object.entries(gridModels).filter(([type])=>type!=='home-signal'));
export const family=type=>gridModels[type].family;
export const single=new Set(Object.keys(modules).filter(k=>modules[k].solo||
  !modules[k].multi&&['switch','gauge','text','dialogue','logistics'].includes(family(k))));
export const categories={
  all:'全部',controls:'开关与按钮',meters:'存量与仪表',charts:'图表',notices:'文字与分区',tools:'通信与地图'
};
export const category=type=>({switch:'controls',button:'controls',stock:'meters',gauge:'meters',bar:'charts',trend:'charts',
  text:'notices',divider:'notices',dialogue:'tools',logistics:'tools',map:'tools'}[family(type)]);
