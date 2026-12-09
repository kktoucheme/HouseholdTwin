// The catalogue contains the task instance written at reset, including its predicate tree.
const element = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== null && text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
const unique = values => [...new Set(values)];
const roleIds = test => unique([...(test.args || []), ...(test.conditions || []).flatMap(roleIds),
  ...(test.condition ? roleIds(test.condition) : [])]);
const leaves = test => test.conditions ? test.conditions.flatMap(leaves) : [test.op];
const centimetres = metres => Number((100 * metres).toFixed(1)) + ' cm';
const initialNames = {'kitchen base cabinet worktop':'kitchen counter','kitchen base cabinet cabinet bottom':'base cabinet floor','side console tabletop':'entry console top'};
const phases = {place:'Place',pick:'Grasp',open:'Open',close:'Close',arrange:'Arrange',turn:'Turn',transport:'Carry'};
const types = {cavity:'storage compartment',joint:'movable joint',surface:'support surface',metal_utensil:'metal utensil'};
function describe(test, labels) {
  const args = (test.args || []).map(id => labels.get(id) || id);
  const [a, b, c] = args;
  const distance = () => centimetres(test.distance);
  const movingPart = name => name.replace(/ (edge grasp region|compartment)$/, '');
  switch (test.op) {
    case 'all':
    case 'any': {
      const operator = test.op;
      const flatten = node => node.op === operator ? node.conditions.flatMap(flatten) : [node];
      return unique(flatten(test).map(node => {
        const phrase = describe(node, labels);
        return node.conditions ? '(' + phrase + ')' : phrase;
      })).join(operator === 'all' ? ' and ' : ' or ');
    }
    case 'on': return 'the ' + a + ' rests on the ' + b;
    case 'inside': return 'the ' + a + ' is inside the ' + b;
    case 'outside': return 'the ' + a + ' is outside the ' + b;
    case 'off': return 'the ' + a + ' is off the ' + b;
    case 'released': return 'the gripper has released the ' + a;
    case 'gripper_far': return 'the gripper center is more than ' + centimetres(test.distance ?? .15) + ' from the ' + a;
    case 'grasp_contact': return 'the gripper has grasp contact with the ' + a;
    case 'touched': return 'the robot has touched the ' + a;
    case 'joint_closed': return 'the ' + movingPart(a) + ' is within 5% of fully closed';
    case 'joint_open': return 'the ' + movingPart(a) + ' has opened at least 65% of its travel';
    case 'interlocked_start': return 'the ' + movingPart(b) + ' stays closed while the robot touches and turns the ' + a + ' to start';
    case 'lifted': return 'the ' + a + ' is at least ' + centimetres(test.clearance ?? .06) + ' above ' + (b ? 'the ' + b : 'its starting position');
    case 'near_xy': return 'the ' + a + ' is within ' + distance() + ' horizontally of the ' + b;
    case 'near_object': return 'the ' + a + ' is within ' + distance() + ' of the ' + b + ' in 3D';
    case 'near_region': return 'the ' + a + ' lies within ' + distance() + ' in the plane of the ' + b;
    case 'aligned_on': return 'the ' + a + ' and ' + b + ' are within 20 cm and 5 cm along the two local axes of the ' + c;
    case 'equal_portions': return 'the ' + a + ' and ' + b + ' each hold half the ice cubes, with each cube in exactly one glass';
    case 'same_drawer_side': return 'the ' + a + ' and ' + b + ' are close together on the same side of the ' + c;
    case 'opposite_drawer_sides': return 'the ' + a + ' and ' + b + ' are on opposite sides of the ' + c;
    case 'beside': return 'the ' + a + ' is next to the ' + b + ' in the local frame of the ' + c;
    case 'paired_settings': return 'each glass is beside a different plate on the ' + args[4];
    default: return test.op + ' (' + args.join(', ') + ')';
  }
}

