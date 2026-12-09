import {installUpholsteryOcclusion} from './soft_contact.js';
import {installWindowScenery} from './window_scenery.js';
import * as THREE from 'three';

export function visiblePartAt(hits,findPart) {
  for(const hit of hits){
    let node=hit.object;
    while(node && node.visible)node=node.parent;
    if(node)continue;
    const material=Array.isArray(hit.object.material)?hit.object.material[hit.face?.materialIndex]:hit.object.material;
    if(!material?.visible || material.opacity===0)continue;
    const part=findPart(hit.object);
    if(part)return part;
    if(!material.transparent || material.opacity>.65)return null;
  }
  return null;
}

async function installJointMotion(room, manifest) {
  const native = manifest.articulations || [];
  const replaced = new Set(), clips = [], bindings = new Map();
  room.scene.updateMatrixWorld(true);
  for (const joint of native) {
    const asset = room.scene.getObjectByName(joint.asset);
    const node = typeof joint.node === 'number' ? await room.parser.getDependency('node',joint.node) : asset?.getObjectByName(joint.node);
    if (!node?.parent) throw Error('Missing visual part for joint ' + joint.joint);
    // Conjugate the native world motion into the authored parent frame. Keep any
    // original non-uniform scale on either side of the moving pivot exactly.
    const parent=node.parent, origin=new THREE.Matrix4().makeTranslation(...joint.anchor);
    const pivot=new THREE.Group(), motion=new THREE.Group(), rest=new THREE.Group();
    pivot.matrixAutoUpdate=rest.matrixAutoUpdate=false;
    pivot.matrix.copy(parent.matrixWorld).invert().multiply(origin);
    rest.matrix.copy(origin).invert().multiply(parent.matrixWorld);
    parent.add(pivot); pivot.add(motion); motion.add(rest); rest.add(node);
    pivot.updateWorldMatrix(false,true);
    replaced.add(node);
    const [low,high]=joint.limits, axis=new THREE.Vector3(...joint.axis).normalize();
    const delta=Math.abs(high-joint.initial)>=Math.abs(low-joint.initial) ? high-joint.initial : low-joint.initial;
    const steps=Math.max(1,Math.ceil(Math.abs(delta)/(Math.PI/2)));
    const times=Array.from({length:steps+1},(_,i)=>i/steps);
    const hinge=joint.kind==='hinge';
    const values=times.flatMap(t=>hinge ? new THREE.Quaternion().setFromAxisAngle(axis,delta*t).toArray() : axis.clone().multiplyScalar(delta*t).toArray());
    const track=hinge ? new THREE.QuaternionKeyframeTrack(motion.uuid+'.quaternion',times,values) :
                       new THREE.VectorKeyframeTrack(motion.uuid+'.position',times,values);
    const clip=new THREE.AnimationClip(joint.label,1,[track]);
    clip.htJoint=joint; clip.htTravel=delta;
    clips.push(clip); bindings.set(joint.joint,{motion,clip});
  }
  // Preserve unrelated authored animation tracks. The native joint is the sole
  // source of motion for any covered node, including former open-and-return clips.
  room.animations=room.animations.flatMap(clip=>{
    const tracks=clip.tracks.filter(track=>!replaced.has(THREE.PropertyBinding.findNode(room.scene,THREE.PropertyBinding.parseTrackName(track.name).nodeName)));
    return tracks.length===clip.tracks.length ? [clip] : tracks.length ? [new THREE.AnimationClip(clip.name,clip.duration,tracks)] : [];
  }).concat(clips);
  room.scene.userData.htJoints=bindings;
  room.scene.userData.htViews=manifest.inspection_views || {};
}

