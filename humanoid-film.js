const root = document.querySelector('#humanoid-demo');
const get = selector => root.querySelector(selector);
const video = get('#humanoid-movie');
const views = [...root.querySelectorAll('[data-humanoid-view]')];
const chapterList = get('#humanoid-chapters');
const reference = get('.humanoid-reference');
const cueButton = get('#case-cue');
const sampleBox = get('#case-samples');
const src = new URL(video.querySelector('source').getAttribute('src'), document.baseURI);
const jsVersion = new URL(import.meta.url).search;
function media(file) {
  const url = new URL(file, src);
  url.search = file.endsWith('.json') ? (jsVersion || src.search) : src.search;
  return url.href;
}
async function record(file) {
  const response = await fetch(media(file));
  if (!response.ok) throw new Error(file + ' ' + response.status);
  return response.json();
}
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function stamp(seconds, precise = true) {
  const ticks = Math.max(0, Math.round(seconds * 100));
  const digit = n => String(n).padStart(2, '0');
  const clock = digit(Math.floor(ticks / 6000)) + ':' + digit(Math.floor(ticks / 100) % 60);
  return precise ? clock + '.' + digit(ticks % 100) : clock;
}

const stages = {
  open_drawer: {
    title:'Open drawer', label:'Open the entry console drawer', action:'The left gripper closes on the handle and pulls along the rail. The planner then reads the actual travel and checks what is supporting the fork.',
    rule:'Both pads must touch the handle and drawer travel must exceed 14.5 cm. The fork must still be supported before pickup.',
    readings:['drawer','handle']
  },
  take_fork: {
    title:'Pick up fork', action:'The right gripper reaches into the drawer, closes on the fork, lifts it and pauses.',
    rule:'The fork must rise at least 6 cm. At least 12 hold samples must show opposing pad contact, with at most 0.01 N from other contacts in every sample.',
    readings:['forkGrip','forkExternal']
  },
  close_drawer: {
    title:'Close drawer', action:'The right hand holds the fork while the left pushes the drawer front back along the rail.',
    rule:'The evaluator records contact with the drawer front and the change in travel. At the end, the drawer must be within 1.4 cm of fully closed.',
    readings:['drawer','push','forkGrip']
  },
  walk_to_table: {
    title:'Carry fork', action:'G1 holds the fork in its right hand and steps toward the table. The pelvis follows a guided path and the stance foot supports each step.',
    rule:'At least one foot must touch the floor at every walking sample. Stance-foot slip must stay below 1.8 cm. The fork must have no external support during walking, and opposing pads must hold it for over 97% of the carry samples.',
    readings:['soles','forkGrip','forkExternal']
  },
  set_fork: {
    title:'Set down fork', action:'Move the fork over the target beside the saucer, lower it and open the right gripper.',
    rule:'At the end of the episode the fork must touch the table, with its center within 7.5 cm horizontally of its target.',
    readings:['forkOffset','forkPads']
  },
  take_cake: {
    title:'Pick up cake', action:'The left gripper closes on the cake, lifts it clear of the table and holds it briefly.',
    rule:'The same unsupported-hold criteria apply as for the fork. Forces from the left pads and from other objects are recorded separately.',
    readings:['cakeGrip','cakeExternal']
  },
  plate_cake: {
    title:'Plate cake', action:'Lower the cake over the saucer, open the left gripper and withdraw.',
    rule:'The cake must touch the saucer, with less than 7 cm between their centers horizontally. The table must also support the saucer.',
    readings:['cakeOffset','cakePads']
  },
  inspect: {
    title:'Release and check', action:'Both hands withdraw while the evaluator checks the last samples for a stable place setting.',
    rule:'All six end conditions must hold for the final 14 consecutive samples. Each pad must exert less than 0.05 N on the items. The fork, cake and saucer must each move slower than 2.5 cm/s.',
    readings:['drawer','forkOffset','cakeOffset']
  }
};

