import { setMovie } from './research-record.js?v=en20261206';

const node = (tag, text, cls) => {
  const e=document.createElement(tag);
  if (text!==undefined) e.textContent=text;
  if (cls) e.className=cls;
  return e;
};

function link(text, href, external=false) {
  const a=node('a',text,'under-link');
  a.href=href;
  if (external) { a.target='_blank'; a.rel='noopener'; }
  return a;
}

function facts(entries) {
  const dl=node('dl',undefined,'lab-facts');
  for (const [label,value] of entries) {
    const row=node('div'); row.append(node('dt',label),node('dd',value)); dl.append(row);
  }
  return dl;
}

// One player per experiment. Changing the case also changes its input, measurements and attribution.
function deck(host, choices, label) {
  const buttons=node('div',undefined,'lab-switch'); buttons.setAttribute('role','group'); buttons.setAttribute('aria-label',label);
  const body=node('div',undefined,'lab-layout');
  const fig=node('figure',undefined,'lab-film');
  let video, activeChoice;
  const caption=node('figcaption');
  const notes=node('div',undefined,'lab-notes');
  fig.append(caption); body.append(fig,notes); host.append(buttons,body);
  const options=choices.map(choice=>{
    const b=node('button',choice.tab); b.type='button'; buttons.append(b);
    b.onclick=()=>select(choice);
    return [b, choice];
  });
  function select(item) {
    if (item===activeChoice) return;
    activeChoice=item;
    for (const [b,c] of options) b.setAttribute('aria-pressed',String(c===item));
    if (video) {
      video.pause();
      video.replaceChildren();
      video.load();
      video.remove();
    }
    video=node('video'); video.controls=true; video.playsInline=true; video.preload='metadata';
    fig.prepend(video);
    video.setAttribute('aria-label',item.title+' recording');
    setMovie(video,item.video);
    caption.textContent=item.caption;
    notes.replaceChildren(node('h3',item.title),node('p',item.description),facts(item.facts));
    if (item.extra) notes.append(item.extra());
  }
  select(choices[0]);
}

function physics(report) {
  const {drawer,microwave,force}=report.physics;
  const fmt=(n)=>n.toFixed(2);
  const source=(name,r)=>()=>link(name+' · Source data ↗',r.source,true);
  const choices=[
    {tab:'Bathroom drawer',title:'Fit the rail on opening, test it on closing',video:drawer.video,
      caption:'Hoi! · bathroom_1_1-2_gripper / object2. Circles mark tracked points in the held-out closing trial.',
      description:'Points on the drawer side are tracked in RGB-D. The opening trial estimates the slide axis. Distances from points in a separate closing trajectory to that axis measure the fit.',
      facts:[['Observed closing travel',fmt(drawer.span_mm)+' mm'],['Held-out path RMSE',fmt(drawer.error_mm)+' mm'],['Scope','Motion geometry of the recorded drawer']],
      extra:source('Hoi!',drawer)},
    {tab:'Microwave door',title:'Estimate a hinge axis from door motion',video:microwave.video,
      caption:'RBO recording and home simulation side by side. The measured angle drives the home replay. The errors below come from separate trials on the original RBO microwave.',
      description:'Motion capture provides a hinge estimate. Two other openings of the same microwave test it. Occlusion degraded a separate RGB-D-only estimate, which was discarded.',
      facts:[['Held-out path RMSE on the source microwave',fmt(microwave.baseline_mm)+' → '+fmt(microwave.fit_mm)+' mm'],['RGB-D-only held-out path RMSE',fmt(microwave.rgbd_mm)+' mm'],['Home simulation video','Measured joint angle replay']],
      extra:source('RBO · Martín-Martín, Eppner and Brock',microwave)},
    {tab:'Drawer force transfer',title:'Does rail resistance transfer to another drawer?',video:force.video,
      caption:'RBO · Held-out cabinet10 sequence. The recording is on the left. The home drawer receives the same measured force on the right.',
      description:'Rail resistance is fitted on cabinet09. Applying the forces from cabinet10 to the home drawer makes the candidate hit its stop too early, so the original home parameters are retained.',
      facts:[['Held-out force RMSE',force.force_n.map(fmt).join(' → ')+' N'],['Home displacement RMSE',force.displacement_mm.map(fmt).join(' → ')+' mm'],['Transfer decision','Retain the original home parameters']],
      extra:source('RBO · Martín-Martín, Eppner and Brock · CC BY 4.0',force)},
  ];
  deck(document.querySelector('#physics-lab'),choices,'Choose a real interaction');
}

fetch(new URL('site.json?v=en20261206',import.meta.url)).then(response=>{
  if (!response.ok) throw new Error('Calibration data could not be loaded');
  return response.json();
}).then(report=>{
  physics(report);
  if (report.isaac) {
    const d=document.querySelector('#isaac-export'); d.hidden=false;
    d.querySelector('img').src=report.isaac.base+'isaac_kitchen.png';
    d.querySelector('.export-download').href=report.isaac.base+'HouseholdTwin.usdz';
    d.querySelector('.export-note').textContent='The same home was opened in Isaac Sim '+report.isaac.runtime+'. The image shows the paused kitchen. Door and drawer limits can be inspected after import. The export contains rigid bodies and joints. Native deformables and their visual skins are available in the MuJoCo scene.';
  }
}).catch(()=>{
  const target=document.querySelector('#physics-lab');
  target.textContent='Real-interaction calibration records are unavailable.';
});