export function loadFurnishedRoom(loader, url, ready, progress, fail) {
  Promise.all([loader.loadAsync(url, progress), fetch('manifest.json').then(r => r.json())])
    .then(async ([room, manifest]) => {
      for (const [name, pose] of Object.entries(manifest.capture_placements)) {
        const node = room.scene.getObjectByName(name);
        if (!node) throw Error('Object not found in the scene: ' + name);
        const [x,y,z] = pose.translation_world_m;
        node.position.add(new THREE.Vector3(x,z,-y));
        node.updateMatrix();
      }
      const params = new URLSearchParams(location.search);
      const profile = manifest.capture_view;
      const taskNames = new Set(profile?.task_only_names || []);
      const showTasks = params.get('view') === 'gym' ||
        (!params.has('view') && taskNames.has(params.get('focus')));
      const additions = manifest.visual_additions.filter(item => !profile || showTasks || !taskNames.has(item.name));
      for (const item of additions) {
        if (item.replaces) room.scene.getObjectByName(item.replaces)?.removeFromParent();
      }
      const total = additions.length;
      let placed = 0;
      const report = () => progress({stage:'furnishings', loaded:placed, total});
      report();
      const objects = await Promise.all(additions.map(async entry => {
        const gltf = await loader.loadAsync(entry.visual);
        const instance = new THREE.Group();
        instance.name = entry.name;
        instance.add(gltf.scene);
        instance.applyMatrix4(new THREE.Matrix4().fromArray(entry.matrix));
        placed++;
        report();
        return instance;
      }));
      room.scene.add(...objects);
      const motionManifest = profile && !showTasks ? {
        ...manifest, articulations:(manifest.articulations || []).filter(j=>!taskNames.has(j.asset))
      } : manifest;
      await installJointMotion(room,motionManifest);
      installClothReplays(room,manifest);
      await installWindowScenery(room.scene);
      installUpholsteryOcclusion(room.scene,manifest);
      room.scene.updateMatrixWorld(true);
      ready(room);
    }).catch(fail);
}

export function focusFurnishing(root, room, view) {
  const name = new URLSearchParams(location.search).get('focus');
  if (!name) return;
  const item = root.getObjectByName(name);
  if (!item) return;
  const authoredView=root.userData.htViews?.[name];
  if (authoredView) {
    const [x,y,z]=authoredView.target;
    const search=new URLSearchParams(location.search);
    const angle=(search.has('bearing') ? Number(search.get('bearing')) : authoredView.bearing)*Math.PI/180;
    const above=-authoredView.elevation*Math.PI/180, r=authoredView.distance;
    view.target.set(x,z,-y);
    view.pos.copy(view.target).add(new THREE.Vector3(Math.cos(angle)*Math.cos(above),Math.sin(above),-Math.sin(angle)*Math.cos(above)).multiplyScalar(r));
    return;
  }
  const box = new THREE.Box3().setFromObject(item);
  const target = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const side = room.center.clone().sub(target);
  side.y=0;
  if (side.lengthSq()<.01) side.set(1,0,1);
  side.normalize();
  const dx = new URLSearchParams(location.search).get('bearing');
  if (dx !== null && Number.isFinite(Number(dx))) {
    const angle = Number(dx)*Math.PI/180;
    side.set(Math.cos(angle),0,-Math.sin(angle));
  }
  const radius=Math.max(.48,Math.max(size.x,size.z,size.y)*1.65);
  view.target.copy(target);
  view.pos.copy(target).addScaledVector(side,radius);
  view.pos.y+=Math.max(.20,radius*.68);
}

export function connectFurnishedViews(root, room, view, activate) {
  const home={pos:view.pos.clone(),target:view.target.clone()};
  function locate(){
    view.pos.copy(home.pos);
    view.target.copy(home.target);
    focusFurnishing(root,room,view);
  }
  locate();
  let pending=false;
  function applyFocus(){
    if(!pending)return;
    pending=false;
    if(!activate(locate))pending=true;
  }
  window.addEventListener('ht-locate',()=>{pending=true;applyFocus();});
  window.addEventListener('ht-view-idle',applyFocus);
  window.addEventListener('ht-set-joint',event=>{
    const {name,fraction}=event.detail;
    const entry=root.userData.htJoints?.get(name)?.motion.userData.__artic;
    if (!entry) return;
    cancelWalkMotion(entry);
    entry.open=fraction>=.5;
    entry.target=fraction;
    setWalkFraction(entry,fraction);
  });
  document.documentElement.dataset.jointsReady='true';
  window.dispatchEvent(new Event('ht-joints-ready'));
}

function setWalkFraction(entry,fraction) {
  entry.phase=fraction;
  entry.action.time=fraction*entry.dur;
  entry.action.getMixer().update(0);
  const name=entry.action.getClip().htJoint.joint;
  window.dispatchEvent(new CustomEvent('ht-joint-value',{detail:{name,fraction}}));
}

