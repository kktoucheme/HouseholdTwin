import { TextureLoader, SRGBColorSpace, ShaderChunk, Vector2, Vector3 } from 'three';

// Sample an observed outdoor radiance field only along rays passing through the existing glazing.
// On the exterior side, or beyond the measured view, retain the pane's portable base texture.
export async function installWindowScenery(root) {
  const meshes = [];
  root.traverse(mesh => { if (mesh.material?.userData?.outdoorField) meshes.push(mesh); });
  const loader = new TextureLoader();
  await Promise.all(meshes.map(async mesh => {
    const material = mesh.material, field = material.userData.outdoorField;
    const atlas = await loader.loadAsync(new URL(field.atlas, document.baseURI).href);
    atlas.colorSpace = SRGBColorSpace;
    atlas.flipY = false;
    material.onBeforeCompile = shader => {
      for (const [key, value] of Object.entries({
        outdoorAtlas: atlas, windowOrigin: new Vector3(...field.center_glb), paneU: new Vector3(...field.axis_u_glb),
        paneV: new Vector3(...field.axis_v_glb), fieldRange: field.depth_m, eyeSign: field.eye_normal_sign,
        atlasOrigin: new Vector2(...field.atlas_min), atlasSpan: new Vector2(...field.atlas_extent), covered: field.blind
      })) shader.uniforms[key] = { value };
      shader.vertexShader = shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 paneWorldPoint;')
        .replace('#include <project_vertex>','#include <project_vertex>\npaneWorldPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>',`#include <common>
varying vec3 paneWorldPoint;
uniform sampler2D outdoorAtlas;
uniform vec3 windowOrigin, paneU, paneV;
uniform vec2 atlasOrigin, atlasSpan;
uniform float fieldRange, eyeSign, covered;
vec4 observedWindow(vec4 base, vec2 uv){
    vec3 originToEye=cameraPosition-windowOrigin, originToPane=paneWorldPoint-windowOrigin;
    float wallDistance=dot(originToEye,cross(paneU,paneV))*eyeSign;
    if (wallDistance<.10 || uv.y<covered) return base;
    vec2 glass=vec2(dot(originToPane,paneU),dot(originToPane,paneV));
    vec2 eye=vec2(dot(originToEye,paneU),dot(originToEye,paneV));
    vec2 where=(glass+(glass-eye)*fieldRange/wallDistance-atlasOrigin)/atlasSpan;
    vec2 edge=min(where,1.0-where);
    float weight=smoothstep(.0,.075,min(edge.x,edge.y));
    return mix(base,texture2D(outdoorAtlas,clamp(where,vec2(.0),vec2(1.0))),weight);
}`)
        .replace('#include <map_fragment>',ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )',
          'observedWindow(texture2D( map, vMapUv ), vMapUv)'))
        .replace('#include <emissivemap_fragment>',ShaderChunk.emissivemap_fragment.replace('texture2D( emissiveMap, vEmissiveMapUv )',
          'observedWindow(texture2D( emissiveMap, vEmissiveMapUv ), vEmissiveMapUv)'));
    };
    material.customProgramCacheKey = () => 'household-outdoor-field-1';
    material.needsUpdate = true;
  }));
}
