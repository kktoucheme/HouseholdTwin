/* Calibrated RGB-D and MuJoCo views. Screen UVs start at the image top left. */
const plates = {
  input: 'input.jpg',
  clay: 'scene-clay.webp',
  edges: 'scene-edges.webp',
  color: 'scene-color.webp',
  robot: 'scene-robot.webp',
  mask: 'robot-mask.webp',
  ink: 'scene-ink-time.webp',
};
const clamp = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
function ease(a, b, x) {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
}
function imageAt(url) {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  return image.decode().then(() => image);
}
function makeCanvas(w, h) {
  const surface = document.createElement('canvas');
  surface.width = w;
  surface.height = h;
  return surface;
}

/* Both cameras use world metres and top-left normalized pinhole coordinates. */
const portraitCamera={eye:[0,0,0],right:[1,0,0],down:[0,1,0],forward:[0,0,1],fx:1,fy:1,cx:.5,cy:.5};
const portraitSplat={base:1.35,near:1.4,min:1.45,max:2.2,width:720};
const legacyRegistration={source:portraitCamera,wide:portraitCamera,
  splat:portraitSplat};
const mix=(a,b,t)=>a+(b-a)*t;
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=v=>{const n=Math.hypot(...v);return v.map(x=>x/n);};
const lerp3=(a,b,t)=>a.map((x,i)=>mix(x,b[i],t));
function cameraAt(reg,rect,t,view) {
  const a=reg.source,b=reg.wide,end=view<0?reg.orbit?.left:reg.orbit?.right;
  const offset=end?Math.abs(view):0;
  // Expand the original phone lens about its measured pose. The director independently
  // sets a position on the calibrated left–base–right path, including during the first click.
  const eye=lerp3(a.eye,b.eye,t);
  const forward=lerp3(a.forward,b.forward,t),downAxis=lerp3(a.down,b.down,t);
  if(offset){
    for(let i=0;i<3;i++){
      eye[i]+=(end.eye[i]-b.eye[i])*offset;
      forward[i]+=(end.forward[i]-b.forward[i])*offset;
      downAxis[i]+=(end.down[i]-b.down[i])*offset;
    }
  }
  const zAxis=unit(forward),right=unit(cross(downAxis,zAxis)),down=cross(zAxis,right);
  const axes=new Float32Array(9);
  for(let i=0;i<3;i++)axes.set([right[i],down[i],zAxis[i]],3*i);
  const intr=[
    Math.exp(mix(Math.log(rect[2]*a.fx),Math.log(b.fx),t)),
    Math.exp(mix(Math.log(rect[3]*a.fy),Math.log(b.fy),t)),
    mix(rect[0]+rect[2]*a.cx,b.cx,t),
    mix(rect[1]+rect[3]*a.cy,b.cy,t),
  ];
  return {eye,axes,intr};
}
function unpackCloud(bytes,sourceUV,cam) {
  if(!bytes.byteLength || bytes.byteLength%10)throw new Error('Invalid RGB-D point data');
  const count=bytes.byteLength/10;
  if(sourceUV && sourceUV.byteLength!==4*count)throw new Error('RGB-D/source coordinates have different counts');
  const data=new DataView(bytes),source=sourceUV && new DataView(sourceUV);
  // xyz (world metres), fused RGB, original phone UV (-1 for occluded or outside).
  const points=new Float32Array(count*8);
  for(let i=0;i<count;i++) {
    const j=10*i,k=8*i;
    const u=data.getUint16(j,true)/65535,v=data.getUint16(j+2,true)/65535;
    const z=data.getUint16(j+4,true)*.001,x=(u-cam.cx)*z/cam.fx,y=(v-cam.cy)*z/cam.fy;
    for(let a=0;a<3;a++){
      points[k+a]=cam.eye[a]+cam.right[a]*x+cam.down[a]*y+cam.forward[a]*z;
      points[k+3+a]=data.getUint8(j+6+a)/255;
    }
    const su=source?source.getUint16(i*4,true)/65535:u;
    const sv=source?source.getUint16(i*4+2,true)/65535:v;
    const visible=!(source && su===1 && sv===1);
    points[k+6]=visible?su:-1;points[k+7]=visible?sv:-1;
  }
  return points;
}
function unpackSides(bytes,bounds){
  const count=bytes.byteLength/9;
  if(!Number.isInteger(count))throw new Error('Incomplete multi-view point records');
  const packed=new DataView(bytes),points=new Float32Array(8*count);
  for(let i=0;i<count;i++){
    for(let n=0;n<3;n++){
      const q=packed.getUint16(i*9+2*n,true)/65535;
      points[i*8+n]=mix(bounds.min[n],bounds.max[n],q);
      points[i*8+n+3]=packed.getUint8(i*9+6+n)/255;
    }
    points[i*8+6]=-1;points[i*8+7]=-1;
  }
  return points;
}
function readDepth(image){
  const ctx=makeCanvas(image.width,image.height).getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  const raw=ctx.getImageData(0,0,image.width,image.height).data;
  const z=new Float32Array(image.width*image.height);
  for(let i=0;i<z.length;i++)if(raw[4*i+2]>127)z[i]=.001*((raw[4*i]<<8)+raw[4*i+1]);
  return z;
}
function depthOrder(z) {
  return z>0?ease(.05,2.03,Math.log(z)):.93;
}
function orderPlate(image){
  if(!image){
    const flat=makeCanvas(1,1),ctx=flat.getContext('2d');
    ctx.fillStyle='#818181';ctx.fillRect(0,0,1,1);return flat;
  }
  const depth=readDepth(image);
  const plate=makeCanvas(image.width,image.height),ctx=plate.getContext('2d');
  const result=ctx.createImageData(plate.width,plate.height);
  for(let i=0;i<depth.length;i++){
    const k=4*i,q=Math.round(255*depthOrder(depth[i]));
    result.data[k]=q;result.data[k+1]=q;result.data[k+2]=q;result.data[k+3]=255;
  }
  ctx.putImageData(result,0,0);
  return plate;
}
/* This surface writes depth only. Triangles are formed solely between locally
   continuous measured rays, preserving the gaps at the two sides of a doorway. */