function cancelWalkMotion(entry) {
  cancelAnimationFrame(entry.walkFrame);
  clearTimeout(entry.walkEnd);
}

export function toggleWalkJoint(entry) {
  if (!entry.action.getClip().htJoint) return false;
  cancelWalkMotion(entry);
  const from=entry.phase, to=entry.open ? 0 : 1, start=performance.now();
  entry.open=Boolean(to); entry.target=to;
  // The full room can take longer than a display frame to draw. Use elapsed
  // time for the gesture and hold its final pose even when rendering is slow.
  const duration=matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 850*Math.abs(to-from);
  const finish=()=>{cancelWalkMotion(entry);setWalkFraction(entry,to);};
  const frame=now=>{
    const t=Math.max(0,(now-start)/duration);
    if(t>=1){finish();return;}
    setWalkFraction(entry,from+(to-from)*t*t*(3-2*t));
    entry.walkFrame=requestAnimationFrame(frame);
  };
  if(duration){entry.walkFrame=requestAnimationFrame(frame);entry.walkEnd=setTimeout(finish,duration);}
  else finish();
  return true;
}

// Reconstruct the optical skin from the measured displacements of this scene's native flex nodes.
function installClothReplays(room, manifest) {
  const panels = new Map((manifest.curtain_materials?.panels || []).filter(p=>p.replay).map(p=>[p.name,p]));
  if (!panels.size) return;
  const clips = new Map(), pending = new Map();
  let current = null, frameId = 0, finishTimer = 0, generation = 0;
  function announce(name, phase, time=0, message='') {
    window.dispatchEvent(new CustomEvent('ht-cloth-playback',{detail:{name,phase,time,message}}));
  }
  function stop() {
    ++generation;cancelAnimationFrame(frameId);clearTimeout(finishTimer);
    if (!current) return;
    const {skins,bar,name}=current;
    for (const s of skins) {
      s.position.copyArray(s.rest);s.position.needsUpdate=true;
      if(s.normal){s.normal.copyArray(s.restNormal);s.normal.needsUpdate=true;}
      s.geometry.computeBoundingSphere();
    }
    if(bar){
      bar.node.position.copy(bar.position);bar.node.quaternion.copy(bar.rotation);
      bar.node.scale.copy(bar.scale);bar.node.updateMatrixWorld(true);
    }
    current=null;announce(name,'idle');
  }
  async function load(entry) {
    if (clips.has(entry.name)) return clips.get(entry.name);
    const response=await fetch(entry.replay);
    if (!response.ok) throw Error('Could not load the curtain motion record');
    const record=await response.json(), [rows,cols]=record.grid;
    if(record.axes!=='gltf_world'||record.panel!==entry.name||record.source_model!==manifest.gym_model.key ||
        record.frames.length<2||!(record.dt>0)||record.frames.some(f=>f.length!==rows*cols*3)) {
      throw Error('The curtain record belongs to a different physics model');
    }
    const asset=room.scene.getObjectByName(entry.name);
    if(!asset)throw Error('Curtain model not found');
    const skins=[];
    asset.updateWorldMatrix(true,true);
    asset.traverse(node=>{
      if(!node.isMesh || !node.geometry.hasAttribute('_cloth_coord'))return;
      const geometry=node.geometry.clone();node.geometry=geometry;
      const position=geometry.getAttribute('position'),normal=geometry.getAttribute('normal');
      const uv=geometry.getAttribute('_cloth_coord');
      const ids=new Uint32Array(position.count*4),weights=new Float32Array(position.count*4);
      for(let i=0;i<position.count;i++){
        const u=THREE.MathUtils.clamp(uv.getX(i),0,1)*(cols-1),v=THREE.MathUtils.clamp(uv.getY(i),0,1)*(rows-1);
        const c=Math.min(cols-2,Math.floor(u)),r=Math.min(rows-2,Math.floor(v)),du=u-c,dv=v-r,j=i*4;
        ids.set([(r*cols+c)*3,(r*cols+c+1)*3,((r+1)*cols+c)*3,((r+1)*cols+c+1)*3],j);
        weights.set([(1-dv)*(1-du),(1-dv)*du,dv*(1-du),dv*du],j);
      }
      const inverse=new THREE.Matrix3().setFromMatrix4(node.matrixWorld).invert();
      skins.push({geometry,position,normal,rest:position.array.slice(),restNormal:normal?.array.slice(),ids,weights,inverse});
    });
    if(!skins.length)throw Error('The curtain skin has no coordinates for the simulation mesh');
    let bar=null;
    if(record.rigid){
      const node=asset.getObjectByName(record.rigid.node);
      if(!node||record.rigid.frames.length!==record.frames.length)throw Error('Roller shade bottom rail does not match the physics model');
      bar={node,restWorld:node.matrixWorld.clone(),worldToParent:node.parent.matrixWorld.clone().invert(),
        position:node.position.clone(),rotation:node.quaternion.clone(),scale:node.scale.clone(),
        restCenter:new THREE.Vector3().fromArray(record.rigid.rest_p),frames:record.rigid.frames};
    }
    const clip={name:entry.name,record,skins,bar,offsets:new Float32Array(rows*cols*3)};
    clips.set(entry.name,clip);return clip;
  }
  const vector=new THREE.Vector3(),q1=new THREE.Quaternion(),q2=new THREE.Quaternion(),translate=new THREE.Vector3(),turn=new THREE.Matrix4(),unit=new THREE.Vector3(1,1,1);
  function sample(clip,time) {
    const {record,skins,bar,offsets}=clip;
    const sample=Math.min(record.frames.length-1,time/record.dt),a=Math.floor(sample),b=Math.min(a+1,record.frames.length-1),mix=sample-a;
    for(const s of skins){
      for(let j=0;j<offsets.length;j+=3){
        vector.fromArray(record.frames[a],j);
        vector.x+=(record.frames[b][j]-vector.x)*mix;
        vector.y+=(record.frames[b][j+1]-vector.y)*mix;
        vector.z+=(record.frames[b][j+2]-vector.z)*mix;
        vector.applyMatrix3(s.inverse).toArray(offsets,j);
      }
      const pos=s.position.array;
      for(let i=0,k=0;i<pos.length;i+=3,k+=4){
        for(let t=0;t<3;t++)pos[i+t]=s.rest[i+t]+s.weights[k]*offsets[s.ids[k]+t]+s.weights[k+1]*offsets[s.ids[k+1]+t]+s.weights[k+2]*offsets[s.ids[k+2]+t]+s.weights[k+3]*offsets[s.ids[k+3]+t];
      }
      s.position.needsUpdate=true;s.geometry.computeVertexNormals();s.geometry.computeBoundingSphere();
    }
    if(bar){
      const A=bar.frames[a],B=bar.frames[b];
      q1.fromArray(A.q).slerp(q2.fromArray(B.q),mix);
      translate.fromArray(A.p).lerp(vector.fromArray(B.p),mix);
      translate.sub(vector.copy(bar.restCenter).applyQuaternion(q1));
      turn.compose(translate,q1,unit).multiply(bar.restWorld).premultiply(bar.worldToParent);
      turn.decompose(bar.node.position,bar.node.quaternion,bar.node.scale);
      bar.node.updateMatrixWorld(true);
    }
  }
  window.addEventListener('ht-cloth-play', async({detail})=>{
    stop();const token=generation,entry=panels.get(detail.name);
    if(!entry||detail.stop)return;
    announce(entry.name,'loading');
    try {
      if(!pending.has(entry.name))pending.set(entry.name,load(entry).finally(()=>pending.delete(entry.name)));
      const clip=await pending.get(entry.name);
      if(generation!==token)return;
      current=clip;const start=performance.now(),end=(clip.record.frames.length-1)*clip.record.dt;
      const animate=now=>{
        if(generation!==token)return;
        const t=THREE.MathUtils.clamp((now-start)/2000,0,end);
        sample(clip,t);
        announce(entry.name,t<clip.record.pull_start_s?'ready':t<clip.record.release_s?'pull':'release',t);
        if(t<end)frameId=requestAnimationFrame(animate);
        else finishTimer=setTimeout(()=>{if(generation===token)stop();},500);
      };
      animate(start);
    }catch(err){if(generation===token)announce(entry.name,'error',0,err.message);}
  });
  window.addEventListener('ht-locate',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  document.documentElement.dataset.clothPlaybackReady='true';
  window.dispatchEvent(new Event('ht-cloth-player-ready'));
}
