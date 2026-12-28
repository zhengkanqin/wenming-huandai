import assert from 'node:assert/strict';

// The controls under test use a stub transport. No commands reach the game.
export async function checkSwitch(page){
  const failures=await page.evaluate(async()=>{
    const {widget}=await import('/widgets.js'),{makeModule}=await import('/layout.js'),{paintMaterial}=await import('/material.js');
    const node=document.createElement('article'),root=document.createElement('div');
    node.className='module';root.className='face';node.append(root);
    node.style.cssText='position:fixed;left:0;top:0;width:270px;height:250px;pointer-events:none';
    document.body.append(node);
    const c={id:'test-switch',name:'总开关',type:'boolean',value:false,active:false,present:true,enabled:true,canWrite:true};
    const m=makeModule('switch',[c]),link=m.config.links[0],calls=[],failures=[];
    let pending=false,blocked=false,online=true;
    const ctx={sources:new Map([[c.id,c]]),s:{gateways:[],maps:[]},host(){},online:()=>online,
      executing:()=>pending,waiting:()=>pending||blocked,send:(_,action,payload)=>{calls.push([action,payload]);pending=true;paint()}};
    const view=widget(ctx,root),paint=()=>{paintMaterial(node,m);view.refresh(m,false,null,0)};
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const get=selector=>root.querySelector(selector),check=(v,message)=>{if(!v)failures.push(m.type+' '+message)};
    try{
      for(const [style,part] of [['lever','.sw-arm'],['rocker','.sw-slider']]){
        pending=false;online=true;blocked=false;c.canWrite=true;c.enabled=true;
        link.action='write';link.strength=9;c.active=false;c.value=false;m.type=style==='rocker'?'rocker':'switch';
        paint();await frame();
        const key=get('[role=switch]'),arm=get(part);
        check(key&&!key.disabled&&key.ariaChecked==='false'&&arm,'initial');
        check(getComputedStyle(root).borderTopWidth==='1px'&&getComputedStyle(get('.face-head')).backgroundColor==='rgba(0, 0, 0, 0)','light frame');
        key.click();const count=calls.length;
        check(calls.at(-1)[0]==='write'&&calls.at(-1)[1].strength===9&&calls.at(-1)[1].value===true,'write on');
        key.click();check(key.disabled&&key.ariaBusy==='true'&&key.ariaChecked==='false'&&calls.length===count,'pending must not switch or resend');
        c.value=true;pending=false;paint();await frame();
        check(arm===get(part)&&key===get('[role=switch]')&&key.ariaChecked==='true'&&!key.disabled,'report retains moving part');
        if(!matchMedia('(prefers-reduced-motion:reduce)').matches)check(arm.getAnimations().length>0,'travel animation');
        blocked=true;paint();key.click();check(key.disabled&&key.ariaBusy==='false'&&calls.length===count,'other control has lock');
        blocked=false;paint();key.click();check(calls.at(-1)[1].value===false&&calls.at(-1)[1].strength===0,'write off');
        pending=false;link.action='signal';paint();
        check(key.ariaChecked==='false','signal follows active, not value');key.click();
        check(calls.at(-1)[0]==='signal'&&calls.at(-1)[1].strength===9&&!('value' in calls.at(-1)[1]),'signal on');
        c.active=true;pending=false;paint();key.click();check(calls.at(-1)[1].strength===0,'signal off');
        pending=false;c.canWrite=false;paint();check(key.disabled,'permission');c.canWrite=true;
        link.label='控制区一号开关'.repeat(4);
        for(const [w,h] of [[144,143],[174,246],[276,248],[501,352]]){
          node.style.width=w+'px';node.style.height=h+'px';paint();
          const box=root.getBoundingClientRect(),art=get('svg').getBoundingClientRect();
          check(art.height>26&&art.width>60&&art.bottom<box.bottom&&art.top>box.top&&root.scrollWidth<=root.clientWidth+1,'fit '+w);
        }
        online=false;paint();check(get('[role=switch]').disabled&&get('.offline')&&!get('.toggle-status').offsetWidth,'offline');
        c.enabled=false;paint();check(get('[role=switch]').disabled&&get('.locked')&&!get('.toggle-status').offsetWidth,'locked');
      }
    }finally{view.destroy();node.remove()}
    return failures;
  });
  assert.deepEqual(failures,[]);
}

