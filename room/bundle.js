// The walker's displayed articulation is GLB animation; real dynamics live in physics.html.
const manifest = await fetch('manifest.json').then(r => {if(!r.ok)throw Error('Could not load the scene manifest');return r.json();});
document.documentElement.lang = 'en';
document.getElementById('objPanel')?.classList.add('collapsed');
const nav = document.createElement('nav');nav.className='ht-nav';
const profile=manifest.capture_view;
const params=new URLSearchParams(location.search);
const taskNames=new Set(profile?.task_only_names || []);
const showTasks=params.get('view')==='gym' || (!params.has('view') && taskNames.has(params.get('focus')));
const visibleAssets=manifest.assets.filter(a=>!profile || showTasks || !taskNames.has(a.name));
if(profile){
 const switchView=document.createElement('a'), dest=new URL(location.href);
 dest.searchParams.set('view',showTasks?'capture':'gym');
 if(showTasks && taskNames.has(params.get('focus')))dest.searchParams.delete('focus');
 switchView.href=dest;switchView.textContent=showTasks?'Original furnishings':'Training setup';nav.append(switchView);
}
const replayOnly=Boolean(manifest.interaction_replay && !manifest.interaction_url);
function interactionUrl(asset,joint) {
 const url=new URL(manifest.interaction_url || manifest.interaction_replay || 'physics.html',location.href);
 if(replayOnly) {
   const panels=manifest.curtain_materials?.panels || [];
   if(panels.some(p=>p.name===asset))url.searchParams.set('object','curtain');
   else if(asset==='Storage1' || asset==='ScanFridge')url.searchParams.set('object',asset);
 } else if(asset)url.searchParams.set('focus',asset);
 if(joint && !replayOnly)url.searchParams.set('joint',joint);
 return url;
}
const physics = document.createElement('a');physics.href=interactionUrl();physics.textContent=replayOnly?'Furniture replays':'Live physics ↗';
if(manifest.mjcf || manifest.gym_model)nav.append(physics);
if(manifest.cloth_interactions?.length){
 const link=document.createElement('a');link.textContent=replayOnly?'Curtain replay':'Pull a curtain ↗';nav.append(link);
 const setClothLink=()=>{
   const name=new URLSearchParams(location.search).get('focus');
   const panel=manifest.cloth_interactions.find(p=>p.asset===name) || manifest.cloth_interactions[0];
   link.href=interactionUrl(panel.asset);
 };
 setClothLink();window.addEventListener('ht-locate',setClothLink);
}
const button=document.createElement('button');button.textContent=`Assets and sources ${visibleAssets.length}/${visibleAssets.length+manifest.missing_instances.length}`;nav.append(button);
if(manifest.gym_model){
 const select=document.createElement('select');select.setAttribute('aria-label','Locate an object in the room');
 select.add(new Option('Whole home · Locate an object',''));
 for(const [type,label] of [['portable','Added props'],['capture_amendment','Reconstructed furnishings'],['scan','Objects from the video']]){
   const group=document.createElement('optgroup');group.label=label;
   for(const a of visibleAssets.filter(a=>a.origin===type))group.append(new Option(a.label||a.name,a.name));
   select.append(group);
 }
 select.value=new URLSearchParams(location.search).get('focus')||'';
 const jointBox=document.createElement('div');jointBox.className='ht-joint-preview';
 const jointSelect=document.createElement('select');jointSelect.setAttribute('aria-label','Select a moving part');
 const slider=document.createElement('input');slider.type='range';slider.min=0;slider.max=1;slider.step=.0025;
 slider.setAttribute('aria-label','Preview joint position');
 const reading=document.createElement('output');jointBox.append(jointSelect,slider,reading);
 const joints=new Map((manifest.articulations||[]).map(j=>[j.joint,j])), positions=new Map();
 function showJoint(){
   const id=jointSelect.value, j=joints.get(id), fraction=positions.get(id)||0;
   physics.href=interactionUrl(select.value,j?.joint);
   if(!j)return;
   const [lo,hi]=j.limits, stop=Math.abs(hi-j.initial)>=Math.abs(lo-j.initial)?hi:lo;
   const value=j.initial+fraction*(stop-j.initial);
   slider.value=fraction;slider.disabled=document.documentElement.dataset.jointsReady!=='true';
   reading.textContent=j.kind==='hinge'?Math.round(value*180/Math.PI)+'°':value.toFixed(3)+' m';
 }
 function showAssetJoints(){
   jointSelect.replaceChildren();
   for(const j of joints.values())if(j.asset===select.value)jointSelect.add(new Option(j.label,j.joint));
   const requested=new URLSearchParams(location.search).get('joint');
   if(joints.get(requested)?.asset===select.value)jointSelect.value=requested;
   jointBox.hidden=!jointSelect.options.length;showJoint();
 }
 jointSelect.onchange=showJoint;
 slider.oninput=()=>window.dispatchEvent(new CustomEvent('ht-set-joint',{detail:{name:jointSelect.value,fraction:Number(slider.value)}}));
 window.addEventListener('ht-joint-value',({detail})=>{
   positions.set(detail.name,detail.fraction);
   if(detail.name===jointSelect.value)showJoint();
 });
 window.addEventListener('ht-joints-ready',showJoint);
 select.onchange=()=>{
   const url=new URL(location.href);url.searchParams.delete('bearing');url.searchParams.delete('joint');
   if(select.value)url.searchParams.set('focus',select.value);else url.searchParams.delete('focus');
   history.replaceState(null,'',url);
   showAssetJoints();
   window.dispatchEvent(new Event('ht-locate'));
 };
 nav.append(select,jointBox);showAssetJoints();
 const replayPanels=new Map((manifest.curtain_materials?.panels || []).filter(p=>p.replay).map(p=>[p.name,p]));
 if(replayPanels.size) {
   const wrap=document.createElement('div');wrap.className='ht-joint-preview';wrap.hidden=true;
   const play=document.createElement('button'),status=document.createElement('output');
   play.type='button';wrap.append(play,status);nav.append(wrap);
   let running=false;
   function showClip(){
     running=false;wrap.hidden=!replayPanels.has(select.value);play.disabled=document.documentElement.dataset.clothPlaybackReady!=='true';
     play.textContent='Replay curtain pull';status.textContent='';
   }
   play.onclick=()=>{
     const stop=running;
     window.dispatchEvent(new CustomEvent('ht-cloth-play',{detail:{name:select.value,stop}}));
     if(stop)showClip();
   };
   window.addEventListener('ht-cloth-playback',({detail:d})=>{
     if(d.name!==select.value)return;
     running=!['idle','error'].includes(d.phase);
     play.textContent=running?'Stop and reset':'Replay curtain pull';
     const labels={loading:'Loading motion record…',ready:'Initial state',pull:'Applied force',release:'Release',idle:'',error:d.message};
     status.textContent=labels[d.phase] && (['ready','pull','release'].includes(d.phase)?'Physics replay at 0.5× · '+labels[d.phase]+' · '+d.time.toFixed(2)+' s':labels[d.phase]);
   });
   window.addEventListener('ht-locate',showClip);window.addEventListener('ht-cloth-player-ready',showClip);showClip();
 }

}
document.body.append(nav);
const detail=document.createElement('aside');detail.className='ht-details';detail.hidden=true;
const close=document.createElement('button');close.className='ht-close';close.textContent='×';close.ariaLabel='Close asset details';close.onclick=()=>detail.hidden=true;detail.append(close);
function text(tag,value,parent=detail){const n=document.createElement(tag);n.textContent=value;parent.append(n);return n;}
text('h2',manifest.label);
if(manifest.gym_model)text('p',`This room includes ${manifest.authored_props} props modeled from images. Select an item below to locate it in the room.`);
else text('p',`${manifest.input_mode.toUpperCase()} · ${manifest.status==='partial_candidate'?'Partial scene candidate':'Scene candidate'} · ${manifest.training_ready?'Training qualification recorded':'Whole-home training acceptance pending'}`);
text('p',replayOnly?'Use the slider to preview door and drawer travel. Curtain replays show deformation recorded in MuJoCo.':'Explore the exported GLB and preview joint motion here. Open the physics controls for collisions, forces and deformation.');
if(manifest.missing_instances.length)text('p',`Missing scene instances (${manifest.missing_instances.length}): ${manifest.missing_instances.join(', ')}`);
if(!manifest.interaction_replay)text('p','Geometry, textures and simulation files load directly. Paths in the original records identify their source.');
for(const asset of visibleAssets){
 const entry=document.createElement('details');text('summary',asset.label || asset.name,entry);
 if(manifest.gym_model){const link=document.createElement('a');link.href='?focus='+encodeURIComponent(asset.name);link.textContent='Locate in the room';link.onclick=e=>{if(e.metaKey||e.ctrlKey||e.shiftKey)return;e.preventDefault();const select=nav.querySelector('select');select.value=asset.name;select.onchange();detail.hidden=true;};entry.append(link);if(asset.support)text('p','Support · '+asset.support,entry);}
 text('p',`Visual review: ${asset.visual_review}. Physics: ${asset.physics_status}`,entry);
 text('code',`GLB SHA256 ${asset.glb_sha256}`,entry);
 if(asset.reuse)text('p','This instance has a linked asset reuse record.',entry);
 const list=document.createElement('ul');
 for(const path of [asset.visual,...asset.provenance]){const li=document.createElement('li'),a=document.createElement('a');a.href=path;a.textContent=path.split('/').at(-1);a.target='_blank';a.rel='noopener';li.append(a);list.append(li);}
 entry.append(list);detail.append(entry);
}
const a=document.createElement('a');a.href='manifest.json';a.textContent='Open the scene manifest';a.target='_blank';detail.append(a);
text('p','The walkthrough uses LiteReality-Agent (Apache-2.0). Its dependencies are included in the scene bundle.');
document.body.append(detail);button.onclick=()=>detail.hidden=!detail.hidden;