const pair = values => values.map(v => v.toFixed(1)).join(' / ') + ' N';
const mm = v => v.toFixed(1) + ' mm';
const opposed = value => value ? 'Opposing contact' : 'No opposing contact';
const readings = {
  drawer:['Drawer travel',(s,i)=>mm(s.drawer_mm[i])],
  handle:['Handle pad forces',(s,i)=>pair(s.handle_pad_n[i])],
  push:['Left hand on drawer front',(s,i)=>s.drawer_push_contact[i] ? 'Contact' : 'No contact'],
  forkGrip:['Right gripper on fork',(s,i)=>opposed(s.opposed[i][1])],
  cakeGrip:['Left gripper on cake',(s,i)=>opposed(s.opposed[i][0])],
  forkPads:['Fork pad forces',(s,i)=>pair(s.pad_n[i][1])],
  cakePads:['Cake pad forces',(s,i)=>pair(s.pad_n[i][0])],
  forkExternal:['Other contact force on fork',(s,i)=>s.external_n[i][1].toFixed(3)+' N'],
  cakeExternal:['Other contact force on cake',(s,i)=>s.external_n[i][0].toFixed(3)+' N'],
  soles:['Feet on floor',(s,i)=>['Neither foot','Left only','Right only','Both feet'][Number(s.sole_contact[i][0])+2*Number(s.sole_contact[i][1])]],
  forkOffset:['Fork to target, horizontal',(s,i)=>mm(s.fork_target_mm[i])],
  cakeOffset:['Cake to saucer center, horizontal',(s,i)=>mm(s.cake_center_mm[i])]
};

let view = views.find(b=>b.getAttribute('aria-pressed')==='true').dataset.humanoidView;
let run, evidence, series, cameraPlan, pendingTime = null, resumeAfterLoad = false;
let chapters = [], chapterIndex = -1, lastFrame = -1, visibleReadings = [], cues = new Map();
let frameCallback = null;
let fileFetch = null, fileURL = null;
video.dataset.view = view;

function showReference(time) {
  reference.hidden = view !== 'phone';
  if (reference.hidden || !reference.open || !cameraPlan) return;
  const shot = cameraPlan.shots.findLast(s=>s.video_start_s <= time) || cameraPlan.shots[0];
  const phone = shot.views.phone;
  const img = reference.querySelector('img');
  const url = media(phone.reference_image);
  if (img.getAttribute('src') === url) return;
  img.src = url;
  reference.querySelector('figcaption').textContent = 'Original video at '+stamp(phone.source_seconds,false)+' · Same camera pose as the simulation';
}
reference.addEventListener('toggle',async()=>{
  if (reference.open && !cameraPlan && run) {
    try { cameraPlan = await record(run.video); }
    catch { reference.querySelector('figcaption').textContent='The reference frame is unavailable for this camera.'; return; }
  }
  showReference(pendingTime ?? video.currentTime);
});

function showChapter(index) {
  chapterIndex = index;
  const chapter = chapters[index];
  const entry = stages[chapter.id];
  Array.from(chapterList.children).forEach((b,i)=>{
    if (i===index) b.setAttribute('aria-current','step'); else b.removeAttribute('aria-current');
  });
  get('#case-stage-title').textContent = entry?.label || chapter.label;
  get('#case-action').textContent = entry?.action || chapter.label;
  get('#case-rule').textContent = entry?.rule || 'See the episode record for measurements at this stage.';
  const table = get('#case-readings');
  table.replaceChildren();
  visibleReadings = [];
  if (series && entry) {
    for (const key of entry.readings) {
      const [label,format] = readings[key], value = element('dd','');
      const row = document.createElement('div');
      row.append(element('dt',label),value); table.append(row);
      visibleReadings.push({value,format});
    }
  }
  sampleBox.hidden = !visibleReadings.length;
  const windowNote = get('#case-window');
  const facts = evidence?.verification;
  const liftHand = {take_fork:'right',take_cake:'left'}[chapter.id];
  const grip = facts?.native_grasps?.[liftHand];
  let measured = '';
  if (grip) {
    measured = 'Lift height: '+(100*grip.lift_m).toFixed(1)+' cm. During the '+grip.hold_duration_s.toFixed(2)+' s hold, '+grip.opposing_contact_frames+'/'+grip.measured_frames+' samples had opposing pad contact. Samples with other support: '+grip.supported_frames+'.';
  } else if (chapter.id==='open_drawer' && evidence?.open_drawer_decision?.observed?.left_contact) {
    const contact=evidence.open_drawer_decision.observed.left_contact;
    measured='At '+contact.t.toFixed(2)+' s the handle pad forces were '+pair(contact.jaw_forces_N)+'. After releasing the handle, the planner reads the travel before attempting pickup.';
  } else if (facts?.native_grasps && chapter.id==='walk_to_table') {
    measured = 'Walking samples: '+facts.walk_frames+'. Samples with both feet airborne: '+facts.walk_both_feet_air_frames+'. Samples with external support under the fork: '+facts.native_grasps.right.walk_external_load_frames+'.';
  }
  windowNote.textContent = measured;
  windowNote.hidden = !measured;
  const cue = cues.get(chapter.id);
  cueButton.hidden = !cue;
  if (cue) cueButton.textContent='Pause at '+cue.label+' · '+stamp(cue.time);
}