function visibilitySurface(image,cam){
  if(!image)return null;
  const depth=readDepth(image),w=image.width,h=image.height;
  const stride=Math.max(4,Math.ceil(Math.sqrt(w*h/59000)));
  const nx=Math.ceil((w-1)/stride)+1,ny=Math.ceil((h-1)/stride)+1;
  const vertices=new Float32Array(nx*ny*3);
  const range=new Float32Array(nx*ny);
  for(let y=0,i=0;y<ny;y++)for(let x=0;x<nx;x++,i++){
    const px=Math.min(x*stride,w-1),py=Math.min(y*stride,h-1),z=depth[py*w+px];
    range[i]=z;
    const ax=((px+.5)/w-cam.cx)/cam.fx*z,ay=((py+.5)/h-cam.cy)/cam.fy*z;
    for(let k=0;k<3;k++)vertices[3*i+k]=cam.eye[k]+ax*cam.right[k]+ay*cam.down[k]+z*cam.forward[k];
  }
  const indices=[];
  function triangle(a,b,c){
    const near=Math.min(range[a],range[b],range[c]),far=Math.max(range[a],range[b],range[c]);
    if(near>0 && far-near<.045+.052*near)indices.push(a,b,c);
  }
  for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){
    const i=y*nx+x,j=i+nx;
    triangle(i,j,i+1);triangle(i+1,j,j+1);
  }
  return {vertices,indices:new Uint16Array(indices)};
}
const quadVertex = `
attribute vec2 aCorner;
varying vec2 uv;
void main() {
  uv = aCorner * vec2(.5, -.5) + .5;
  gl_Position = vec4(aCorner, 0., 1.);
}`;
const fields = `
float scanOrder(vec2 q) {
  return .09+.68*q.x+.12*(1.-q.y)+.042*sin(q.y*8.+q.x*3.);
}
float depthOrder(float z) { return smoothstep(.05,2.03,log(max(.1,z))); }
`;
const quadFragment = `
precision highp float;
varying vec2 uv;
uniform float phase;
uniform vec2 maskTexel;
uniform vec4 sourceRect;
uniform sampler2D sourcePhoto, clayPlate, edgePlate, colorPlate, robotPlate, robotMask, inkTime, sceneDepth;
`+fields+`
void main() {
  vec3 charcoal=vec3(17.,26.,33.)/255.;
  if(phase<1.) {
    vec2 sourceUV=(uv-sourceRect.xy)/sourceRect.zw;
    bool inside=all(greaterThanEqual(sourceUV,vec2(0.)))&&all(lessThanEqual(sourceUV,vec2(1.)));
    float order=.03+.21*scanOrder(clamp(sourceUV,0.,1.));
    float erase=smoothstep(order-.025,order+.07,phase);
    vec3 raw=inside ? texture2D(sourcePhoto,sourceUV).rgb : charcoal;
    gl_FragColor=vec4(mix(raw,charcoal,erase),1.);
    return;
  }
  vec3 clay=texture2D(clayPlate,uv).rgb;
  vec4 ink=texture2D(edgePlate,uv);
  if (phase < 2.) {
    float t=phase-1.;
    float layer=texture2D(sceneDepth,uv).r;
    float arrive=.015+.65*layer+.10*texture2D(inkTime,uv).r;
    float draw=smoothstep(arrive,arrive+.075,t);
    float trail=smoothstep(arrive+.07,arrive+.22,t);
    float surface=smoothstep(.08+.65*layer,.29+.65*layer,t);
    vec3 base=mix(charcoal,clay,surface);
    vec3 pencil=mix(vec3(.88,.85,.76),ink.rgb,trail);
    gl_FragColor=vec4(mix(base,pencil,draw*ink.a),1.);
    return;
  }
  vec3 color=texture2D(colorPlate,uv).rgb;
  if (phase < 3.) {
    float t=phase-2.;
    float lum=dot(color,vec3(.24,.64,.12));
    float order=.065+.46*(1.-uv.y)+.27*uv.x+.06*lum+.039*sin(12.*uv.y+3.*uv.x);
    float prime=smoothstep(order-.045,order+.075,t);
    float coat=smoothstep(order+.025,order+.16,t);
    vec3 sketch=mix(clay,ink.rgb,ink.a);
    vec3 firstCoat=mix(clay,color,.53);
    gl_FragColor=vec4(mix(mix(sketch,firstCoat,prime),color,coat),1.);
    return;
  }
  float t=phase-3.;
  vec3 robot=texture2D(robotPlate,uv).rgb;
  float id=texture2D(robotMask,uv).r;
  float boundary=max(max(texture2D(robotMask,uv+vec2(0.,maskTexel.y)).r,
                         texture2D(robotMask,uv-vec2(0.,maskTexel.y)).r),
                     max(texture2D(robotMask,uv+vec2(maskTexel.x,0.)).r,
                         texture2D(robotMask,uv-vec2(maskTexel.x,0.)).r));
  float at=.075+.72*(1.-uv.y)+.045*uv.x;
  float scan=smoothstep(at-.036,at+.045,t);
  float head=(1.-smoothstep(.010,.057,abs(t-at)))*id;
  float outline=(boundary-id)*smoothstep(at-.135,at-.05,t)*(1.-scan);
  vec3 outColor=mix(color,robot,max(scan*id,smoothstep(.795,1.,t)));
  outColor=mix(outColor,vec3(.96,.85,.63),.42*head+.68*max(0.,outline));
  gl_FragColor=vec4(outColor,1.);
}`;
const pointsVertex = `
precision highp float;
attribute vec3 worldPoint, fusedColor;
attribute vec2 phoneUV;
uniform float phase, pixelsPerNative, sourceLayer, depthPass;
uniform vec3 eye,baseEye,baseForward;
uniform mat3 axes;
uniform vec4 intr, splat;
varying vec3 pigment;
varying vec2 rawUV;
varying float alpha;
`+fields+`
void main() {
  vec3 view=axes*(worldPoint-eye);
  float z=view.z;
  vec2 projected=intr.xy*view.xy/max(.01,z)+intr.zw;
  // Positions always come from projecting this fixed lidar sample, including during the lens move.
  float depthZ=z+depthPass*(.012+.008*z);
  gl_Position=vec4((projected*vec2(2.,-2.)+vec2(-1.,1.))*z,(.08-.08/max(.01,depthZ))*z,z);
  float magnification=sourceLayer>.5?1.:clamp(dot(worldPoint-baseEye,baseForward)/max(.12,z),.8,1.65);
  float radius=clamp(splat.x+splat.y/max(.1,z),splat.z,splat.w)*pixelsPerNative*magnification;
  gl_PointSize=max(1.,2.*radius*(1.+.80*depthPass));
  float arrival=.03+.21*scanOrder(clamp(phoneUV,0.,1.));
  bool fromPhone=phoneUV.x>=0.;
  alpha=fromPhone?smoothstep(arrival-.045,arrival+.02,phase):smoothstep(.26,.58,phase);
  if(phase>1.)alpha*=1.-smoothstep(.11+.65*depthOrder(z),.34+.65*depthOrder(z),phase-1.);
  if(sourceLayer>.5)alpha*=1.-smoothstep(.48,.84,phase);
  if(z<.09)alpha=0.;
  pigment=fusedColor*(1.-.07*smoothstep(2.5,8.,z));rawUV=phoneUV;
}`;
const pointsFragment = `
precision highp float;
varying vec3 pigment;
varying vec2 rawUV;
varying float alpha;
uniform float phase;
uniform sampler2D sourcePhoto;
void main() {
  float edge=length(2.*gl_PointCoord-1.);
  float coverage=alpha*(1.-smoothstep(.76,1.,edge));
  if(coverage<.012)discard;
  vec3 color=pigment;
  if(rawUV.x>=0. && phase<.70)
    color=mix(texture2D(sourcePhoto,rawUV).rgb,pigment,smoothstep(.18,.70,phase));
  gl_FragColor=vec4(color,coverage);
}`;
const visibilityVertex=`
precision highp float;
attribute vec3 worldPosition;
uniform vec3 eye;
uniform mat3 axes;
uniform vec4 intr;
void main(){
  vec3 p=axes*(worldPosition-eye);
  vec2 ndc=(intr.xy*p.xy/p.z+intr.zw)*vec2(2.,-2.)+vec2(-1.,1.);
  float behind=p.z+.022+.010*max(.0,p.z);
  gl_Position=vec4(ndc*p.z,(.08-.08/max(.015,behind))*p.z,p.z);
}`;
const visibilityFragment=`precision mediump float;void main(){gl_FragColor=vec4(0.);}`;
function program(gl, vs, fs) {
  const shaders = [gl.VERTEX_SHADER,gl.FRAGMENT_SHADER].map((kind,i)=>{
    const s=gl.createShader(kind);
    gl.shaderSource(s,i ? fs : vs);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  });
  const out=gl.createProgram();
  shaders.forEach(s=>gl.attachShader(out,s));
  gl.linkProgram(out);
  shaders.forEach(s=>gl.deleteShader(s));
  if(!gl.getProgramParameter(out,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(out));
  return out;
}
function gpuCompositor(gl, images, samples, reg) {
  const {points,wideCount}=samples;
  const quad=program(gl,quadVertex,quadFragment);
  const cloud=program(gl,pointsVertex,pointsFragment);
  const surface=samples.occluder&&program(gl,visibilityVertex,visibilityFragment);
  const uniforms=(prog,names)=>Object.fromEntries(names.map(n=>[n,gl.getUniformLocation(prog,n)]));
  const qu=uniforms(quad,['phase','maskTexel','sourceRect']);
  const pu=uniforms(cloud,['phase','pixelsPerNative','sourceLayer','splat','eye','axes','intr','sourcePhoto','depthPass','baseEye','baseForward']);
  const su=surface&&uniforms(surface,['eye','axes','intr']);
  const surfacePos=surface&&gl.getAttribLocation(surface,'worldPosition');
  const corner=gl.getAttribLocation(quad,'aCorner');
  const buffers=[];
  function buffer(values){
    const id=gl.createBuffer(); buffers.push(id);
    gl.bindBuffer(gl.ARRAY_BUFFER,id);gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW);
    return id;
  }
  const quadBuffer=buffer(new Float32Array([-1,-1,1,-1,-1,1,1,1]));
  const pointsBuffer=buffer(points);
  let topo,shape;
  if(surface){
    shape=buffer(samples.occluder.vertices);
    topo=gl.createBuffer();buffers.push(topo);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,topo);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,samples.occluder.indices,gl.STATIC_DRAW);
  }
  const attrs=[['worldPoint',3,0],['fusedColor',3,3],['phoneUV',2,6]]
    .map(([name,size,off])=>[gl.getAttribLocation(cloud,name),size,off*4]);
  gl.useProgram(quad);
  gl.uniform2f(qu.maskTexel,1.5/images.mask.width,1.5/images.mask.height);
  const samplers=['sourcePhoto','clayPlate','edgePlate','colorPlate','robotPlate','robotMask','inkTime','sceneDepth'];
  const textures=[...Object.keys(plates),'order'].map((name,i)=>{
    const id=gl.createTexture();
    gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,id);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,images[name]);
    gl.uniform1i(gl.getUniformLocation(quad,samplers[i]),i);
    return id;
  });
  gl.disable(gl.DEPTH_TEST);
  return {
    draw(phase,w,h,rect,view) {
      gl.disable(gl.DEPTH_TEST);gl.viewport(0,0,w,h);
      gl.useProgram(quad);gl.disable(gl.BLEND);
      gl.uniform1f(qu.phase,phase);gl.uniform4fv(qu.sourceRect,rect);
      gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);
      gl.enableVertexAttribArray(corner);gl.vertexAttribPointer(corner,2,gl.FLOAT,false,0,0);
      gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
      gl.disableVertexAttribArray(corner);
      if(phase<=0 || phase>=2)return;
      const cam=cameraAt(reg,rect,ease(.28,.89,phase),view);
      gl.enable(gl.DEPTH_TEST);gl.clear(gl.DEPTH_BUFFER_BIT);
      if(surface && phase>.27){
        gl.colorMask(false,false,false,false);
        gl.useProgram(surface);gl.uniform3fv(su.eye,cam.eye);
        gl.uniformMatrix3fv(su.axes,false,cam.axes);gl.uniform4fv(su.intr,cam.intr);
        gl.bindBuffer(gl.ARRAY_BUFFER,shape);gl.enableVertexAttribArray(surfacePos);
        gl.vertexAttribPointer(surfacePos,3,gl.FLOAT,false,0,0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,topo);gl.drawElements(gl.TRIANGLES,samples.occluder.indices.length,gl.UNSIGNED_SHORT,0);
        gl.disableVertexAttribArray(surfacePos);gl.colorMask(true,true,true,true);
      }
      gl.useProgram(cloud);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      const s=reg.orbit?.splat||reg.splat;
      gl.uniform1f(pu.phase,phase);gl.uniform3fv(pu.eye,cam.eye);
      gl.uniformMatrix3fv(pu.axes,false,cam.axes);gl.uniform4fv(pu.intr,cam.intr);
      gl.uniform4f(pu.splat,s.base,s.near,s.min,s.max);
      gl.uniform1f(pu.pixelsPerNative,w/images.clay.width*cam.intr[0]/reg.wide.fx);
      gl.uniform1f(pu.sourceLayer,0);
      gl.uniform3fv(pu.baseEye,reg.wide.eye);gl.uniform3fv(pu.baseForward,reg.wide.forward);
      gl.uniform1i(pu.sourcePhoto,0);
      gl.bindBuffer(gl.ARRAY_BUFFER,pointsBuffer);
      for(const [id,size,off] of attrs) {gl.enableVertexAttribArray(id);gl.vertexAttribPointer(id,size,gl.FLOAT,false,32,off);}
      // A slightly wider depth-only footprint closes subpixel holes between
      // neighbouring samples. Its bias lets the measured foreground colours pass.
      gl.uniform1f(pu.depthPass,1);
      gl.colorMask(false,false,false,false);gl.drawArrays(gl.POINTS,0,wideCount);
      gl.uniform1f(pu.depthPass,0);
      gl.colorMask(true,true,true,true);gl.drawArrays(gl.POINTS,0,wideCount);
      // The source viewpoint sees the opposite sides of several foreground objects.
      // Carry those measured surfaces through the camera move under the same depth test.
      const extra=points.length/8-wideCount;
      if(extra && phase<.84){
        const source=reg.source_splat||portraitSplat;
        gl.uniform4f(pu.splat,source.base,source.near,source.min,source.max);
        gl.uniform1f(pu.pixelsPerNative,w/source.width*cam.intr[0]/reg.source.fx);
        gl.uniform1f(pu.sourceLayer,1);
        gl.drawArrays(gl.POINTS,wideCount,extra);
      }
      attrs.forEach(([id])=>gl.disableVertexAttribArray(id));
    },
    destroy(){
      textures.forEach(t=>gl.deleteTexture(t));buffers.forEach(b=>gl.deleteBuffer(b));
      gl.deleteProgram(quad);gl.deleteProgram(cloud);if(surface)gl.deleteProgram(surface);
    },
  };
}

