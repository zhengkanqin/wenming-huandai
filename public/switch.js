// Both switches keep their moving parts mounted between channel reports.
// The command state is independent of the last value reported by the host.
const leverArt=`<svg viewBox="0 0 168 132" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="#264b5b" opacity=".15" d="M25 116h118v4h11v6h-11v3H25v-3H14v-6h11z"/>
  <g fill="#263e54">
    <path d="M29 109h24v15H29zm86 0h24v15h-24z"/>
    <path d="M32 67h104v5h6v7h5v9h5v23h-5v6h-6v3H27v-3h-6v-6h-5V88h5v-9h5v-7h6z"/>
  </g>
  <path fill="var(--rim)" d="M20 92h128v17h-5v5H25v-5h-5z"/>
  <path fill="var(--panel-tone)" d="M20 94h128v12h-5v4H25v-4h-5z"/>
  <path fill="var(--shine)" d="M20 94h7v12h-7zm8 12h5v4h-5zm105-10h6v5h-6z"/>
  <path fill="var(--rim)" d="M141 93h7v13h-7z"/>
  <path fill="#243f54" d="M19 88h130v6h-5v4H24v-4h-5z"/>
  <path fill="#99b5bf" d="M35 71h98v4h6v7h4v8h-5v4H30v-4h-5v-8h4v-7h6z"/>
  <path fill="#d9ede6" d="M35 71h98v4h6v7h4v6H25v-6h4v-7h6z"/>
  <path fill="#fffef1" d="M35 71h98v3H35zm-6 5h6v6h-6zm-4 6h6v6h-6zm8 7h40v2H33zm45 0h8v2h-8z"/>
  <path fill="#688995" d="M35 80h11v5H35zm87 0h11v5h-11z"/>
  <path fill="#b8d4d3" d="M37 82h7v2h-7zm87 0h7v2h-7z"/>
  <path fill="#8daab3" d="M57 74h54v3h6v10H51V77h6z"/>
  <path fill="#263e54" d="M56 76h56v3h3v6H53v-6h3z"/>
  <path fill="#173147" d="M57 78h54v4H57z"/>
  <path fill="#466174" d="M35 103h11v3H35zm16 0h6v3h-6zm60 0h6v3h-6zm11 0h11v3h-11z"/>
  <path fill="#20394b" d="M69 99h30v13H69z"/>
  <path class="sw-lens" d="M72 102h24v7H72z"/>
  <path fill="#fff" opacity=".65" d="M74 102h9v2h-9zm12 0h3v2h-3z"/>
  <g class="sw-arm">
    <path fill="#293f52" d="M75 28h18v53H75z"/>
    <path fill="#85a4b6" d="M79 29h10v51H79z"/>
    <path fill="#cedfe0" d="M79 32h7v47h-7z"/>
    <path fill="#fffdf1" d="M80 40h3v31h-3z"/>
    <path fill="#34475a" d="M70 39h28v12h-4v4H74v-4h-4z"/>
    <path fill="#ffbb49" d="M74 42h20v7h-4v2H78v-2h-4z"/>
    <path fill="#ffe89b" d="M76 43h6v6h-6z"/>
    <g class="sw-knob">
      <path fill="#4a3244" d="M74 1h20v4h7v6h5v7h3v15h-3v7h-5v5h-7v4H74v-4h-7v-5h-5v-7h-3V18h3v-7h5V5h7z"/>
      <path fill="#bd3647" d="M75 5h18v3h6v6h4v5h2v13h-3v6h-4v4h-6v3H76v-3h-6v-4h-4v-6h-3V19h3v-5h4V8h5z"/>
      <path fill="#f4564a" d="M75 5h18v3h5v5h4v14h-3v6h-5v4H77v-3h-7v-4h-4v-4h-3v-7h3v-5h4V8h5z"/>
      <path fill="#ff8770" d="M75 5h18v3h4v5h-5v-3H79v3h-5v4h-4v8h-5V15h4V9h6z"/>
      <path fill="#ffb599" d="M74 27h5v4h-5zm23-10h3v5h-3z"/>
      <path fill="#fff8da" d="M77 9h10v5h-6v4h-5v6h-6v-9h4v-3h3z"/>
    </g>
  </g>
  <path fill="#263e54" d="M72 72h24v4h5v8h-4v4H71v-4h-4v-8h5z"/>
  <path fill="#82acb9" d="M74 76h20v3h3v5H71v-5h3z"/>
  <path fill="#e0f3ef" d="M74 76h13v3h-9v2h-6v-2h2z"/>
  <g class="sw-pop">
    <path fill="#f7af35" d="M12 25h5v-5h4v5h5v4h-5v5h-4v-5h-5zm15-18h4v4h-4z"/>
    <path fill="#fff1a2" d="M17 25h4v4h-4z"/>
    <path fill="#65bfb2" d="M15 42h6v5h-6z"/>
  </g>
</svg>`;