function paint(time, force = false) {
  if (!chapters.length) return;
  const frame = series ? Math.max(0,Math.min(series.frame_count-1,Math.floor(time*series.fps + 1e-6))) : -1;
  if (series && frame===lastFrame && !force) return;
  const at = series ? frame / series.fps : time;
  const index = Math.max(0,chapters.findLastIndex(c=>c.time <= at + 1e-7));
  if (index!==chapterIndex || force) showChapter(index);
  lastFrame = frame;
  get('#case-clock').textContent = stamp(at);
  for (const {value,format} of visibleReadings) {
    const text = format(series.signals,frame);
    if (value.textContent!==text) value.textContent = text;
  }
  showReference(at);
}

function stopFrameUpdates() {
  if (frameCallback!==null) video.cancelVideoFrameCallback(frameCallback);
  frameCallback=null;
}
function markFramePending(pending) {
  sampleBox.setAttribute('aria-busy',String(pending));
  sampleBox.querySelector('h5').textContent=pending?'Finding the selected frame…':'Measurements at this frame';
}
function frameReady() {
  if (!fileFetch && pendingTime===null && !video.seeking && video.readyState>=2) {
    paint(video.currentTime,true);
    markFramePending(false);
  }
}
function followFrames() {
  if (!video.requestVideoFrameCallback || frameCallback!==null || video.paused) return;
  frameCallback=video.requestVideoFrameCallback((_,info)=>{
    frameCallback=null;
    if (pendingTime===null) paint(info.mediaTime);
    followFrames();
  });
}
async function bufferCurrentView() {
  // Static hosts without byte ranges report [0, 0] even for a finite film.
  // A local object URL lets the browser seek within the selected camera file.
  const request=new AbortController();
  fileFetch=request;
  pendingTime=pendingTime ?? video.currentTime;
  resumeAfterLoad=resumeAfterLoad || !video.paused;
  video.pause();
  try {
    const response=await fetch(video.currentSrc,{signal:request.signal,cache:'no-store'});
    if (!response.ok) throw new Error(String(response.status));
    const file=await response.blob();
    if (fileFetch!==request) return;
    fileURL=URL.createObjectURL(file);
    fileFetch=null;
    video.preload='metadata'; video.src=fileURL; video.load();
  } catch {
    if (fileFetch!==request) return;
    fileFetch=null; pendingTime=null;
    const note=get('#case-feedback');
    note.hidden=false; note.textContent='This view currently supports sequential playback only. Play from the beginning or change camera.';
    if (resumeAfterLoad) video.play().catch(()=>{});
    resumeAfterLoad=false; frameReady();
  }
}
function seek(time, play) {
  const end = series ? (series.frame_count-1)/series.fps : (video.duration || run?.simulation_time_s || time);
  time = Math.min(Math.max(0,time),end);
  if (!play) video.pause();
  markFramePending(true);
  paint(time,true);
  if (fileFetch) {pendingTime=time; resumeAfterLoad=play; return;}
  if (video.readyState>=1) {
    pendingTime=null; resumeAfterLoad=false; video.currentTime=time;
  } else {
    pendingTime=time; resumeAfterLoad=play; video.preload='metadata'; video.load();
  }
  if (play) video.play().catch(()=>{});
}
video.addEventListener('loadedmetadata',()=>{
  if (!fileFetch && !fileURL && video.duration>0 && video.seekable.length && video.seekable.end(video.seekable.length-1)===0) {
    bufferCurrentView(); return;
  }
  if (pendingTime!==null) video.currentTime=Math.min(pendingTime,video.duration);
  pendingTime=null;
  if (resumeAfterLoad) video.play().catch(()=>{});
  resumeAfterLoad=false; paint(video.currentTime,true);
});
video.addEventListener('seeking',()=>{
  markFramePending(true);
  // Some WebM decoders stay at EOF after a paused seek to the last frame.
  // Reopen the same view at the requested time if the decoder is still ended.
  if (video.ended && video.currentTime < video.duration - 1/(series?.fps || 25)) {
    pendingTime=video.currentTime;
    resumeAfterLoad=!video.paused;
    video.preload='metadata';
    video.load();
  }
});
video.addEventListener('playing',followFrames);
video.addEventListener('emptied',stopFrameUpdates);
video.addEventListener('pause',()=>{stopFrameUpdates(); paint(pendingTime ?? video.currentTime);});
video.addEventListener('seeked',frameReady);
video.addEventListener('loadeddata',frameReady);
video.addEventListener('timeupdate',()=>{
  if (!video.requestVideoFrameCallback || video.paused || video.ended) paint(pendingTime ?? video.currentTime);
});
video.addEventListener('ended',()=>paint(video.currentTime));
cueButton.addEventListener('click',()=>{
  const cue=cues.get(chapters[chapterIndex]?.id);
  if(cue) seek(cue.time,false);
});

