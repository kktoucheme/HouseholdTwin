import {Box3, Matrix4, Vector3} from 'three';

// Near-field diffuse occlusion for upholstered contact. The receiver and blockers
// are the real room objects, so separation, rotation or removal changes the result.
export function installUpholsteryOcclusion(room, manifest, strength=.50) {
  const couch = room.getObjectByName('Sofa0');
  const pieces = (manifest.assets || []).filter(a=>a.support==='Sofa0').map(a=>room.getObjectByName(a.name)).filter(Boolean);
  if (!couch || !pieces.length) return;
  const receivers = [], blockers = [], seen = new Map();
  const inv = new Matrix4(), relative = new Matrix4(), bound = new Box3();
  const register = (root,isPillow) => {
    const localBounds = new Box3().makeEmpty();
    inv.copy(root.matrixWorld).invert();
    root.traverse(mesh => {
      if (!mesh.isMesh || /[_|]tassels?$/i.test(mesh.name)) return;
      mesh.geometry.computeBoundingBox();
      relative.multiplyMatrices(inv,mesh.matrixWorld);
      localBounds.union(bound.copy(mesh.geometry.boundingBox).applyMatrix4(relative));
    });
    if (localBounds.isEmpty()) return;
    const center = localBounds.getCenter(new Vector3()), half = localBounds.getSize(new Vector3()).multiplyScalar(.5);
    if(isPillow){half.x*=.96;half.y*=.96;half.z*=.92;}
    else {half.x*=.97;half.y*=.91;half.z*=.97;}
    const n=blockers.length;
    blockers.push({root, center, half, inverse:new Matrix4(), middle:new Vector3()});
    if(isPillow) receivers.push({root,index:n});
    return n;
  };
  room.updateWorldMatrix(true,true);
  for(const p of pieces)register(p,true);
  const pillowCount=blockers.length;
  couch.traverse(m=>{if(m.isMesh && /^(ChaiseCushion|ShortCushion|BackFixed|Arm[LR]Surround)$/.test(m.name.replace(/[^a-zA-Z]/g,'')))register(m,false);});
  receivers.push({root:couch,index:-1});
  const count=blockers.length;
  const uniforms={
    htContactStrength:{value:strength},
    htFromWorld:{value:blockers.map(o=>o.inverse)},
    htHalf:{value:blockers.map(o=>o.half)},
    htCenter:{value:blockers.map(o=>o.middle)}
  };
  let priorFrame=-1;
  const shift=new Matrix4();
  const update=(renderer)=>{
    const frame=renderer.info.render.frame;
    if(frame===priorFrame)return;
    priorFrame=frame;
    for(const b of blockers){
      shift.makeTranslation(-b.center.x,-b.center.y,-b.center.z);
      b.inverse.copy(b.root.matrixWorld).invert().premultiply(shift);
      b.middle.copy(b.center).applyMatrix4(b.root.matrixWorld);
      let on=b.root;
      while(on && on.visible) on=on.parent;
      if(on || !b.root.parent)b.middle.set(1e5,1e5,1e5);
    }
  };
  function materialFor(original,index){
    if(!original.isMeshStandardMaterial && !original.isMeshPhysicalMaterial)return original;
    const key=original.uuid+'|'+index;
    if(seen.has(key))return seen.get(key);
    const m=original.clone();
    const previous=original.onBeforeCompile;
    m.onBeforeCompile=function(shader,renderer){
      previous.call(this,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.uniforms.htReceiverIndex={value:index};
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 htContactPoint;')
        .replace('#include <project_vertex>','#include <project_vertex>\nhtContactPoint = (modelMatrix*vec4(transformed,1.)).xyz;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 htContactPoint;
uniform float htContactStrength;
uniform int htReceiverIndex;
uniform mat4 htFromWorld[${count}];
uniform vec3 htHalf[${count}], htCenter[${count}];
float htUpholsteryVisibility(vec3 worldNormal){
  float compact=1.;
  for(int i=0;i<${count};i++){
    if(i==htReceiverIndex || (htReceiverIndex<0 && i>=${pillowCount}))continue;
    vec3 toward=htCenter[i]-htContactPoint;
    if(dot(toward,toward)>2.5)continue;
    vec3 q=abs((htFromWorld[i]*vec4(htContactPoint,1.)).xyz);
    vec3 halfExtent=htHalf[i];
    // A rounded cloth volume has less blocking area at piped corners.
    float r=min(.085,min(halfExtent.x,min(halfExtent.y,halfExtent.z))*.86);
    vec3 v=q-(halfExtent-r);
    float separation=length(max(v,0.))+min(max(v.x,max(v.y,v.z)),0.)-r;
    float near=1.-smoothstep(-.015,.17,separation);
    float visibleHemisphere=smoothstep(-.18,.72,dot(worldNormal,toward*inversesqrt(max(dot(toward,toward),.00001))));
    compact *= 1.-htContactStrength*near*visibleHemisphere;
  }
  return max(.38,compact);
}`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
  float htVisible=htUpholsteryVisibility(inverseTransformDirection(normal,viewMatrix));
  reflectedLight.indirectDiffuse *= htVisible;
  reflectedLight.indirectSpecular *= mix(.85,1.,htVisible);
  reflectedLight.directDiffuse *= mix(.69,1.,htVisible);`);
    };
    m.customProgramCacheKey=()=>'upholstery-dynamic-'+count;
    m.needsUpdate=true;seen.set(key,m);return m;
  }
  for(const {root,index} of receivers){
    root.traverse(m=>{
      if(!m.isMesh)return;
      m.material=Array.isArray(m.material)?m.material.map(x=>materialFor(x,index)):materialFor(m.material,index);
      const before=m.onBeforeRender;
      m.onBeforeRender=function(renderer,...args){before.call(this,renderer,...args);update(renderer);};
    });
  }
}