// A plan view with a fixed bezel. The symbols sit under the sliding cap.
const slideArt=`<svg viewBox="0 0 176 110" aria-hidden="true" shape-rendering="crispEdges">
  <path fill="#264b5b" opacity=".15" d="M28 93h120v5h-10v4H38v-4H28z"/>
  <path fill="#263e54" d="M34 13h108v4h10v6h8v8h5v10h4v29h-4v10h-5v8h-8v5h-10v4H34v-4H24v-5h-8v-8h-5V70H7V41h4V31h5v-8h8v-6h10z"/>
  <path fill="#88a9b6" d="M36 17h104v4h10v6h7v7h5v9h3v25h-4v10h-5v7h-7v5h-10v3H37v-3H27v-5h-7v-7h-5V68h-4V43h3v-9h5v-7h7v-6h10z"/>
  <path fill="#c8e0dc" d="M36 17h104v4h10v6h7v7h5v9h3v20h-4v10h-5v7h-7v5h-10v3H37v-3H27v-5h-7v-7h-5V63h-4V43h3v-9h5v-7h7v-6h10z"/>
  <path fill="#f7fff5" d="M36 17h104v4H36zm-10 4h10v5H26zm-7 6h7v7h-7zm-5 7h6v10h-6zm-3 10h5v14h-5zm130-23h8v5h-8zm9 6h6v7h-6z"/>
  <path fill="#213b50" d="M40 24h96v4h10v5h6v8h4v24h-4v9h-7v5h-9v3H40v-3h-9v-5h-7v-9h-4V41h4v-8h6v-5h10z"/>
  <path fill="var(--rim)" d="M42 28h92v4h10v5h5v7h3v19h-4v8h-5v5h-9v2H42v-2h-9v-5h-5v-8h-4V44h3v-7h5v-5h10z"/>
  <path fill="var(--panel-tone)" d="M42 35h92v3h8v4h6v8h4v13h-4v8h-5v5h-9v2H42v-2h-9v-5h-5v-8h-4V50h4v-8h6v-4h8z"/>
  <path fill="var(--shine)" d="M38 73h100v3H38zm-6-5h6v4h-6zm106 0h6v4h-6z"/>
  <path fill="var(--symbol)" fill-rule="evenodd" d="M49 42h7v23h-7zm68 0h13v3h4v4h2v9h-2v4h-4v3h-13v-3h-4v-4h-2v-9h2v-4h4zm2 5v3h-2v7h2v3h9v-3h2v-7h-2v-3z"/>
  <g class="sw-slider">
    <path fill="#152f43" opacity=".45" d="M37 28h36v4h6v5h6v9h4v27h-5v6h-8v4H36v-4h-9v-6h-5V44h4v-8h5v-5h6z"/>
    <path fill="#2a4254" d="M37 19h33v4h8v5h6v9h3v27h-4v8h-5v6h-9v4H37v-4h-9v-6h-5v-8h-4V37h4v-9h6v-5h8z"/>
    <path fill="#d69a4b" d="M39 23h29v4h8v5h4v8h3v22h-4v8h-5v5h-7v3H39v-3h-7v-5h-5v-8h-4V40h4v-8h4v-5h8z"/>
    <path fill="#ffda84" d="M39 23h29v4h8v5h4v8h3v16h-4v7h-6v5h-7v3H40v-3h-8v-5h-5v-8h-4V40h4v-8h4v-5h8z"/>
    <path fill="#fff2ba" d="M39 23h29v4h7v4h4v8h-3v15h-4v7h-7v3H40v-3h-8v-6h-5V40h1v-8h4v-5h7z"/>
    <path fill="#fffef4" d="M39 23h28v4H43v2h-6v5h-5v7h-5v-9h4v-5h8zm-12 22h4v5h-4z"/>
    <path fill="#fffef5" d="M40 39h5v20h-5zm11 0h5v20h-5zm11 0h5v20h-5z"/>
    <path fill="#a26843" d="M40 37h5v19h-5zm11 0h5v19h-5zm11 0h5v19h-5z"/>
    <path fill="#e3a959" d="M40 40h4v16h-4zm11 0h4v16h-4zm11 0h4v16h-4z"/>
  </g>
</svg>`;

export function mountSwitch(root,style){
  const slider=style==='rocker';
  const status=document.createElement('span');
  status.className='toggle-status';
  root.querySelector('.face-head').append(status);
  const button=document.createElement('button');
  button.type='button';
  button.className='switch-control '+(slider?'rocker':'lever');
  button.setAttribute('role','switch');
  button.dataset.do='toggle';
  button.innerHTML=(slider?slideArt:leverArt)+'<span class="lever-caption"></span>';
  const caption=button.lastElementChild;
  root.append(button);
  let last;
  return (name,label,on,busy,ready,writable=ready||busy)=>{
    const text=busy?'执行中':on?'已开启':'已关闭';
    status.textContent=text;
    status.dataset.state=busy?'busy':on?'on':'off';
    button.disabled=!ready;
    button.classList.toggle('interlocked',writable&&!ready&&!busy);
    button.setAttribute('aria-checked',String(on));
    button.setAttribute('aria-busy',String(busy));
    button.setAttribute('aria-label',label&&label!==name?name+' '+label:name);
    caption.textContent=label||'';
    caption.hidden=!label||label===name;
    // A pending request never moves the lever. Its position follows the channel.
    if(!slider&&last!==on&&last!=null){
      // CSS manages travel; a short accent is shown once per reported change.
      const pop=button.querySelector('.sw-pop');
      pop.getAnimations().forEach(animation=>animation.cancel());
      const flip=on?'translateX(168px) scaleX(-1) ':'';
      pop.animate([{opacity:0,transform:flip+'translate(6px, 5px)'},{opacity:1,offset:.32},{opacity:0,transform:flip+'translate(-5px,-6px)'}],
          {duration:375,delay:135,easing:'ease-out'});
    }
    last=on;
  };
}