for (const button of views) {
  button.addEventListener('click',()=>{
    const next=button.dataset.humanoidView;
    if(next===view) return;
    markFramePending(true);
    pendingTime=pendingTime ?? video.currentTime;
    resumeAfterLoad=resumeAfterLoad || (!video.paused && !video.ended);
    stopFrameUpdates(); view=next; video.dataset.view=view;
    views.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    get('#humanoid-view-note').textContent=run?.views[view] || button.textContent;
    showReference(pendingTime);
    const ext=video.canPlayType('video/mp4; codecs="avc1.42E01E"') ? 'mp4':'webm';
    if (fileFetch) {fileFetch.abort(); fileFetch=null;}
    video.removeAttribute('poster');
    video.preload='metadata'; video.src=media(view+'.'+ext); video.load();
    if (fileURL) {URL.revokeObjectURL(fileURL); fileURL=null;}
  });
}

function installChapters() {
  const labels = new Map(run.chapters.map(c=>[c.id,c.label]));
  chapters = series ? series.chapters.map(c=>({id:c.id,label:labels.get(c.id),time:c.first_frame/series.fps}))
                    : run.chapters.map(c=>({id:c.id,label:c.label,time:c.time_s}));
  chapterList.replaceChildren();
  for (const c of chapters) {
    const button=document.createElement('button'); button.type='button';
    button.dataset.chapter=c.id; button.setAttribute('aria-controls','humanoid-movie case-stage-title');
    button.append(element('time',stamp(c.time)),element('span',stages[c.id]?.title || c.label));
    button.addEventListener('click',()=>seek(c.time,true)); chapterList.append(button);
  }
}

function installCues() {
  if (!series || !evidence) return;
  const obs=evidence.open_drawer_decision?.observed;
  const lift=side=>evidence.events.find(e=>e.event==='lift' && e.source_support===evidence.verification.native_grasps?.[side]?.source_support);
  const fork=lift('right'), cake=lift('left');
  const release=item=>evidence.events.find(e=>e.event==='release' && e.item===item)?.t;
  const closest=(index,seconds)=>{
    const start=series.chapters[index].first_frame;
    const end=series.chapters[index+1]?.first_frame ?? series.frame_count;
    let nearest=start;
    for (let i=start+1;i<end;i++) if(Math.abs(series.signals.simulation_ms[i]-1000*seconds)<Math.abs(series.signals.simulation_ms[nearest]-1000*seconds)) nearest=i;
    return nearest/series.fps;
  };
  const atWalk=series.chapters.find(c=>c.id==='walk_to_table')?.first_frame;
  const endWalk=series.chapters.find(c=>c.id==='set_fork')?.first_frame;
  const times={
    open_drawer:['the drawer decision',obs?.simulation_s],
    take_fork:['the fork hold',fork && fork.t-fork.hold_duration_s/2],
    close_drawer:['drawer closure',evidence.events.find(e=>e.event==='close')?.t],
    walk_to_table:['the carry',series.signals.simulation_ms[Math.floor((atWalk+endWalk)/2)]/1000],
    set_fork:['fork release',release(fork?.item)],
    take_cake:['the cake hold',cake && cake.t-cake.hold_duration_s/2],
    plate_cake:['cake release',release(cake?.item)],
    inspect:['the final state',series.signals.simulation_ms.at(-1)/1000]
  };
  cues=new Map();
  chapters.forEach((c,i)=>{
    const [label,time]=times[c.id] || [];
    if (Number.isFinite(time)) cues.set(c.id,{label,time:closest(i,time)});
  });
}

