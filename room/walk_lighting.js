import {Vector3, HemisphereLight, SpotLight} from 'three';

// The viewer's neutral environment is in display units. Meter imported glTF
// lights (cd or lux) on a horizontal plane, preserving their relative power.
export function balanceRoomLights(root, bounds, floorY) {
  root.updateWorldMatrix(true, true);
  const lamps = [];
  root.traverse(light => {
    if (!(light.isPointLight || light.isSpotLight || light.isDirectionalLight)) return;
    const pos = light.getWorldPosition(new Vector3());
    const direction = light.target
      ? light.target.getWorldPosition(new Vector3()).sub(pos).normalize()
      : null;
    lamps.push({light, pos, direction});
  });
  if (!lamps.length) return;
  // Only the two main observed daylight openings cast real-time shadows.
  // Glass lets daylight reach the room; receiving and casting are visual flags.
  for (const {light} of lamps) {
    if (!light.isSpotLight || !['patio_daylight','sink_window'].includes(light.name)) continue;
    light.castShadow = true;
    light.shadow.mapSize.set(768,768);
    light.shadow.camera.near = 0.055;
    light.shadow.camera.far = Math.max(5,bounds.getSize(new Vector3()).length());
    light.shadow.normalBias = 0.012;
    light.shadow.bias = -0.0005;
  }
  root.traverse(object => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    const shellGlass = materials.some(m => m && (m.transparent && m.opacity<0.65 || m.transmission>0.35 || /daylit glazing|soft sky/i.test(m.name)));
    object.castShadow = !shellGlass;
    object.receiveShadow = !shellGlass && /^(Floor|Wall|Ceiling)/i.test(object.name);
  });

  const samples = [];
  const ray = new Vector3();
  const y = floorY + (bounds.max.y - floorY) / 4;
  for (let ix = 0; ix < 7; ix++) {
    for (let iz = 0; iz < 7; iz++) {
      const x = bounds.min.x + (ix + 0.5) / 7 * (bounds.max.x - bounds.min.x);
      const z = bounds.min.z + (iz + 0.5) / 7 * (bounds.max.z - bounds.min.z);
      let illuminance = 0;
      for (const {light, pos, direction} of lamps) {
        if (light.isDirectionalLight) {
          illuminance += light.intensity * Math.max(0, -direction.y);
          continue;
        }
        ray.set(x, y, z).sub(pos);
        const distance = Math.max(ray.length(), 0.01);
        if (light.distance && distance >= light.distance) continue;
        ray.divideScalar(distance);
        if (light.isSpotLight && ray.dot(direction) < Math.cos(light.angle)) continue;
        illuminance += light.intensity * Math.max(0, -ray.y) / distance ** light.decay;
      }
      samples.push(illuminance);
    }
  }
  samples.sort((a, b) => a - b);
  // Reference irradiance of a unit-white Lambertian surface. Use a bright
  // representative sample so a single lamp close to a wall cannot set exposure.
  const measured = samples[Math.floor(0.8 * samples.length)];
  if (measured > Math.PI) {
    for (const {light} of lamps) light.intensity *= Math.PI / measured;
  }
  // Fit the recorded room under a single lighting configuration across camera poses.
  // The hemisphere approximates missing diffuse bounce from the warm ceiling/floor.
  const sourceFits = [
    [/patio|tv_side|hearth/,0.66383,0.96342,0.87770],
    [/sink_window|kitchen_end/,0.57532,0.96342,0.87770],
    [/living_pendant|living_wall_lamp/,0.47644,1.28000,0.75000],
    [/hall_ceiling_light/,0.49609,1.28000,0.75000]
  ];
  for (const {light} of lamps) {
    const entry = sourceFits.find(([pattern]) => pattern.test(light.name));
    if (!entry) continue;
    light.intensity *= entry[1];
    light.color.r *= entry[2];
    light.color.b *= entry[3];
  }
  root.add(new HemisphereLight(0xfff1d7,0x96816a,1.25000));

  // The two open-ended opal lamp shades throw local warm pools on the wall
  // above and below the fitting. Use the existing wall face and lamp centre.
  const sconce = lamps.find(({light})=>light.name==='living_wall_lamp');
  if (sconce) {
    const wall = new Vector3(-3.74919,.285,-5.22400);
    for (const [dy,power,spread] of [[.35,3.4,.98],[-.20,.52,.84]]) {
      const wash = new SpotLight();
      wash.name = 'Opal wall wash';
      wash.color.setRGB(1,.23,0);
      wash.intensity=power*0.4800; wash.angle=spread;wash.penumbra=.92;wash.distance=1.45;wash.decay=2;
      wash.position.copy(sconce.pos);
      wash.target.position.copy(wall);wash.target.position.y+=dy;
      root.add(wash,wash.target);
    }
    // Maintain a visibly lit shade in the image, independently of the irradiance fit.
    root.traverse(object=>{
      if(!object.isMesh || !object.material?.name?.includes('Warm opal shade')) return;
      const mat=object.material;
      mat.emissive.setRGB(1,.9,.62);mat.emissiveIntensity=7.;
    });
  }

}
