// Synthetic fixtures, loaded only by the test runner.
export const roles = Object.freeze({
  Demo001:'制造组', rio:'值班长', miner2:'农场组', noah:'成员',
  builder2:'运输组', builder04:'成员', ivy:'林场组'
});
export const demoAdmin='rio';
export const seedGatewayIds=gid=>[gid(),...Object.keys(roles).map(gid)];
export const defaultXaeroRoot='xaero/world-map';
export const seedBinding=id=>({'public:factory-rx':'rx:factory','public:notice-rx':'rx:notice',
    'public:production':'pub:production','private:industrial':'own:industrial',
    'private:builder04':'own:builder04'})[id] || id;

export async function seedData({live,owners,hashPassword,channel,ids,transaction,put}){
  const now = Date.now();
  const users = [];
  for (const name of owners) {
    const user = {id:name, name, role:roles[name], password:await hashPassword('fixture-pass-42'),
      initial:false, prefs:{favorites:[],dense:false,live:true,showLayers:true,shortcuts:[],hiddenLayers:[],profile:{name}}};
    users.push(user);
  }
  const rows = [
    channel('public:notice','全服公告','text','欢迎来到文明环带服务器','members'),
    channel('public:factory','工厂总开关','boolean',false),
    channel('public:iron','铁锭库存','number',384,'read',null,{unit:'个'}),
    channel('public:station','中央站台','text','待命','read'),
    channel('public:plan','线路规划','map','{"points":[{"x":-46,"y":68,"z":310,"name":"中央站台"}],"lines":[[[-192,68,98],[-192,68,244],[-46,68,310],[168,68,310],[235,68,210]]]}','members',null,{color:'#de8d24'}),
    channel('private:industrial','工业生产队列','text','压钢 12 组','members','Demo001'),
    ...owners.slice(1).map((owner,i)=>channel('private:'+owner,
      ['市政备忘','农场清单','个人收件箱','调度备忘','个人收件箱','林场清单'][i],
      'text',['今日巡查中央站台','小麦 6 组','待命','中央站 → 港区','待命','橡木 8 组'][i],'members',owner)),
    ...(!live ? [
      channel('public:notice-rx','公告接收端','text',null,'read'),
      channel('public:factory-rx','工厂接收端','boolean',null,'read'),
      channel('public:production','生产指令','text','脉冲投料，每次 1 个铁锭','selected',null,{writers:['Demo001'],defaultAction:'pulse'})
    ]:[])
  ];
  const projects = [{id:'project-rail',name:'中央铁路扩建',owner:'rio',status:'active',
    description:'站台、物流和票务联动的第一期工程',updatedAt:now,tasks:[
      {id:'task-1',title:'确认中央站台坐标',assignee:'builder2',status:'doing',progress:70,note:'已完成两处站台测量',due:'2026-12-28',updatedAt:now},
      {id:'task-2',title:'配置列车公告信道',assignee:'Demo001',status:'todo',progress:0,note:'',due:'2026-12-30',updatedAt:now},
      {id:'task-3',title:'准备农业货运清单',assignee:'miner2',status:'done',progress:100,note:'小麦、甘蔗和胡萝卜已登记',due:'2026-12-24',updatedAt:now}
    ]}];
  transaction(() => {
    for (const u of users) put('user',u);
    for (const row of rows) {
      if (live) { row.value = null; row.present = false; }
      put('channel',row);
    }
    for (const id of ids) put('gateway',{id,seen:0,devices:[],computer:null});
    if (!live) for (const p of projects) {
      for (const t of p.tasks) {t.history = [];t.version=1;}
      put('project',{...p, version:1});
    }
    put('map',{id:'map-central',name:'中央城区',uploadedBy:'rio',updatedAt:now,tiles:[],pins:[],version:1});
    put('meta',{id:'system',version:'0.4.0',name:'文明环带',server:'文明环带',demo:!live,protocol:3,createdAt:now});
  });
}

export function demo(rows,{put,gid,staticModule,initialLink,colors,store}){
  const workshop={id:'workshop',ownerClassId:gid(),visibility:'public',owner:'rio',name:'工厂车间',createdAt:Date.now(),layoutVersion:1};
  put('channel_space',workshop);
  const getRows=ids=>ids.map(k=>rows.get('public:'+k)).filter(Boolean);
  const locations=getRows(['iron','feed','plates']);
  const devices=getRows(['factory']),texts=getRows(['notice']),pulse=getRows(['production']);
  const add=(type,name,rs,x,y,w,h,config={})=>{
    if(!rs.length)return;
    const m=staticModule(type,name,rs,{x,y,w,h},'module-workshop-'+type,config);
    const links=m.config.links;
    if(type==='stock')for(const l of links){
      l.item=l.channel==='public:plates'?'create:iron_sheet':'minecraft:iron_ingot';
      l.label=rows.get(l.channel).name;
    }
    if(type==='button'){
      links[0].action='pulse';links[0].item='minecraft:iron_ingot';links[0].label='投料一次';links[0].color=colors[2];links[0].height=56;
      if(devices[0])for(const [label,value,c] of [['开机','true',0],['停机','false',3]]){
        links.push({...initialLink(type,devices[0]),label,value,action:'write',strength:c?0:15,color:colors[c],width:6,height:48});
      }
    }
    store(workshop,m);
  };
  add('stock','仓储清单',locations,0,0,5,3);
  add('switch','工厂总开关',devices,5,0,3,3);
  add('button','生产控制',pulse,8,0,4,3);
  add('bar','库存对比',locations,0,3,4,4,{accent:colors[1]});
  add('gauge','投料器余量',getRows([rows.has('public:feed')?'feed':'iron']),4,3,3,4,
    {min:0,max:rows.has('public:feed')?64:576,auto:false,accent:colors[2]});
  add('trend','存量变化',locations.slice(0,2),7,3,5,4);
  add('text','全服公告',texts,0,7,12,2,{font:22,accent:'#543f27'});
}