function describeRun(report) {
  const plan=report.planner;
  const model=plan.model==='gpt-6.2-astra'?'GPT-6.2-Astra':plan.model;
  get('#case-plan').textContent=model+' arranged '+plan.steps.length+' skills in dependency order and selected a drawer stroke of '+Math.round(100*plan.drawer_fraction)+'%, a lift height of '+Math.round(100*plan.lift_m)+' cm and a step length of '+Math.round(100*plan.step_length_m)+' cm. Inverse kinematics drives the arms and friction at the pads holds the objects.';
  const decision=report.open_drawer_decision;
  if (decision?.observed) {
    const o=decision.observed, action={proceed:'continue to pickup',pull_further:'pull farther',stop:'stop'}[decision.action];
    const support=o.fork_on_drawer?'the drawer still supported the fork':'the fork had lost drawer support';
    get('#case-decision').textContent='At '+o.simulation_s.toFixed(2)+' s the planner read the state again. It requested '+(100*o.requested_travel_m).toFixed(1)+' cm of travel and measured '+(100*o.actual_travel_m).toFixed(2)+' cm. At this point '+support+'. With the handle contact record, it chose to '+action+'.';
  }
  for(const [id,fixture] of [['case-source',report.source_fixture],['case-destination',report.destination_fixture]]) get('#'+id).href='room/?focus='+encodeURIComponent(fixture);
  const v=report.verification;
  get('#case-outcome').textContent=(report.success?'This privileged-policy episode passed. ':'This privileged-policy episode did not pass. ')+'Each check covers the last '+v.terminal_frames+' consecutive samples.';
  const labels={drawer_closed:'Drawer closed',fork_on_table:'Fork on the table at its target',cake_on_saucer:'Cake on the saucer',saucer_supported:'Table supports the saucer',hands_released:'Both hands released',slow:'All three items stable'};
  const terminal=get('#case-terminal'); terminal.replaceChildren();
  for (const [key,passed] of Object.entries(v.terminal)) {
    const item=element('li',(passed?'✓ ':'× ')+(labels[key] || key));
    item.dataset.passed=String(passed);terminal.append(item);
  }
}

async function loadCase() {
  run=await record('episode.json');
  get('#humanoid-view-note').textContent=run.views[view];
  installChapters(); paint(pendingTime ?? video.currentTime,true);
  const [proof,frames]=await Promise.allSettled([
    record(run.run_evidence),run.frame_signals ? record(run.frame_signals) : Promise.resolve(null)
  ]);
  if(proof.status==='fulfilled') {evidence=proof.value;describeRun(evidence);}
  if(frames.status==='fulfilled') series=frames.value;
  if(proof.status==='rejected' || frames.status==='rejected') {
    const text=get('#case-feedback');text.hidden=false;
    text.textContent='Some measurements are unavailable. The full recording is still accessible by chapter.';
  }
  installChapters(); installCues(); paint(pendingTime ?? video.currentTime,true);
  const param=new URLSearchParams(location.search).get('demo_t');
  if (param && location.hash==='#humanoid-demo' && Number.isFinite(Number(param)) && video.paused) {
    video.removeAttribute('poster'); seek(Number(param),false);
  }
}
loadCase().catch(()=>{
  const text=get('#case-feedback');text.hidden=false;
  text.textContent='Chapter data is unavailable. Use the video player to watch the complete recording.';
});
