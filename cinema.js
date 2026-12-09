const film = document.querySelector('.pipeline-film');
const screen = film.querySelector('.pipeline-screen');
const scanLayer = film.querySelector('.pipeline-scan');
const fit = film.querySelector('#film-fit');
const fullscreen = film.querySelector('#film-screen');
const gate = film.querySelector('.pipeline-gate');
const plates = Array.from(gate.querySelectorAll('[data-plate]'));
const stops = Array.from(film.querySelectorAll('[data-film-step]'));
const next = film.querySelector('#film-next');
const prev = film.querySelector('#film-prev');
const play = film.querySelector('.pipeline-play');
const lookInput = film.querySelector('#film-look');
const lookControl = lookInput.closest('label');
const playLabel = film.querySelector('#film-play-label');
const mainTitle = film.querySelector('h1');
const stageTitle = film.querySelector('#pipeline-title');
const count = film.querySelector('#film-count');
const kind = film.querySelector('#film-kind');
const description = film.querySelector('#film-text');
const scan = scanLayer.querySelector('[data-film-track="scan"]');
const robot = gate.querySelector('[data-film-track="robot"]');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const stages = [
  {kind:'RGB-D VIDEO', text:description.textContent},
  {kind:'RGB-D POINT CLOUD', title:'Color point cloud', text:'Drag to move around the table, chairs and window. Notice how the chair backs move relative to the distant sill.'},
  {kind:'MESH TOPOLOGY', title:'Wireframe', text:'The camera returns to its viewpoint in the original video. The nearby table and chairs appear as meshes first, followed by the sofa and back wall.'},
  {kind:'MUJOCO SCENE', title:'Simulation', text:'Textures and lighting reveal the wooden tabletop and upholstered sofa in the assembled room.'},
  {kind:'BIMANUAL GYM', title:'The robot enters', text:'Open the full episode to inspect the grippers, drawer, tableware and walking motion.'},
];
// The interval just after the cloud is reserved for returning the camera to
// the registered mesh pose. Sampling a single timeline keeps rapid reversals continuous.
const returnSpan = .38;
const stageTimes = [0,1,2+returnSpan,3+returnSpan,4+returnSpan];
const entryView = -.8;
let cursor = 0;
let progress = 0;
let lookChoice = reduced.matches ? 0 : entryView;
let physicalView = 0;
let spatialReady = false;
let loadEffects;
let lookRequest = 0;
let target = 0;
let shown = -1;
let animation = null;
let request = 0;
let active = null;
let leavingRobotVideo = false;
let visible = false;
let userPaused = false;
let effects, framing, replay, drag;
let showEntireFrame = false;
let manualFocus = null;
let swallowClick = false;
let sourceRect;
const wideAspect = 16 / 9;
const mediaBase = 'media/pipeline-wide/';
const mediaRevision = '5b567bc6cf';
const media = (name, revision=mediaRevision) => mediaBase + name + '?v=' + revision;
const robotRevision = mediaRevision;
const unit = value => Math.max(0, Math.min(1, value));
const smooth = value => {const t = unit(value); return t * t * (3 - 2 * t);};

function sampleTimeline(position) {
  cursor = position;
  if (position <= 1) {
    progress = position;
    physicalView = lookChoice * smooth((position-.32)/.68);
  } else if (position < 1+returnSpan) {
    progress = 1;
    physicalView = lookChoice * (1-smooth((position-1)/returnSpan));
  } else {
    progress = position-returnSpan;
    physicalView = 0;
  }
}
function syncLook() {
  const canLook = spatialReady && !animation && target===1;
  lookControl.hidden = !canLook;
  film.toggleAttribute('data-orbit',canLook);
  lookInput.value = String(Math.round(lookChoice*100));
}
function setLook(view) {
  if (!spatialReady || animation || target!==1) return;
  lookChoice = Math.max(-1,Math.min(1,view));
  lookInput.value = String(Math.round(lookChoice*100));
  if (!lookRequest) lookRequest = requestAnimationFrame(()=>{
    lookRequest = 0;
    if (!animation && target===1) {sampleTimeline(1);paint();}
  });
}
lookInput.addEventListener('input',()=>setLook(lookInput.valueAsNumber/100));