/* Canvas2D also works when a browser or remote desktop disables the GPU.
   The transition plates are baked only on this path. A scalar arrival field,
   evaluated from the actual line image, keeps the drawing order spatial. */
function softwareCompositor(ctx,images,samples,reg){
  const {points,wideCount}=samples;
  const ratio=images.clay.width/images.clay.height;
  const h=Math.round(Math.sqrt(235000/ratio)),w=Math.round(h*ratio),count=w*h;
  const combined=makeCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const pixels=Object.fromEntries([...Object.keys(plates),'order'].map(k=>[k,images[k]]).map(([name,image])=>{
    combined.clearRect(0,0,w,h);
    combined.drawImage(image,0,0,w,h);
    return [name,combined.getImageData(0,0,w,h).data];
  }));
  const sourceCanvas=makeCanvas(w,h).getContext('2d',{willReadFrequently:true});
  let sourcePixels, previousRect;
  function placePhoto(rect){
    if(previousRect===rect)return;
    sourceCanvas.fillStyle='#111a21';sourceCanvas.fillRect(0,0,w,h);
    sourceCanvas.drawImage(images.input,rect[0]*w,rect[1]*h,rect[2]*w,rect[3]*h);
    sourcePixels=sourceCanvas.getImageData(0,0,w,h).data;
    for(let y=0,i=0;y<h;y++)for(let x=0;x<w;x++,i++){
      const u=clamp(((x+.5)/w-rect[0])/rect[2]),v=clamp(((y+.5)/h-rect[1])/rect[3]);
      arrival[0][i]=255*(.09+.68*u+.12*(1-v)+.042*Math.sin(v*8+u*3));
    }
    previousRect=rect;
  }
  const comic=makeCanvas(w,h).getContext('2d');
  comic.drawImage(images.clay,0,0,w,h);comic.drawImage(images.edges,0,0,w,h);
  const transition=makeCanvas(w,h);
  const paint=transition.getContext('2d');
  const raster=paint.createImageData(w,h);
  const arrival=Array.from({length:4},()=>new Uint8Array(count));
  for(let y=0,i=0;y<h;y++) for(let x=0;x<w;x++,i++){
    const u=(x+.5)/w,v=(y+.5)/h;
    arrival[1][i]=pixels.order[i*4];
    const k=4*i, l=(.24*pixels.color[k]+.64*pixels.color[k+1]+.12*pixels.color[k+2])/255;
    arrival[2][i]=255*(.065+.46*(1-v)+.27*u+.06*l+.039*Math.sin(12*v+3*u));
    arrival[3][i]=255*(.075+.72*(1-v)+.045*u);
    raster.data[k+3]=255;
  }
  const dark=[17,26,33], lit=[240,219,175];
  const chalk=comic.getImageData(0,0,w,h).data;
  const lut=(f,t,arr)=>{
    for(let k=0;k<256;k++)arr[k]=f(k/255,t);
  };
  const weights=Array.from({length:3},()=>new Float32Array(256));
  const depthBuffer=new Float32Array(count);
  const birth=new Float32Array(points.length/8);
  for(let i=0;i<birth.length;i++){
    const u=points[i*8+6],v=points[i*8+7];
    birth[i]=u<0 ? -1 : .03+.21*(.09+.68*u+.12*(1-v)+.042*Math.sin(v*8+u*3));
  }
  const projected=new Float32Array(points.length/8*3);
  const dw=Math.ceil(w/2),dh=Math.ceil(h/2);
  const front=new Float32Array(dw*dh);
  function drawPoints(p,rect,view){
    const cam=cameraAt(reg,rect,ease(.28,.89,p),view),r=cam.axes,f=cam.intr,s=reg.orbit?.splat||reg.splat;
    const scale=w/images.clay.width*f[0]/reg.wide.fx, other=ease(.26,.58,p);
    const source=reg.source_splat||portraitSplat;
    const sourceScale=w/source.width*f[0]/reg.source.fx,sourceOpacity=1-ease(.48,.84,p);
    const out=raster.data, photoWeight=1-ease(.18,.70,p);
    depthBuffer.fill(Infinity);front.fill(Infinity);
    const cellScaleX=dw/w,cellScaleY=dh/h;
    for(let i=0,j=0;i<points.length;i+=8,j++){
      const k=j*3;
      const dx=points[i]-cam.eye[0],dy=points[i+1]-cam.eye[1],dz=points[i+2]-cam.eye[2];
      const z=dx*r[2]+dy*r[5]+dz*r[8];
      projected[k+2]=z;
      if(z<.09)continue;
      const x=(f[0]*(dx*r[0]+dy*r[3]+dz*r[6])/z+f[2])*w;
      const y=(f[1]*(dx*r[1]+dy*r[4]+dz*r[7])/z+f[3])*h;
      projected[k]=x;projected[k+1]=y;
      const visible=j>=wideCount?sourceOpacity>.1:birth[j]>=0||other>.1;
      if(visible && x>=0 && x<w && y>=0 && y<h){
        const at=Math.floor(y*cellScaleY)*dw+Math.floor(x*cellScaleX);
        if(z<front[at])front[at]=z;
      }
    }
    for(let i=0,j=0;i<points.length;i+=8,j++){
      const fromSource=j>=wideCount,k=j*3;
      const cx=projected[k],cy=projected[k+1],z=projected[k+2];
      if(z<.09)continue;
      const order=p>1?depthOrder(z):0;
      const opacity=(birth[j]<0?other:ease(birth[j]-.045,birth[j]+.02,p))*(fromSource?sourceOpacity:1)*
        (p<=1?1:1-ease(.11+.65*order,.34+.65*order,p-1));
      if(opacity<.018)continue;
      const shape=fromSource?source:s;
      const ref=reg.wide,axis=ref.forward;
      const baseZ=(points[i]-ref.eye[0])*axis[0]+(points[i+1]-ref.eye[1])*axis[1]+(points[i+2]-ref.eye[2])*axis[2];
      const mag=fromSource?1:clamp(baseZ/z,.8,1.65);
      const radius=Math.max(.5,clamp(shape.base+shape.near/z,shape.min,shape.max)*(fromSource?sourceScale:scale)*mag);
      const minX=Math.max(0,Math.ceil(cx-radius-.5)),maxX=Math.min(w-1,Math.floor(cx+radius-.5));
      const minY=Math.max(0,Math.ceil(cy-radius-.5)),maxY=Math.min(h-1,Math.floor(cy+radius-.5));
      if(minX>maxX || minY>maxY)continue;
      const gain=255*(1-.07*ease(2.5,8,z));
      let red=gain*points[i+3],green=gain*points[i+4],blue=gain*points[i+5];
      if(birth[j]>=0 && photoWeight>0){
        const px=Math.min(w-1,Math.round(points[i+6]*(w-1))),py=Math.min(h-1,Math.round(points[i+7]*(h-1)));
        const k=(py*w+px)*4;
        red=mix(red,pixels.input[k],photoWeight);
        green=mix(green,pixels.input[k+1],photoWeight);
        blue=mix(blue,pixels.input[k+2],photoWeight);
      }
      const r2=radius*radius;
      for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){
        const k=y*w+x,deltaX=x+.5-cx,deltaY=y+.5-cy,d2=deltaX*deltaX+deltaY*deltaY;
        if(d2>=r2 || depthBuffer[k]<z || z>front[Math.floor(y*cellScaleY)*dw+Math.floor(x*cellScaleX)]+.022+.015*z)continue;
        const a=opacity*Math.min(1,(r2-d2)/(.42*r2));
        const offset=k*4;
        out[offset]+=(red-out[offset])*a;
        out[offset+1]+=(green-out[offset+1])*a;
        out[offset+2]+=(blue-out[offset+2])*a;
        depthBuffer[k]=z;
      }
    }
  }
  return {
    draw(phase,width,height,rect,view) {
      // Stable plates retain their native resolution, including in reduced motion.
      if(phase===0){
        ctx.fillStyle='#111a21';ctx.fillRect(0,0,width,height);
        ctx.drawImage(images.input,rect[0]*width,rect[1]*height,rect[2]*width,rect[3]*height);return;
      }
      if(Number.isInteger(phase) && phase>=2){
        const image=phase===2?images.clay:phase===3?images.color:images.robot;
        ctx.drawImage(image,0,0,width,height);
        if(phase===2)ctx.drawImage(images.edges,0,0,width,height);
        return;
      }
      const stage=Math.floor(phase),t=phase-stage;
      const [a,b,c]=weights;
      if(stage===0){placePhoto(rect);lut((k,t)=>ease(.005+.21*k,.10+.21*k,t),t,a);}
      if(stage===1){
        lut((k,t)=>ease(.08+.65*k,.29+.65*k,t),t,a);
      }
      if(stage===2)lut((k,t)=>ease(k-.035,k+.15,t),t,a);
      if(stage===3){
        lut((k,t)=>ease(k-.036,k+.045,t),t,a);
        lut((k,t)=>1-ease(.01,.057,Math.abs(t-k)),t,b);
      }
      const late=ease(.795,1,t),out=raster.data;
      for(let i=0,j=0;i<count;i++,j+=4){
        const order=arrival[stage][i];
        let weight=a[order];
        if(stage===0){
          for(let k=0;k<3;k++)out[j+k]=mix(sourcePixels[j+k],dark[k],weight);
        }else if(stage===1){
          const start=.015+.65*order/255+.10*pixels.ink[j]/255;
          const opacity=ease(start,start+.075,t)*pixels.edges[j+3]/255;
          const trail=ease(start+.07,start+.22,t);
          for(let k=0;k<3;k++){
            const surface=mix(dark[k],pixels.clay[j+k],weight);
            const pencil=lit[k]+(pixels.edges[j+k]-lit[k])*trail;
            out[j+k]=surface+(pencil-surface)*opacity;
          }
        }else if(stage===2){
          for(let k=0;k<3;k++)out[j+k]=chalk[j+k]+(pixels.color[j+k]-chalk[j+k])*weight;
        }else{
          const mask=pixels.mask[j]/255, head=b[order]*mask*.42;
          weight=Math.max(weight*mask,late);
          for(let k=0;k<3;k++){
            const base=pixels.color[j+k]+(pixels.robot[j+k]-pixels.color[j+k])*weight;
            out[j+k]=base+(lit[k]-base)*head;
          }
        }
      }
      if(phase>0 && phase<2)drawPoints(phase,rect,view);
      paint.putImageData(raster,0,0);
      ctx.drawImage(transition,0,0,width,height);
    },
    destroy(){},
  };
}