function skill(test) {
  const ops = leaves(test);
  const tags = [
    ['interlocked_start','Interlock'],['joint_open','Open'],['joint_closed','Close'],['equal_portions','Divide'],
    ['paired_settings','Match settings'],['opposite_drawer_sides','Separate'],['same_drawer_side','Sort'],
    ['aligned_on','Align'],['beside','Pair'],['lifted','Lift'],['grasp_contact','Grasp'],
    ['inside','Contain'],['on','Support'],['near_region','Position'],['near_xy','Group'],['near_object','Approach'],
    ['released','Release'],['gripper_far','Withdraw'],['touched','Touch']
  ];
  return tags.filter(([op]) => ops.includes(op)).map(([,label]) => label);
}

function tracePlan(canvas, layout, roles, activeIds, fixtureNames) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.scale(ratio, ratio);
  const pts = layout.rooms.flatMap(room => room.triangles.flat());
  // Fit the room along its principal axis. Furniture, markers and the metre bar use the same transform.
  const coords = [...new Map(pts.map(p => [p.join(','), p])).values()];
  const mean = [0,1].map(d => coords.reduce((s,p) => s+p[d],0)/coords.length);
  let xx = 0, yy = 0, xy = 0;
  for (const [x,y] of coords) {
    xx += (x-mean[0])**2; yy += (y-mean[1])**2; xy += (x-mean[0])*(y-mean[1]);
  }
  const angle = Math.atan2(2*xy,xx-yy)/2, cos = Math.cos(angle), sin = Math.sin(angle);
  const rotate = ([x,y]) => [x*cos+y*sin,x*sin-y*cos];
  const projected = [...coords,...roles.map(r => r.xy)].map(rotate);
  const lo = [0,1].map(d => Math.min(...projected.map(p => p[d])));
  const hi = [0,1].map(d => Math.max(...projected.map(p => p[d])));
  const scale = Math.min((width-52)/(hi[0]-lo[0]),(height-43)/(hi[1]-lo[1]));
  const pos = p => rotate(p).map((v,i) => (v-(hi[i]+lo[i])/2)*scale+[width,height][i]/2);
  function polygon(points) {
    const [first,...rest] = points.map(pos);
    ctx.beginPath(); ctx.moveTo(...first);
    for (const q of rest) ctx.lineTo(...q);
    ctx.closePath();
  }
  for (const [index,room] of layout.rooms.entries()) {
    const edges = new Map();
    ctx.fillStyle = index ? '#e6e9df' : '#e1e5d6';
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1;
    for (const triangle of room.triangles) {
      polygon(triangle); ctx.fill(); ctx.stroke();
      triangle.forEach((a,i) => {
        const b=triangle[(i+1)%triangle.length], key=[a.join(','),b.join(',')].sort().join('|');
        if (edges.has(key)) edges.delete(key); else edges.set(key,[a,b]);
      });
    }
    ctx.strokeStyle='#708071'; ctx.lineWidth=1.35; ctx.beginPath();
    for (const [a,b] of edges.values()) {ctx.moveTo(...pos(a));ctx.lineTo(...pos(b));}
    ctx.stroke();
  }
  const fixtures = new Set(roles.filter(r=>activeIds.has(r.role)).map(r=>r.fixture));
  for (const f of layout.furniture) {
    const rad=f.yaw*Math.PI/180, cs=Math.cos(rad), sn=Math.sin(rad);
    const corners=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>{
      const x=a*f.size[0]/2, y=b*f.size[1]/2;
      return [f.xy[0]+x*cs-y*sn,f.xy[1]+x*sn+y*cs];
    });
    polygon(corners); ctx.fillStyle=fixtures.has(f.id)?'#a1b59d':'#c4cec2';ctx.fill();
    ctx.strokeStyle=fixtures.has(f.id)?'#527462':'#9aab9f';ctx.lineWidth=.85;ctx.stroke();
  }
  ctx.font='500 11px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  const roomNames={kitchen_dining_area:'Kitchen / dining',living_area:'Living area'};
  for(const room of layout.rooms) {
    const label=roomNames[room.name];
    if(!label) continue;
    let total=0,sx=0,sy=0;
    for(const [a,b,c] of room.triangles) {
      const area=Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]));
      total+=area;sx+=area*(a[0]+b[0]+c[0])/3;sy+=area*(a[1]+b[1]+c[1])/3;
    }
    if(total) {
      const [x,y]=pos([sx/total,sy/total]);
      ctx.strokeStyle='#edf1e5';ctx.lineWidth=3;ctx.strokeText(label,x,y);
      ctx.fillStyle='#405948';ctx.fillText(label,x,y);
    }
  }
  const clusters=[];
  roles.forEach((r,i)=>{
    const [x,y]=pos(r.xy);
    if (!activeIds.has(r.role)) {
      ctx.beginPath();ctx.arc(x,y,2.8,0,Math.PI*2);ctx.fillStyle='#65796b';ctx.fill();return;
    }
    const nearby=clusters.find(p=>Math.hypot(p.x-x,p.y-y)<17);
    if(nearby) nearby.ids.push(i+1); else clusters.push({x,y,ids:[i+1]});
  });
  if(width>=430) {
    ctx.font='500 12px system-ui';
    for(const side of [-1,1]) {
      let lastY=-16;
      for(const group of clusters.filter(g=>(g.x<width/2?-1:1)===side).sort((a,b)=>a.y-b.y)) {
        const members=group.ids.map(i=>roles[i-1]), owners=unique(members.map(r=>r.fixture));
        let label=members.length>1 && owners.length===1 && owners[0] ? fixtureNames.get(owners[0]) : members[0].label;
        if(members.length>1 && (!owners[0] || owners.length>1)) label+=' + '+(members.length-1);
        const labelWidth=ctx.measureText(label).width;
        const end=side<0?Math.max(12+labelWidth,group.x-52):Math.min(width-12-labelWidth,group.x+52);
        const y=Math.min(height-19,Math.max(15,group.y-10,lastY+18));lastY=y;
        ctx.strokeStyle='#9a795c';ctx.lineWidth=.8;ctx.beginPath();
        ctx.moveTo(group.x,group.y);ctx.lineTo(end-4*side,y);ctx.stroke();
        ctx.textAlign=side<0?'right':'left';ctx.textBaseline='middle';
        ctx.lineWidth=3;ctx.strokeStyle='#f1f3e9';ctx.strokeText(label,end,y);
        ctx.fillStyle='#66492f';ctx.fillText(label,end,y);
      }
    }
  }
  ctx.font='600 12px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';
  for (const {x,y,ids} of clusters) {
    const text=ids.join('·'), radius=Math.max(11,ctx.measureText(text).width/2+5);
    ctx.beginPath();ctx.roundRect(x-radius,y-11,radius*2,22,11);
    ctx.fillStyle='#98512e';ctx.fill();ctx.strokeStyle='#fcf9f1';ctx.lineWidth=2;ctx.stroke();
    ctx.fillStyle='#fff';ctx.fillText(text,x,y);
  }
  ctx.strokeStyle='#55645b';ctx.fillStyle=ctx.strokeStyle;ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(13,height-15);ctx.lineTo(13,height-11);ctx.lineTo(13+scale,height-11);ctx.lineTo(13+scale,height-15);ctx.stroke();
  ctx.font='10px system-ui';ctx.textAlign='left';ctx.fillText('1 m',13,height-23);
}