function trackAt(stage) {return stage === 0 ? scan : stage === 4 ? robot : null;}
function prepare(video) {
  if (!video || video.hasAttribute('src')) return;
  const name = video === scan ? 'input' : 'robot';
  const ext = video.canPlayType('video/mp4; codecs="avc1.42E01E"') ? 'mp4' : 'webm';
  video.muted = true;
  video.src = media(name + '.' + ext, video===robot ? robotRevision : mediaRevision);
  video.load();
}
function syncPlayback() {
  const video = trackAt(target);
  play.hidden = !video || Boolean(animation);
  if (!video) return;
  const name = video === scan ? 'recording' : 'demo';
  const playing = !video.paused && !video.ended;
  const label = (video.ended ? 'Replay ' : playing ? 'Pause ' : 'Play ') + name;
  playLabel.textContent = label;
  play.setAttribute('aria-label', label);
  play.toggleAttribute('data-playing', playing);
}
function resumeVideo(explicit = false) {
  if (!active || !visible || document.hidden || userPaused || animation) return;
  if (reduced.matches && !explicit) return;
  if (active.ended && !explicit) return;
  prepare(active);
  if (active.ended) active.currentTime = 0;
  active.play().catch(syncPlayback);
}
function setVisible(inView) {
  visible = inView;
  if (visible && !document.hidden) resumeVideo();
  else active?.pause();
}
new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {threshold:0}).observe(film);
document.addEventListener('visibilitychange', () => setVisible(visible));
function subjectFocus() {
  if (manualFocus !== null) return manualFocus;
  const path = replay?.portrait_focus_x;
  if (!path?.length) return .5;
  const i = active === robot && progress === 4 ? Math.round(robot.currentTime * replay.fps) : 0;
  return path[Math.min(i,path.length-1)];
}
function positionFrame(registerSource=true) {
  if (!framing) return;
  const {w,h,gw,gh} = framing;
  const x = gw <= w ? (w-gw)/2 : Math.max(w-gw,Math.min(0,w/2-subjectFocus()*gw));
  const y = (h-gh)*.5;
  gate.style.transform = 'translate3d('+x+'px,'+y+'px,0)';
  if (!registerSource) return;
  // The phone overlay uses object-fit:cover. Register its full uncropped sensor rectangle.
  const sw = Math.max(w,h*.75), sh=sw/.75;
  sourceRect = [((w-sw)*.5-x)/gw,((h-sh)*.43-y)/gh,sw/gw,sh/gh];
  effects?.setSourceRect?.(sourceRect);
}
function shape() {
  const w = screen.clientWidth, h = screen.clientHeight;
  const cropsSides = w / h < wideAspect * .80;
  const canFit = cropsSides || w / h > wideAspect * 1.15;
  if (!canFit) showEntireFrame = false;
  const gw = showEntireFrame ? Math.min(w,h*wideAspect) : Math.max(w,h*wideAspect);
  const gh = gw/wideAspect;
  framing = {w,h,gw,gh,cropsSides};
  gate.style.width = gw+'px';
  gate.style.height = gh+'px';
  fit.hidden = !canFit || target === 0;
  fit.textContent = showEntireFrame ? 'Fill screen' : 'Fit full frame';
  fit.setAttribute('aria-pressed', String(showEntireFrame));
  film.toggleAttribute('data-fit',showEntireFrame);
  film.toggleAttribute('data-pannable',cropsSides && !showEntireFrame && target > 0);
  positionFrame();
  effects?.resize();
  paint();
}
function paint() {
  const p = progress;
  scanLayer.style.opacity = 1-smooth((p-.07)/.16);
  for (const el of plates) el.style.opacity = unit(p - (Number(el.dataset.plate) - 1));
  effects?.render(p,physicalView);
  scan.style.opacity = scan.readyState >= 2 ? 1-smooth(p/.115) : 0;
  const robotAlpha = leavingRobotVideo ? smooth((p - 3.83) / .17) : Number(active === robot && p === 4);
  robot.style.opacity = robot.readyState >= 2 && !robot.seeking ? robotAlpha : 0;
}
function label(stage) {
  if (shown === stage) return;
  shown = stage;
  const entry = stages[stage];
  film.dataset.stage = stage;
  mainTitle.hidden = stage !== 0;
  stageTitle.hidden = stage === 0;
  stageTitle.textContent = entry.title || '';
  film.setAttribute('aria-labelledby',stage === 0 ? 'hero-title' : 'pipeline-title');
  kind.textContent = entry.kind;
  count.textContent = '0' + (stage + 1) + ' / 05';
  description.textContent = entry.text;
}
function controls() {
  prev.hidden = target === 0;
  const arrow = document.createElement('span');
  arrow.setAttribute('aria-hidden','true');
  arrow.textContent = target === 4 ? '↺' : '→';
  next.replaceChildren(document.createTextNode(target === 4 ? 'Start again ' : 'Next · ' + stops[target+1].textContent + ' '),arrow);
  for (const [i, button] of stops.entries()) {
    button.setAttribute('aria-pressed',String(i === target));
    button.toggleAttribute('data-past', i < target);
  }
  syncPlayback();
}
function settle() {
  if (target===0) lookChoice=reduced.matches?0:entryView;
  sampleTimeline(stageTimes[target]);
  animation = null;
  film.removeAttribute('aria-busy');
  delete film.dataset.transitioning;
  film.dataset.settled = target;
  label(target);
  const video = trackAt(target);
  if (video !== active && video) {
    prepare(video);
    if (video.readyState >= 1 && video.currentTime > 0) video.currentTime = 0;
  }
  active = video;
  syncLook();
  leavingRobotVideo = false;
  paint();
  syncPlayback();
  resumeVideo();
}
function tick(now) {
  if (!animation) return;
  const t = unit((now - animation.start) / animation.duration);
  if (t === 1) {settle();return;}
  sampleTimeline(animation.from + (stageTimes[target]-animation.from)*smooth(t));
  paint();
  label(Math.round(progress));
  request = requestAnimationFrame(tick);
}
function selectStage(stage) {
  stage = Math.max(0,Math.min(stages.length - 1,stage));
  if (stage === target) return;
  cancelAnimationFrame(request);
  if (active === robot) leavingRobotVideo = true;
  else if (stage > progress) leavingRobotVideo = false;
  active?.pause();
  active = null;
  target = stage;
  if (stage === 0) {showEntireFrame = false;manualFocus = null;}
  shape();
  userPaused = false;
  if (target>1 && cursor===1 && Math.abs(lookChoice)<.01) sampleTimeline(1+returnSpan);
  const distance = Math.abs(stageTimes[target]-cursor);
  if (reduced.matches || distance < .002) {
    settle();
  } else {
    const spansCloud = Math.min(stageTimes[target],cursor)<1+returnSpan;
    const step = {from:cursor,start:performance.now(),duration:Math.min(3900,
      (Math.min(stageTimes[target],cursor)<1 ? 2450 : spansCloud ? 1960 : 1400) * Math.sqrt(distance))};
    animation = step;
    film.dataset.transitioning = '';
    delete film.dataset.settled;
    syncLook();
    if (trackAt(target)) prepare(trackAt(target));
    const start = () => {
      if (animation!==step) return;
      film.removeAttribute('aria-busy');
      step.start=performance.now();
      request=requestAnimationFrame(tick);
    };
    // An immediate first click on a cold load still gets the 3D reveal.
    if (target===1 && cursor===0 && !spatialReady && loadEffects) {
      film.setAttribute('aria-busy','true');
      const fallback=setTimeout(start,1500);
      loadEffects.finally(()=>{if (film.getAttribute('aria-busy')==='true') {clearTimeout(fallback);start();}});
    } else start();
  }
  controls();
}
function advance() {selectStage(target === 4 ? 0 : target + 1);}
next.addEventListener('click',advance);
prev.addEventListener('click',()=>selectStage(target-1));
for (const [i,button] of stops.entries()) button.addEventListener('click',()=>selectStage(i));
screen.addEventListener('click',event=>{
  if (swallowClick) {swallowClick = false;return;}
  if (event.target.closest('a,button,nav,label,input,.pipeline-copy') || window.getSelection()?.toString()) return;
  advance();
});
film.addEventListener('keydown',event=>{
  if (event.target===lookInput || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    selectStage(target + (event.key === 'ArrowRight' ? 1 : -1));
  }
});
play.addEventListener('click',()=>{
  if (!active) return;
  if (!active.paused && !active.ended) {userPaused = true;active.pause();}
  else {userPaused = false;resumeVideo(true);}
});
for (const v of [scan,robot]) {
  for (const name of ['play','pause','ended','error']) v.addEventListener(name,syncPlayback);
  for (const name of ['loadeddata','playing','seeked']) v.addEventListener(name,paint);
}
reduced.addEventListener('change',()=>{
  if (reduced.matches) {
    lookChoice=0;sampleTimeline(cursor);paint();syncLook();
    if (animation) {cancelAnimationFrame(request);settle();}
    active?.pause();
  }
});
fit.addEventListener('click',()=>{
  showEntireFrame = !showEntireFrame;
  manualFocus = null;
  shape();
});
const fullscreenApi = film.requestFullscreen || film.webkitRequestFullscreen;
if (fullscreenApi && (document.fullscreenEnabled ?? document.webkitFullscreenEnabled)) {
  fullscreen.hidden = false;
  const sync = () => {
    const opened = (document.fullscreenElement || document.webkitFullscreenElement) === film;
    fullscreen.textContent = opened ? 'Exit full screen' : 'Full screen';
    fullscreen.setAttribute('aria-pressed',String(opened));
    shape();
  };
  function exitFull() {
    if ((document.fullscreenElement || document.webkitFullscreenElement) === film) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    }
  }
  fullscreen.addEventListener('click',()=>{
    if (document.fullscreenElement || document.webkitFullscreenElement) exitFull();
    else Promise.resolve(fullscreenApi.call(film)).catch(sync);
  });
  for (const event of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(event,sync);
  film.addEventListener('click',event=>{if(event.target.closest('a')) exitFull();});
}
gate.addEventListener('pointerdown',event=>{
  swallowClick=false;
  const orbit = film.hasAttribute('data-orbit');
  if (!event.isPrimary || event.button!==0 || animation || (!orbit && !film.hasAttribute('data-pannable'))) return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,focus:subjectFocus(),view:lookChoice,orbit,moved:false};
});
gate.addEventListener('pointermove',event=>{
  if (!drag || drag.id!==event.pointerId) return;
  const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
  if (!drag.moved) {
    if (Math.abs(dy)>8 && Math.abs(dy)>Math.abs(dx)) {drag=null;return;}
    if (Math.abs(dx)<8) return;
    gate.setPointerCapture(event.pointerId);
    drag.moved=true;
  }
  if (drag.orbit) {
    setLook(drag.view - dx / Math.min(300,framing.w*.48));
    return;
  }
  const half=framing.w/(2*framing.gw);
  manualFocus=Math.max(half,Math.min(1-half,drag.focus-dx/framing.gw));
  positionFrame();
});
function endDrag() {
  if (drag?.moved) {
    swallowClick=true;
    setTimeout(()=>{swallowClick=false;},250);
  }
  drag=null;
}
gate.addEventListener('pointerup',endDrag);
gate.addEventListener('pointercancel',endDrag);
gate.addEventListener('pointerleave',()=>{if(!drag?.moved) drag=null;});
function trackSubject() {
  if (active===robot && framing?.cropsSides && !showEntireFrame && manualFocus===null) positionFrame(false);
}
if ('requestVideoFrameCallback' in robot) {
  const track = () => {trackSubject();robot.requestVideoFrameCallback(track);};
  robot.requestVideoFrameCallback(track);
} else robot.addEventListener('timeupdate',trackSubject);
fetch(media('replay.json',robotRevision)).then(r=>r.ok?r.json():null).then(meta=>{
  replay=meta;positionFrame();
}).catch(()=>{});
new ResizeObserver(shape).observe(screen);
shape();settle();controls();
loadEffects=import('./pipeline-effects.js?v=depth-room3').then(({createPipelineEffects})=>{
  effects = createPipelineEffects(gate.querySelector('canvas'),{
    base:mediaBase,sourcePhoto:mediaBase+'input.jpg',sourcePoints:mediaBase+'source-points.bin',
    registration:'registration.json',spatial:'cloud-orbit.json',mediaRevision,
    onFrameAvailable(available) {
      gate.toggleAttribute('data-compositor',available);
      spatialReady=available && Boolean(effects?.spatialReady);
      syncLook();paint();
    },
  });
  effects.setSourceRect?.(sourceRect);
  effects.render(progress,physicalView);
  return effects.ready;
}).catch(()=>{gate.removeAttribute('data-compositor');});
