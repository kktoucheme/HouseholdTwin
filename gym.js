import { setMovie } from './research-record.js?v=en20261206';

// The inspector shares the published Gym's native model, actions and state snapshot.
const root = document.querySelector('#gym-playground');
if (root) mountGym(root);

function mountGym(root) {
  const room = new URL(window.HT_ROOM_URL || './room/', document.baseURI);
  const media = new URL('./media/gym/', document.baseURI);
  const options = [
    {
      id:'curtain', asset:'Window0CurtainLeft', tab:'Pull a curtain', name:'Patio curtain', kind:'Deformable cloth', english:'Draped cloth', measure:'Hem displacement along the pull axis',
      question:'How does the fabric swing after release?', observation:'A force acts on a node at the hem. The graph tracks displacement along the pull axis and continues recording after release.',
      description:'Pull the hem and let go. The top rail and tieback hold the fabric while the free folds continue to move.',
      joint:'Window0CurtainLeft_p06_05_n', drive:'Pull force', unit:'N', min:.035, max:.095, step:.005, value:.065,
      primary:'Pull the hem', release:'Release', seconds:.30, free:.55, camera:{azimuth:128,elevation:-6,distance:3.2}
    },
    {
      id:'drawer', asset:'Storage1', tab:'Slide a drawer', name:'Left entry-console drawer', kind:'Slide joint', english:'Sliding drawer', measure:'Drawer travel',
      question:'How far does the handle travel?', observation:'The handle and drawer share a rigid body. Apply force along the rail and read the slide joint relative to its reset position.',
      description:'Pull or push along the rail to see the handle move with the drawer and watch what happens at the end of its travel.',
      joint:'Storage1_drawer_l', drive:'Applied force', unit:'N', min:5, max:13, step:1, value:9,
      primary:'Pull drawer', reverse:'Push back', seconds:.70, free:.18, camera:{azimuth:-138,elevation:-17,distance:1.2}
    },
    {
      id:'fridge', asset:'ScanFridge', tab:'Swing a fridge door', name:'Upper refrigerator door', kind:'Hinge joint', english:'Hinged door', measure:'Opening angle',
      question:'How far does a given torque open the door?', observation:'Positive and negative torques open and close the door. The readout gives the hinge angle in degrees relative to the closed position.',
      description:'Apply torque to rotate the door about its hinge. Joint limits set the maximum opening angle.',
      joint:'scan_fridge_hinge', drive:'Hinge torque', unit:'N·m', min:2, max:4, step:.2, value:3.2,
      primary:'Open door', reverse:'Close door', seconds:1.40, free:.24, camera:{azimuth:-64,elevation:-14,distance:2.22}
    }
  ];
  if (document.documentElement.dataset.hosting==='pages') {
    showRecordedInteractions(root, options, room, media);
    return;
  }
  root.innerHTML = `
    <div class="htg">
      <div class="htg-decks" aria-label="Three household interaction experiments"></div>
      <div class="htg-experiment" id="gym-experiment" role="region" aria-label="Physics workbench">
       <div class="htg-switch" role="tablist" aria-label="Choose an object to operate"></div>
       <div class="htg-body" id="htg-panel" role="tabpanel">
        <div class="htg-display">
          <div class="htg-viewport">
            <img class="htg-still" width="960" height="540" loading="lazy" decoding="async" alt="">
            <video class="htg-film" width="960" height="540" playsinline controls hidden preload="none"></video>
          </div>
          <div class="htg-mediafoot"><div><span class="htg-mode"></span><span class="htg-viewname">MuJoCo · Room camera</span></div><button type="button" class="htg-record">Play recorded demo</button></div>
        </div>
        <div class="htg-console">
          <div class="htg-kind"></div><h3 class="htg-title"></h3><p class="htg-desc"></p>
          <div class="htg-readings"><div><span class="htg-q-label"></span><strong class="htg-q"></strong></div><div><span>Simulation time</span><strong class="htg-time"></strong></div></div>
          <figure class="htg-trace" hidden><figcaption></figcaption><canvas aria-hidden="true"></canvas></figure>
          <div class="htg-force"><div><label for="htg-force"></label><output for="htg-force"></output></div><input type="range" id="htg-force"></div>
          <div class="htg-actions"><button class="htg-run" type="button"></button><button class="htg-inverse" type="button"></button><button class="htg-reset" type="button">Reset</button></div>
          <p class="htg-note" role="status" aria-live="polite"></p>
        </div>
      </div>
       <div class="htg-links"><a class="htg-walk" target="_blank" rel="noopener">Locate this object in the home</a><a class="htg-full" target="_blank" rel="noopener">Open full physics controls</a></div>
      </div>
    </div>`;
  const el = Object.fromEntries([...root.querySelectorAll('[class^="htg-"]')].map(e=>[e.classList[0].slice(4),e]));
  const force = root.querySelector('input'), forceLabel = root.querySelector('label'), forceValue = root.querySelector('output');
  const otherWindow = (page,asset) => {
    const url = new URL(page,room);
    url.searchParams.set('focus',asset);
    return url;
  };
  const net = async (url, opts) => {
    const resp = await fetch(url,opts);
    if (!resp.ok) throw Error(`Gym HTTP ${resp.status}`);
    return resp;
  };
  let choice, active, mode, lastFrame;
  function view(tag) {
    mode=tag;
    el.mode.textContent={poster:'Reset view',live:'Live simulation',film:'Recorded demo'}[tag];
    el.mode.classList.toggle('is-live',tag==='live');
    el.still.hidden=tag==='film';el.film.hidden=tag!=='film';
    el.record.textContent=tag==='film'?'Return to live controls':'Play recorded demo';
    if(tag!=='film') el.film.pause();
  }
  function unitText(n, digits, unit) {
    return n.toFixed(digits)+' '+unit;
  }
  function plot(s) {
    if(mode==='film'||!s?.samples||s.samples.length<2){el.trace.hidden=true;return;}
    el.trace.hidden=false;
    const points=s.samples,canvas=el.trace.querySelector('canvas'),width=canvas.clientWidth,height=36;
    if(!width)return;
    const ratio=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.ceil(width*ratio);canvas.height=Math.ceil(height*ratio);
    const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);
    const end=points.at(-1).time, start=points[0].time;
    const lo=Math.min(...points.map(p=>p.value)),hi=Math.max(...points.map(p=>p.value));
    const X=t=>2+(width-4)*(t-start)/Math.max(.001,end-start),Y=v=>height-4-(height-8)*(v-lo)/Math.max(.01,hi-lo);
    ctx.strokeStyle='#c5bbae';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,height-1);ctx.lineTo(width,height-1);ctx.stroke();
    if(s.releasedAt!==undefined&&s.releasedAt<end){
      const mark=X(s.releasedAt);ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(mark,1);ctx.lineTo(mark,height-1);ctx.stroke();ctx.setLineDash([]);
    }
    ctx.lineWidth=2;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle='#6e5243';ctx.beginPath();
    for(const [i,p] of points.entries()) {if(i===0)ctx.moveTo(X(p.time),Y(p.value));else ctx.lineTo(X(p.time),Y(p.value));}
    ctx.stroke();
    el.trace.querySelector('figcaption').textContent=choice.measure+' over time'+(s.releasedAt!==undefined&&s.releasedAt<end?' · Dashed line marks release':'');
  }
  function readings(s, state) {
    const x=state.joints[choice.joint]-s.zero;
    el.q.textContent=choice.id==='fridge'?unitText(x*180/Math.PI,1,'°'):unitText(x*100,1,'cm');
    el.time.textContent=unitText(state.time,2,'s');
    if(s.samples&&(!s.samples.length||state.time>s.samples.at(-1).time)){
      s.samples.push({time:state.time,value:choice.id==='fridge'?x*180/Math.PI:x*100});
    }
    plot(s);
  }
  function inputState() {
    const moving=active?.status==='pull',waiting=active?.status==='busy',busy=Boolean(moving||waiting),film=mode==='film';
    force.disabled=busy||film;el.inverse.disabled=busy||film;
    el.run.disabled=waiting||film||(moving&&!choice.release);
    el.run.textContent=moving&&choice.release?choice.release:choice.primary;
    el.reset.disabled=busy||film||(!active?.meta);
    el.record.disabled=busy;
  }
  function resetPicture() {
    el.still.src=new URL(choice.id+'.webp',media);
    if(lastFrame) {URL.revokeObjectURL(lastFrame);lastFrame=null;}
  }
  function select(c) {
    choice=c; active=null;el.trace.hidden=true;
    for (const b of el.switch.querySelectorAll('button')) {
      const selected=b.dataset.id===c.id;b.setAttribute('aria-selected',String(selected));b.tabIndex=selected?0:-1;
    }
    el.body.setAttribute('aria-labelledby','htg-tab-'+c.id);
    el.kind.textContent=c.asset+' / '+c.kind;el.title.textContent=c.name;el.desc.textContent=c.description;
    el.film.pause();el.film.removeAttribute('src');el.film.replaceChildren();el.film.load();
    el.still.alt=c.name+' in the MuJoCo camera';el.film.setAttribute('aria-label',c.name+' recorded interaction');
    el['q-label'].textContent=c.measure;el.q.textContent=c.id==='fridge'?'0.0 °':'0.0 cm';el.time.textContent='0.00 s';
    forceLabel.textContent=c.drive;Object.assign(force,{min:c.min,max:c.max,step:c.step,value:c.value});
    forceValue.value=c.value+' '+c.unit;el.inverse.textContent=c.reverse||'';el.inverse.hidden=!c.reverse;
    el.walk.href=otherWindow('./',c.asset);el.full.href=otherWindow('physics.html',c.asset);
    resetPicture();view('poster');el.note.textContent='Choose an action to start a separate physics session.';inputState();
  }
  function isCurrent(s){return active===s;}
  const newSession = () => ({
    id:[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join(''),
    object:choice, base:room, zero:0, status:'idle'
  });
  function api(s, endpoint, panel){
    const url=new URL('api/'+endpoint,s.base);url.searchParams.set('session',s.id);url.searchParams.set('panel',panel);
    return url;
  }
  async function step(s, action, args={}, quality) {
    const payload={action,...args};
    if(quality) payload.frame=action==='focus'?{...s.object.camera,quality}:{quality};
    const r=await net(api(s,'action','live'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    let state;
    if(quality) {
      const packed=await r.arrayBuffer();const skip=new DataView(packed).getUint32(0,false);
      state=JSON.parse(new TextDecoder().decode(new Uint8Array(packed,4,skip)));
      if(isCurrent(s)) {
        const next=URL.createObjectURL(new Blob([new Uint8Array(packed,4+skip)],{type:'image/jpeg'}));
        const pre=new Image();pre.src=next;
        try{await pre.decode();}catch(error){URL.revokeObjectURL(next);throw error;}
        if(isCurrent(s)) {
          const old=lastFrame;el.still.src=next;lastFrame=next;if(old)URL.revokeObjectURL(old);view('live');
        } else URL.revokeObjectURL(next);
      }
    } else state=await r.json();
    s.lastState=state;
    if(isCurrent(s)&&s.meta)readings(s,state);
    return state;
  }
  async function connect(s){
    if(s.meta)return;
    el.note.textContent='Connecting to MuJoCo…';
    const manifest=await net(new URL('manifest.json',room),{cache:'no-cache'});
    // Where forwarded, the redirect pins subsequent POSTs to the same published model.
    if(manifest.redirected)s.base=new URL('./',manifest.url);
    const scene=await manifest.json();
    const init=await (await net(api(s,'state','init'))).json();
    if(!isCurrent(s))return;
    const joint=s.object.joint, drive=init.controls.find(c=>c.joint===joint && c.mode==='drive');
    const recorded=scene.cloth_interactions?.find(c=>c.asset===s.object.asset);
    if(!drive||!Object.hasOwn(init.joints,joint) || (s.object.release&&!recorded))throw Error('Asset unavailable in this deployment');
    s.motor=drive;s.zero=init.joints[joint];s.meta=init;
    await step(s,'focus',{name:s.object.asset},'still');
  }
  async function gesture(sign) {
    if(active?.status==='pull' && choice.release){active.released=true;el.note.textContent='Releasing…';return;}
    const s=active || newSession();active=s;
    if(s.status!=='idle')return;
    s.status='busy';s.released=false;const c=s.object;inputState();
    try{
      await connect(s);if(!isCurrent(s))return;
      const forceNow=Math.min(s.motor.range[1],Math.max(s.motor.range[0],sign*Number(force.value)));
      s.status='pull';s.samples=[];s.releasedAt=undefined;inputState();el.note.textContent=c.release?'Pulling the hem. You can release it early.':'Applying force.';
      let state=await step(s,'control',{id:s.motor.id,value:forceNow});
      let elapsed=0;
      const range=s.motor.joint_range;
      while(isCurrent(s)&&!s.released&&elapsed<c.seconds-.00001){
        const value=state.joints[c.joint];
        if(range&&(sign>0?value>=range[1]-.003:value<=range[0]+.003))break;
        const delta=Math.min(.06,c.seconds-elapsed);
        state=await step(s,'step',{seconds:delta},'motion');elapsed+=delta;
      }
      s.releasedAt=state.time;await step(s,'control',{id:s.motor.id,value:0});if(!isCurrent(s))return;
      s.status='busy';inputState();el.note.textContent=c.release?'Released. The fabric is moving freely.':'Force removed. The simulation is stepping freely.';
      let remaining=c.free;
      while(isCurrent(s)&&remaining>.00001){
        const dt=Math.min(.08,remaining);remaining-=dt;
        await step(s,'step',{seconds:dt},remaining>.00001?'motion':'still');
      }
      if(isCurrent(s))el.note.textContent='Action complete. Apply another force or reset.';
    }catch(error){
      if(s.motor) {try{await step(s,'control',{id:s.motor.id,value:0});}catch{}}
      if(isCurrent(s))el.note.textContent='The live service is unavailable. Retry or play the recording.';
    }finally{if(isCurrent(s)){s.status='idle';inputState();}}
  }
  async function reset() {
    const s=active;if(!s||s.status!=='idle')return;
    s.status='busy';inputState();el.note.textContent='Resetting…';
    try{
      s.samples=[];s.releasedAt=undefined;await step(s,'reset',{},'still');if(isCurrent(s))el.note.textContent='Session restored to its initial state.';
    }catch{if(isCurrent(s))el.note.textContent='Reset did not finish. Please try again.';}
    finally{if(isCurrent(s)){s.status='idle';inputState();}}
  }
  function toggleFilm(){
    if(mode==='film'){
      view(active?.meta?'live':'poster');
      if(active?.lastState) readings(active,active.lastState);else {el.q.textContent=choice.id==='fridge'?'0.0 °':'0.0 cm';el.time.textContent='0.00 s';}
      el.note.textContent=active?.meta?'You can resume this session.':'Choose an action to start a separate physics session.';inputState();return;
    }
    if(!el.film.querySelector('source')){
      for(const [suffix,type] of [['mp4','video/mp4'],['webm','video/webm']]){
        const src=document.createElement('source');src.src=new URL(choice.id+'.'+suffix,media);src.type=type;el.film.append(src);
      }
      el.film.load();
    }
    view('film');el.trace.hidden=true;el.q.textContent='—';el.time.textContent='—';el.note.textContent='Recorded interaction with the same model at half speed.';inputState();
    el.film.play().catch(()=>{if(mode==='film')el.note.textContent='Use the video controls to start playback.';});
  }
  el.record.addEventListener('click',toggleFilm);
  force.addEventListener('input',()=>forceValue.value=Number(force.value)+' '+choice.unit);
  el.run.addEventListener('click',()=>gesture(1));el.inverse.addEventListener('click',()=>gesture(-1));el.reset.addEventListener('click',reset);
  for(const [i,c] of options.entries()){
    const deck=document.createElement('article');
    deck.className='htg-deck';
    deck.setAttribute('aria-label',c.name);
    const index=['I','II','III'][i];
    deck.innerHTML=`
      <div class="htg-stack">
        <div class="htg-card htg-cover">
          <img src="${new URL(c.id+'.webp',media)}" alt="" width="960" height="540" loading="lazy" decoding="async">
          <div class="htg-card-head"><span lang="en">${c.english}</span><i aria-hidden="true">${index}</i></div>
          <div class="htg-cover-copy"><h3>${c.name}</h3><p>${c.question}</p>
            <button class="htg-open" type="button" aria-label="Operate ${c.name} live">Try it live</button></div>
        </div>
        <div class="htg-card htg-detail" hidden>
          <div class="htg-card-head"><span>Physics and measurements</span><i aria-hidden="true">${index}</i></div>
          <div class="htg-detail-copy"><h3>${c.kind}</h3><p>${c.observation}</p>
            <dl><div><dt>Adjustable input</dt><dd>${c.drive} · ${c.min}–${c.max} ${c.unit}</dd></div>
              <div><dt>Measured state</dt><dd>${c.measure}</dd></div></dl>
            <button class="htg-open" type="button" aria-label="Operate ${c.name} live">Try it live</button></div>
        </div>
      </div>
      <div class="htg-page-controls">
        <button type="button" aria-label="Previous card for ${c.name}">‹</button>
        <span class="htg-dots" aria-live="polite" aria-atomic="true"><b></b><b></b><span class="htg-page-info">Page 1 of 2</span></span>
        <button type="button" aria-label="Next card for ${c.name}">›</button>
      </div>`;
    let showingDetails=false;
    const cover=deck.querySelector('.htg-cover'),detail=deck.querySelector('.htg-detail'),dots=deck.querySelector('.htg-dots');
    for(const pager of deck.querySelectorAll('.htg-page-controls button')){
      pager.addEventListener('click',()=>{
        showingDetails=!showingDetails;cover.hidden=showingDetails;detail.hidden=!showingDetails;
        dots.classList.toggle('at-end',showingDetails);
        dots.lastElementChild.textContent=showingDetails?'Page 2 of 2':'Page 1 of 2';
      });
    }
    for(const open of deck.querySelectorAll('.htg-open')){
      open.addEventListener('click',()=>{
        if(choice!==c)select(c);
        const tab=root.querySelector('#htg-tab-'+c.id);
        tab.focus({preventScroll:true});el.experiment.scrollIntoView({block:'start',behavior:'instant'});
      });
    }
    el.decks.append(deck);
    const button=document.createElement('button');button.type='button';button.id='htg-tab-'+c.id;button.dataset.id=c.id;
    button.setAttribute('role','tab');button.setAttribute('aria-controls','htg-panel');button.textContent=c.tab;
    button.addEventListener('click',()=>select(c));
    button.addEventListener('keydown',event=>{
      const order={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:options.length-1};if(!(event.key in order))return;
      event.preventDefault();const target=options[(order[event.key]+options.length)%options.length];select(target);
      root.querySelector('#htg-tab-'+target.id).focus();
    });
    el.switch.append(button);
  }
  select(options[0]);
}

function showRecordedInteractions(root, options, room, media) {
  root.innerHTML=`<div class="lab-switch" role="group" aria-label="Choose a recorded furniture interaction"></div>
    <div class="lab-layout"><figure class="lab-film"><video controls playsinline preload="metadata"></video>
    <figcaption>MuJoCo replay · Half speed</figcaption></figure>
    <div class="lab-notes"><h3></h3><p></p><div class="lab-links">
    <a class="under-link" target="_blank" rel="noopener">Locate in the home</a></div></div></div>`;
  const tabs=root.querySelector('.lab-switch'), screen=root.querySelector('video');
  const locate=root.querySelector('a');
  const liveURL=document.documentElement.dataset.physicsUrl;
  const live=document.createElement('a');
  if (liveURL) {
    live.textContent='Open live physics controls';live.className='under-link';live.target='_blank';live.rel='noopener';
    locate.after(live);
  }
  function pick(item) {
    for (const tab of tabs.children) tab.setAttribute('aria-pressed',String(tab.dataset.asset===item.asset));
    screen.setAttribute('aria-label',item.name+' interaction recording');
    const source=new URL(item.id,media);
    setMovie(screen,source.href,source.href+'.webp');
    root.querySelector('h3').textContent=item.name;
    root.querySelector('.lab-notes p').textContent=item.observation;
    const target=new URL(room);target.searchParams.set('focus',item.asset);locate.href=target;
    if(liveURL){const url=new URL(liveURL);url.searchParams.set('focus',item.asset);live.href=url;}
  }
  for (const item of options) {
    const b=document.createElement('button');b.type='button';b.textContent=item.tab;b.dataset.asset=item.asset;
    b.onclick=()=>pick(item);tabs.append(b);
  }
  const requested=new URL(location.href).searchParams.get('object');
  pick(options.find(o=>o.asset===requested || o.id===requested) || options[0]);
}