function mount(catalog) {
  const $ = selector => document.querySelector('#tasks '+selector);
  const tasks=catalog.tasks, categories=unique(tasks.map(t=>t.category));
  const category=$('#task-category'), fixture=$('#task-facility'), picker=$('#task-picker');
  const stages=$('#task-stages'), map=$('#task-map'), detail=$('#stage-detail'), mapping=$('#role-rows');
  let task, stage, activeIds=new Set(), fixtureNames=new Map();
  const option=(value,label)=>new Option(label,value);
  const stageIndex=id=>task.stages.findIndex(n=>n.id===id)+1;
  const stageName=id=>task.stages[stageIndex(id)-1].label;
  categories.forEach(c=>category.add(option(c,c)));
  const candidates=()=>tasks.filter(t=>!category.value || category.value===t.category);
  function fillFilters() {
    const previous=fixture.value, facilities=new Map(candidates().flatMap(t=>t.fixtures.map(f=>[f.id,f.label])));
    fixture.replaceChildren(option('','All fixtures'),...[...facilities].map(([id,label])=>option(id,label)));
    if(facilities.has(previous)) fixture.value=previous;
    const choices=candidates().filter(t=>!fixture.value || t.fixtures.some(f=>f.id===fixture.value));
    picker.replaceChildren(...choices.map(t=>option(t.id,t.title)));
    $('#task-count').textContent=choices.length+' / '+tasks.length+' tasks';
    if(choices.includes(task)) picker.value=task.id;
    return choices;
  }
  function share() {
    const u=new URL(location.href);u.searchParams.set('task',task.id);
    if(stage===task.stages[0]) u.searchParams.delete('stage'); else u.searchParams.set('stage',stage.id);
    u.hash='tasks';history.replaceState(history.state,'',u);
  }
  function resetPhoto() {
    const image=$('#reset-still');
    if($('#reset-photo').open) {image.src=task.preview;image.alt=task.title+' at reset';}
    else image.removeAttribute('src');
  }
  $('#reset-photo').addEventListener('toggle',resetPhoto);
  function locationText(r) {
    if(r.initial) return (r.initial.relation==='on'?'Starting surface · ':'Starting container · ')+(initialNames[r.initial.target] || r.initial.target);
    const owner=task.fixtures.find(f=>f.id===r.fixture);
    return owner ? owner.label+' · '+({support:'support surface',containment:'storage region',grasp:'grasp region'}[r.kind] || 'fixture part') : (r.origin==='scan'?'object from the video':'portable prop');
  }
  function showStage(id, writeUrl=false) {
    stage=task.stages.find(s=>s.id===id) || task.stages[0];
    activeIds=new Set(roleIds(stage.predicate));
    for(const b of stages.querySelectorAll('button')) b.setAttribute('aria-pressed',String(b.dataset.id===stage.id));
    const labels=new Map(task.roles.map(r=>[r.role,r.label]));
    const title=element('h4',stageIndex(stage.id)+' · '+stage.label);
    const tags=element('div',null,'skill-tags');
    tags.append(element('span','Action · '+(phases[stage.phase] || stage.phase),'action-phase'));
    for(const s of skill(stage.predicate)) if(s!==phases[stage.phase]) tags.append(element('span',s));
    const evidence=element('p',describe(stage.predicate,labels)+'.','stage-evidence');
    const timing='The condition must hold for '+stage.dwell_s+' s to count.';
    const transition=stage.require_transition?' It must become true after this step is enabled.':'';
    detail.replaceChildren(title,tags,evidence,element('p',timing+transition,'stage-time'));
    mapping.replaceChildren();
    task.roles.forEach((r,i)=>{
      const row=element('tr'); row.dataset.active=String(activeIds.has(r.role));
      const code=element('th');code.scope='row'; code.append(element('span',String(i+1),'role-index'),element('span',types[r.requires] || r.requires.replaceAll('_',' '),'role-type'),element('code',r.role));
      const val=element('td',r.label);const where=element('td',locationText(r));row.append(code,val,where);mapping.append(row);
    });
    tracePlan(map,catalog.layouts[task.layout],task.roles,activeIds,fixtureNames);
    const bound=task.roles.filter(r=>activeIds.has(r.role)).map(r=>{
      const item=element('span');
      item.append(element('code',r.role),' → '+r.label);
      return item;
    });
    $('#map-active').replaceChildren(...bound);
    if(writeUrl) share();
  }
  function selectTask(chosen, selectedStage, writeUrl=false) {
    task=chosen;fixtureNames=new Map(task.fixtures.map(f=>[f.id,f.label]));picker.value=task.id;resetPhoto();
    $('#task-family').textContent=task.name; $('#task-name').textContent=task.title;
    $('#task-instruction').textContent=task.brief;
    const source=$('#task-source');source.hidden=!task.source;
    if(task.source) {
      source.href=task.source;
      source.textContent=task.id.startsWith('ht_')?'Related task template ↗':'Original task definition ↗';
    } else source.removeAttribute('href');
    const fixtures=$('#bound-fixtures');fixtures.replaceChildren();
    for(const f of task.fixtures) {
      const a=element('a',f.label+' ↗');a.href='room/?focus='+encodeURIComponent(f.id);
      a.target='_blank';a.rel='noopener';a.setAttribute('aria-label','Locate '+f.label+' in the 3D home');fixtures.append(a);
    }
    stages.replaceChildren();
    for(const [i,s] of task.stages.entries()) {
      const li=element('li'),b=element('button');b.type='button';b.dataset.id=s.id;b.setAttribute('aria-controls','stage-detail');
      const num=element('span',String(i+1),'stage-index');
      const name=element('span',s.label,'stage-name');
      const prerequisites=s.after.length?'After '+s.after.map(stageIndex).join(' + '):'Ready at reset';
      b.append(num,name,element('small',prerequisites));b.onclick=()=>showStage(s.id,true);li.append(b);stages.append(li);
    }
    const labels=new Map(task.roles.map(r=>[r.role,r.label]));
    $('#task-rule').textContent=task.terminal_goals_only?'All conditions below must hold at the end. Stage labels record progress separately.':'All steps must be complete and the following conditions must hold at the end.';
    $('#initial-rules').replaceChildren(...task.initial_conditions.map(p=>element('li',describe(p,labels))));
    const endpoint=document.documentElement.dataset.robotUrl;
    const consoleLink=$('#task-controller');
    if(endpoint) {
      const url=new URL(endpoint);url.searchParams.set('task',task.id);
      consoleLink.href=url.href;consoleLink.hidden=false;
    }
    const final=$('#task-final');final.replaceChildren(...task.final.map(p=>element('li',describe(p,labels))));
    for(const g of task.guards) {
      if(g.op==='holds_between') final.append(element('li','Between “'+stageName(g.after_node)+'” and “'+stageName(g.until_node)+'”, the following must stay true: '+describe(g.condition,labels)+'.'));
    }
    showStage(selectedStage,writeUrl);
  }
  function filtered() {
    const choices=fillFilters(); selectTask(choices.find(t=>t===task) || choices[0],undefined,true);
  }
  category.addEventListener('change',()=>{fixture.value='';filtered();});
  fixture.addEventListener('change',filtered);
  picker.addEventListener('change',()=>selectTask(tasks.find(t=>t.id===picker.value),undefined,true));
  const params=new URLSearchParams(location.search);
  fillFilters();selectTask(tasks.find(t=>t.id===params.get('task')) || tasks.find(t=>t.id==='rc_steam_in_microwave') || tasks[0], params.get('stage'));
  if(window.ResizeObserver) new ResizeObserver(()=>tracePlan(map,catalog.layouts[task.layout],task.roles,activeIds,fixtureNames)).observe(map);
}
fetch(new URL('tasks.json?v=en20261206',import.meta.url)).then(r=>{
  if(!r.ok) throw new Error('Could not read the task definitions');
  return r.json();
}).then(mount).catch(error=>{
  const notice=element('p','Task definitions are unavailable.');const download=element('a','Open the task catalog');download.href='tasks.json';
  notice.append(' ',download);document.querySelector('#tasks-workbench').replaceChildren(notice);
  console.error(error);
});