export function createPipelineEffects(canvas,{base='media/pipeline/',sourcePhoto,sourcePoints,registration,spatial,mediaRevision,onFrameAvailable}={}){
  let backend;
  let gl;
  let images;
  let samples;
  let reg=legacyRegistration;
  let rect=[0,0,1,1];
  let destroyed=false,phase=0,view=0;
  function render(progress,offset=0){
    view=clamp(Number(offset)||0,-1,1);
    phase=clamp(Number(progress)||0,0,4);
    if(backend && !destroyed) backend.draw(phase,canvas.width,canvas.height,rect,view);
  }
  function resize(){
    if(destroyed) return;
    // A viewport crop only moves the camera gate. It doesn't resize its drawing buffer.
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight);
    const density=Math.min(window.devicePixelRatio||1,1.75,2048/Math.max(w,h),Math.sqrt(2200000/(w*h)));
    const width=Math.max(1,Math.round(w*density)),height=Math.max(1,Math.round(h*density));
    if(canvas.width!==width || canvas.height!==height) {
      canvas.width=width;canvas.height=height;render(phase,view);
    }
  }
  function lost(event) {
    event.preventDefault();
    backend=null;
    onFrameAvailable?.(false);
  }
  function restored() {
    if(destroyed || !images || !samples)return;
    backend=gpuCompositor(gl,images,samples,reg);
    resize(); render(phase,view); onFrameAvailable?.(true);
  }
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('webglcontextrestored',restored);
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  async function load(){
    try{
      const mediaBase=new URL(base,document.baseURI);
      function mediaURL(file){
        const url=new URL(file,mediaBase);
        if(mediaRevision)url.searchParams.set('v',mediaRevision);
        return url;
      }
      async function get(file) {
        const response=await fetch(mediaURL(file));
        if(!response.ok)throw new Error(file+' '+response.status);
        return response;
      }
      const [[cal,uv],pairs,bytes,sourceBytes,layers]=await Promise.all([
        (async()=>{
          if(!registration)return [legacyRegistration,null];
          const metadata=await (await get(registration)).json();
          return [metadata,await (await get(metadata.source_uv)).arrayBuffer()];
        })(),
        Promise.all(Object.entries(plates).map(async([name,file])=>[
          name,await imageAt(mediaURL(name==='input' && sourcePhoto?new URL(sourcePhoto,document.baseURI):file)),
        ])),
        get('cloud.bin').then(r=>r.arrayBuffer()),
        sourcePoints?get(new URL(sourcePoints,document.baseURI)).then(r=>r.arrayBuffer()):null,
        spatial?(async()=>{
          const path=await (await get(spatial)).json();
          const [sideBytes,scan,scene]=await Promise.all([
            get(path.sides||'cloud-sides.bin').then(r=>r.arrayBuffer()),
            imageAt(mediaURL(path.depth||'cloud-depth.png')),imageAt(mediaURL('scene-depth.png'))
          ]);
          return {path,sideBytes,scan,scene};
        })():null,
      ]);
      if(destroyed)return false;
      reg=cal;images=Object.fromEntries(pairs);
      if(layers)reg.orbit=layers.path;
      images.order=orderPlate(layers?.scene);
      const wide=unpackCloud(bytes,uv,reg.wide);
      const input=sourceBytes && unpackCloud(sourceBytes,null,reg.source);
      const side=layers && unpackSides(layers.sideBytes,layers.path.bounds);
      const wideCount=wide.length/8+(side?.length||0)/8;
      const points=new Float32Array(wideCount*8+(input?.length||0));
      points.set(wide);
      if(side)points.set(side,wide.length);
      if(input)points.set(input,wideCount*8);
      samples={points,wideCount,occluder:visibilitySurface(layers?.scan,reg.wide)};
      gl=canvas.getContext('webgl',{alpha:false,depth:true,stencil:false,antialias:false,powerPreference:'low-power'});
      if(gl) backend=gpuCompositor(gl,images,samples,reg);
      else {
        const ctx=canvas.getContext('2d',{alpha:false});
        if(!ctx) return false;
        backend=softwareCompositor(ctx,images,samples,reg);
      }
      resize();render(phase,view);onFrameAvailable?.(true);
      return true;
    } catch(e) {
      if(!destroyed) console.warn('HouseholdTwin scene transition:',e);
      return false;
    }
  }
  const ready=load();
  return {ready,render,resize,get spatialReady(){return Boolean(backend && reg.orbit && !destroyed);},setSourceRect(next){
    if(!Array.isArray(next) || next.length!==4 || !next.every(Number.isFinite) || next[2]<=0 || next[3]<=0)return;
    if(next.some((v,i)=>v!==rect[i])){rect=Array.from(next);if(phase<1)render(phase,view);}
  },destroy(){
    destroyed=true; observer.disconnect();
    canvas.removeEventListener('webglcontextlost',lost);
    canvas.removeEventListener('webglcontextrestored',restored);
    backend?.destroy();backend=null;samples=null;images=null;
  }};
}
