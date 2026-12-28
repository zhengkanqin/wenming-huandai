// Only for isolated databases created by test-service.
import {makeModule} from '../public/layout.js';
export async function sampleMessages(api,gw,instance,devices=[]){
  const sources=[],modules=[],channels=[];
  const values={
    dialogue:[{sender:'miner2',text:'东站的铁轨还够吗？'},{sender:'admin',text:'还差两组，铜锭也要一组。'},{sender:'miner2',text:'收到。发到东站仓库。'}],
    logistics:{address:'东站仓库',items:[{item:'minecraft:rail',count:128},{item:'minecraft:copper_ingot',count:64}]}
  };
  for(const [type,value] of Object.entries(values)){
    const name=type==='dialogue'?'调度室':'东站补给';
    const {channel:c}=await api('channels',{name,spaceId:'public',gateway:'public-gateway',binding:name,side:'back',access:'members',mappingType:type});
    sources.push(c);
    channels.push({id:c.id,version:c.version,side:c.side,name:c.binding,present:true,value:JSON.stringify(value),active:false,strength:0,revision:1});
    const m=makeModule(type,sources,[],modules);m.name=name;
    if(type==='logistics'){m.config.links[0].strength=13;m.config.links[0].setPower=true;}
    modules.push(m);
  }
  const hosts=structuredClone(devices);
  if(!hosts.length)hosts.push({side:'back',channels:[]});
  hosts.find(d=>d.side==='back').channels.push(...channels.map(c=>c.name));
  const sync=(data=[])=>gw('gateway/sync',{computer:0,instance,devices:hosts,channels:data});
  await sync(channels);
  async function place(){
    const version=(await api.snapshot()).controlPlane.channels.find(c=>c.id==='workshop').layoutVersion;
    await api('control/boards/workshop',{version,modules},'PUT');
  }
  return {place,sync,channels};
}