export async function checkKeys(page){
  const failures=await page.evaluate(async()=>{
    const {widget}=await import('/widgets.js'),{makeModule}=await import('/layout.js'),{paintMaterial}=await import('/material.js');
    const node=document.createElement('article'),root=document.createElement('div');
    node.className='module';root.className='face';node.append(root);
    node.style.cssText='position:fixed;left:0;top:0;width:373px;height:248px;pointer-events:none';
    document.body.append(node);
    const c={id:'test-keys',name:'车间',type:'boolean',value:false,active:false,present:true,enabled:true,canWrite:true};
    const pulse={...c,id:'test-pulse',name:'投料器',type:'number',defaultAction:'pulse',active:true};
    const m=makeModule('button',[pulse,c]),link=m.config.links[0],calls=[],failures=[];
    const links=[
      {...link,action:'pulse',label:'投料一次',width:12,height:56,color:'#cd751d',ticks:16,strength:11},
      {...link,channel:c.id,action:'write',value:'true',label:'开机',width:6,height:48,color:'#287c66'},
      {...link,channel:c.id,action:'write',value:'false',label:'停机',width:6,height:48,color:'#b74738'}
    ];
    let pending=null,online=true;
    const ctx={sources:new Map([[c.id,c],[pulse.id,pulse]]),s:{gateways:[],maps:[]},host(){},online:()=>online,
      executing:(_,module,i)=>pending===i,waiting:id=>pending!=null&&links[pending].channel===id,
      send:(target,action,data,module,i)=>{calls.push({id:target.id,action,data,i});pending=i;paint()}};
    const view=widget(ctx,root),paint=()=>{paintMaterial(node,m);view.refresh(m,false,null,0)};
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const get=selector=>root.querySelector(selector),check=(v,message)=>{if(!v)failures.push(m.type+' '+message)};
    try{
      for(const [style,cls] of [['keycap','.keycap'],['top','.top-button']]){
        online=true;pending=null;c.enabled=true;c.canWrite=true;c.value=false;pulse.active=true;m.type=style==='top'?'top-group':'button';
        m.config.links=links;node.style.width='373px';node.style.height='248px';paint();await frame();
        const keys=[...root.querySelectorAll(cls)], [feed,start,stop]=keys,seat=start.querySelector('.key-seat'),cap=start.querySelector('.key-press');
        check(keys.length===3&&!feed.hasAttribute('title')&&feed.ariaDescription.includes('16 刻')&&stop.ariaLabel==='停机','accessible descriptions');
        check(start.offsetTop===stop.offsetTop&&start.offsetHeight===48&&feed.offsetHeight===56&&feed.offsetWidth>start.offsetWidth*2,'grid');
        check(getComputedStyle(root).borderTopWidth==='1px'&&getComputedStyle(get('.face-head')).backgroundColor==='rgba(0, 0, 0, 0)','plain frame');
        const seatY=seat.getBoundingClientRect().y,capY=cap.getBoundingClientRect().y;
        start.click();
        await Promise.all(cap.getAnimations().map(a=>a.finished));
        await frame();
        const after=calls.length;
        stop.click();start.click();
        check(calls.length===after&&calls.at(-1).id===c.id&&calls.at(-1).data.value==='true'&&calls.at(-1).i===1,'targeted write');
        check(start.ariaBusy==='true'&&stop.ariaBusy==='false'&&stop.disabled&&stop.classList.contains('interlocked')&&!feed.disabled,'shared channel lock');
        check(seat.getBoundingClientRect().y===seatY&&cap.getBoundingClientRect().y>capY,'fixed seat');
        pending=null;c.value=true;paint();check(start===root.querySelectorAll(cls)[1]&&start.ariaBusy==='false'&&!stop.disabled,'ack preserves keys');
        feed.click();
        check(calls.at(-1).data.ticks===16&&calls.at(-1).data.strength===11&&calls.at(-1).action==='pulse'&&!stop.disabled&&!start.disabled,'separate pulse');
        pending=null;paint();
        for(const [w,h] of [[144,246],[178,246],[373,248],[580,350]]){
          node.style.width=w+'px';node.style.height=h+'px';
          check(start.offsetTop===stop.offsetTop&&get('.keys-outer').scrollWidth<=get('.keys-outer').clientWidth+1,w+' grid fit');
          check([...root.querySelectorAll('.key-text')].every(t=>t.scrollHeight<=t.clientHeight+1&&t.scrollWidth<=t.clientWidth+1),w+' labels fit');
        }
        c.canWrite=false;paint();check(start.disabled&&!feed.disabled&&!start.classList.contains('interlocked'),'read only');
        c.canWrite=true;
        m.config.links=[{...links[0],action:'toggle',strength:8,label:'切换',fontSize:20,labelColor:'#090512',align:'left',hint:'测试'}];paint();
        const flip=get(cls);flip.click();
        check(calls.at(-1).action==='signal'&&calls.at(-1).data.strength===0&&!flip.hasAttribute('title')&&flip.ariaDescription==='测试'&&getComputedStyle(get('.key-text')).color==='rgb(9, 5, 18)','signal toggle and style');
        pending=null;paint();pulse.active=false;paint();get(cls).click();check(calls.at(-1).data.strength===8,'toggle latest value');
        pending=null;node.style.width='235px';node.style.height='151px';
        m.config.links=Array.from({length:8},(_,i)=>({...links[0],label:'控制 '+i}));paint();
        const scroll=get('.keys-outer');scroll.scrollTop=110;const y=scroll.scrollTop;
        pending=0;paint();check(y>0&&get('.keys-outer')===scroll&&scroll.scrollTop===y,'scroll position');
        pending=null;online=false;paint();check(get(cls).disabled&&get('.offline'),'offline');
        c.enabled=false;m.config.links=links;paint();check(get('.locked')&&!get('[data-do=push]:enabled'),'lock');
      }
    }finally{view.destroy();node.remove()}
    return failures;
  });
  assert.deepEqual(failures,[]);
}
