const shots = {
  living: {title:'Living room from the entry', time:7.11, stamp:'00:07', description:'Compare the positions of the dining table, sofa back and windowsill. The chair backs also reveal where foreground objects obscure the room.'},
  kitchen: {title:'Sink and counter', time:123.98, stamp:'02:04', description:'Compare the window above the sink, the counter edge and the objects against the wall. This viewpoint also shows daylight and surface reflections.'},
  curtain: {title:'Patio window and curtains', time:77.24, stamp:'01:17', description:'Compare the folds, tiebacks and light beyond the window. Open the interactive Gym to see how the curtains deform when pulled and released.'},
};
const split = document.querySelector('#split');
const photo = document.querySelector('#compare-photo');
const real = document.querySelector('#real-photo');
const sim = document.querySelector('#sim-photo');
const caption = document.querySelector('#shot-caption');
let selected = 'living';
split.addEventListener('input',()=>{
  photo.style.setProperty('--split', split.value+'%');
  split.setAttribute('aria-valuetext','Phone recording: '+split.value+'%');
});
const picks = [...document.querySelectorAll('[data-shot]')];
for (const button of picks) {
  button.addEventListener('click',()=>{
    selected = button.dataset.shot;
    const shot=shots[selected];
    real.src = 'media/scene/'+selected+'-real.webp';
    sim.src = 'media/scene/'+selected+'-sim.webp';
    real.alt = shot.title+', phone recording';
    sim.alt = shot.title+', matched reconstruction';
    caption.textContent = shot.title+' · '+shot.stamp;
    document.querySelector('#shot-title').textContent=shot.title;
    document.querySelector('#shot-description').textContent=shot.description;
    document.querySelector('#shot-time').textContent=shot.stamp;
    for (const other of picks) other.setAttribute('aria-pressed', String(other === button));
  });
}
const dialog = document.querySelector('#film-dialog');
const film = document.querySelector('#full-film');
let startAt=0;
film.addEventListener('loadedmetadata',()=>{film.currentTime=startAt;});
for (const link of document.querySelectorAll('[data-film]')) {
  link.addEventListener('click',event=>{
    if (event.ctrlKey || event.metaKey || event.shiftKey || typeof dialog.showModal!=='function') return;
    event.preventDefault();
    startAt=link.dataset.film==='shot' ? shots[selected].time : 0;
    dialog.showModal();
    const ext=film.canPlayType('video/mp4; codecs="avc1.42E01E"')?'mp4':'webm';
    if (!film.hasAttribute('src')) film.src='room/comparison/full-walk.'+ext+'?v=site-en';
    if(film.readyState>=1) film.currentTime=startAt;
    film.play().catch(()=>{});
  });
}
document.querySelector('#close-film').addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>film.pause());
dialog.addEventListener('click',event=>{
  const r=dialog.getBoundingClientRect();
  if(event.target===dialog && (event.clientX<r.left || event.clientX>r.right || event.clientY<r.top || event.clientY>r.bottom)) dialog.close();
});

const header=document.querySelector('.masthead');
const menu=document.querySelector('.menu-toggle');
const dots=document.querySelector('.chapter-dots');
const links=[...document.querySelectorAll('.main-nav a[href^="#"],.chapter-dots a')];
const sections=[...document.querySelectorAll('main > section[aria-labelledby]')].filter(section=>links.some(link=>link.hash==='#'+section.id));
const overview=document.querySelector('#abstract');
let ticking=false;
function keepHeaderInSync(){
  ticking=false;
  const headerVisible=overview.getBoundingClientRect().top<=header.offsetHeight+18;
  header.inert=!headerVisible;
  header.setAttribute('aria-hidden',String(!headerVisible));
  if (!headerVisible) menu.setAttribute('aria-expanded','false');
  const here=sections.filter(s=>s.getBoundingClientRect().top<=innerHeight*.42).at(-1);
  dots.hidden=!here;
  for (const link of links) {
    if(here && link.hash==='#'+here.id) link.setAttribute('aria-current','location');
    else link.removeAttribute('aria-current');
  }
}
function headerOnNextFrame(){
  if(ticking)return;
  ticking=true;
  requestAnimationFrame(keepHeaderInSync);
}
menu.addEventListener('click',()=>menu.setAttribute('aria-expanded',String(menu.getAttribute('aria-expanded')!=='true')));
document.addEventListener('click',e=>{if(e.target.closest('a') || !header.contains(e.target)) menu.setAttribute('aria-expanded','false');});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape' && menu.getAttribute('aria-expanded')==='true'){
    menu.setAttribute('aria-expanded','false');menu.focus();
  }
});
addEventListener('scroll',headerOnNextFrame,{passive:true});
addEventListener('resize',headerOnNextFrame);
addEventListener('pageshow',headerOnNextFrame);
keepHeaderInSync();
