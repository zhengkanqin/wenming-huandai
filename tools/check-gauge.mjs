import assert from 'node:assert/strict';

// Mount an isolated instrument on the UI test server. The sample never has a
// network transport and cannot change the account's actual board or gateway.
export async function checkGauge(page){
  const result=await page.evaluate(async()=>{
    const {widget}=await import('/widgets.js'),{makeModule}=await import('/layout.js'),{paintMaterial}=await import('/material.js');
    const node=document.createElement('article'),root=document.createElement('div');
    node.className='module';root.className='face';
    node.style.cssText='position:fixed;left:0;top:0;width:340px;height:330px;pointer-events:none';
    node.append(root);document.body.append(node);
    const c={id:'test-gauge',gateway:'mock',name:'投料器',type:'number',enabled:true,present:true,value:29,unit:'个',canWrite:true};
    const m=makeModule('gauge',[c]);
    const sends=[];
    const ctx={sources:new Map([[c.id,c]]),s:{gateways:[],maps:[]},host(){},online:()=>true,executing:()=>false,waiting:()=>false,send:(c,op,data)=>{sends.push([op,data.value])}};
    const g=widget(ctx,root),frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const paint=()=>{paintMaterial(node,m);g.refresh(m,false,null,1)};
    const get=selector=>root.querySelector(selector);
    const face=()=>get('.gauge-face'),read=()=>face().ariaLabel;
    const failures=[];
    function expect(test,label){if(!test)failures.push(label)}
    try{
      Object.assign(m.config,{min:0,max:64,auto:false});
      for(const [style,moving] of [['dial','.g-pointer'],['digital','.g-meter'],['tank','.g-liquid']]){
        c.value=29;m.type=style==='dial'?'gauge':style;paint();
        const b=face(),part=get(moving);
        expect(part&&read().endsWith('29个'),style+' initial');
        expect(getComputedStyle(get('.face-head')).backgroundColor==='rgba(0, 0, 0, 0)'&&getComputedStyle(root).borderTopWidth==='1px','plain original frame');
        b.click();expect(read().endsWith('45%'),style+' percent');
        expect(get('[data-scale="1"]').textContent==='100',style+' percent scale');
        b.click();expect(get('[data-scale="1"]').textContent==='64',style+' units');
        await frame();c.value=64;paint();await frame();
        expect(part===get(moving)&&face()===b&&read().endsWith('64个'),style+' retained artwork');
        if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
          expect(part.getAnimations().length>0,style+' transition');
        for(const n of [0,12,60,1,32]){c.value=n;paint()}
        expect(b.style.getPropertyValue('--remain')==='50'&&b.style.getPropertyValue('--rise')==='42px'&&b.style.getPropertyValue('--sweep')==='0deg',style+' midscale');
        c.present=false;paint();expect(face().classList.contains('g-empty')&&read().endsWith('—'),style+' no stale value');
        c.present=true;paint();
        for(const [w,h] of [[162,224],[275,337],[390,243],[572,507]]){
          node.style.width=w+'px';node.style.height=h+'px';
          const bounds=b.getBoundingClientRect();
          const visible=[...b.querySelectorAll('.g-read,.g-scale')].every(el=>{
            const box=el.getBoundingClientRect();
            return box.left>=bounds.left-1&&box.right<=bounds.right+1&&box.top>=bounds.top-1&&box.bottom<=bounds.bottom+1;
          });
          expect(visible&&root.scrollWidth<=root.clientWidth+1&&root.scrollHeight<=root.clientHeight+1,style+' '+w+' layout');
        }
      }
      Object.assign(m.config,{gaugeStyle:'dial',min:-10,max:10,digits:2,surface:'#1d344e'});
      c.value=-2.5;paint();
      expect(read().endsWith('-2.50个')&&root.classList.contains('g-night'),'signed values and dark surface');
      expect(!sends.length,'toggling a reading must never send');
      get('[data-do=gauge-edit]').click();const input=get('input');input.value='2.75';
      c.value=8;paint();expect(get('input')===input&&input.value==='2.75','preserve numeric input across updates');
      get('form').requestSubmit();await frame();expect(!!face(),'return from edit');
      c.canWrite=false;paint();expect(!get('[data-do=gauge-edit]'),'permission');
      c.error=true;paint();expect(face().disabled&&get('.locked'),'lock');
      c.error=false;paint();expect(!face().disabled&&!get('.locked'),'recover');
      return {failures,sends};
    }finally{g.destroy();node.remove()}
  });
  assert.deepEqual(result.failures,[]);
  assert.deepEqual(result.sends,[['write',2.75]]);
}
