import * as T from './vendor/three.min.js';
import { asset } from './asset.js';
import { forward } from './kinematics.js';
import { drawFallback } from './fallback.js';

const $ = id => document.getElementById(id);
const clamp = (x, lo, hi) => Math.min(Math.max(x,lo),hi);
const pose = () => new Float32Array(245);
const vec = (...v) => new T.Vector3(...v);
function surface(canvas,w,h) {
  const ratio = Math.min(2, devicePixelRatio);
  canvas.width = w*ratio;
  canvas.height = h*ratio;
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio,ratio);
  return ctx;
}

// One open ink circle, traced in individual tapered brush hairs.
function ink() {
  const canvas=$('ink'), w=canvas.clientWidth,h=canvas.clientHeight;
  const c=surface(canvas,w,h);
  c.translate(.49*w,.46*h);
  const unit=Math.min(.331*w,.374*h);
  c.scale(unit,unit);
  c.rotate(-.36);
  c.scale(1.32,.91);
  let seed=19417;
  const rand=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const wash=c.createLinearGradient(-.95,0,.96,-.6);
  wash.addColorStop(0,'#81b8b5');
  wash.addColorStop(.42,'#68d9c8');
  wash.addColorStop(.82,'#2ab6a1');
  wash.addColorStop(1,'#016b61');
  c.strokeStyle=wash;
  c.lineCap='round';
  for(let j=0;j<710;j++){
    const f=rand(), grain=rand(), gap=rand();
    const start=-2.6 + .5*f + (gap-.5)*.5;
    const length=4.3+1.51*grain+.18*Math.sin(24*f);
    c.globalAlpha=(.012+rand()**4*.06)*(.4+.6*f);
    c.lineWidth=(j<50?.017:.004)*(.4+rand());
    c.beginPath();
    const phase=rand()*6;
    for(let i=0;i<=120;i++){
      const t=i/120, a=start+t*length;
      const width=.026+.27*Math.pow(Math.sin(t*Math.PI),1.3);
      const r=1+(f-.48)*width+.013*Math.sin(7*t+f*29)+.014*Math.sin(15*t+f*9)+.015*Math.cos(t*8+phase)+(rand()-.5)*.004;
      const x=r*Math.cos(a),y=r*Math.sin(a)+.08*Math.cos(2*a)+.03*Math.sin(4*t)-.07*t;
      c.lineTo(x,y);
    }
    c.stroke();
  }
  c.fillStyle='#258b7c';
  for(let i=0;i<580;i++){
    const a=rand()*5.4-2.9;
    const r=1.032+(rand()-.39)*.38*(.5+Math.sin(a+.4)**2);
    c.globalAlpha=rand()**3*.32;
    c.beginPath();
    c.arc(r*Math.cos(a),r*Math.sin(a)+.08*Math.cos(2*a),.001+rand()**6*.007,0,Math.PI*2);
    c.fill();
  }
}

// A separate dark face shield fills the open visor of the simplified
// head mesh. It is purely a display surface, attached to the same link.
function shield() {
  const positions=[], indices=[];
  const rings=[
    [.373,.016,.021,.024],[.385,.014,.038,.033],
    [.408,.011,.056,.048],[.437,.008,.063,.054],
    [.465,.008,.066,.056],[.481,.008,.062,.052],[.492,.007,.054,.048]
  ];
  const slices=32;
  rings.forEach(([z,x,rx,ry],k)=>{
    for(let i=0;i<slices;i++){
      const a=2*Math.PI*i/slices;
      positions.push(x+rx*Math.cos(a),ry*Math.sin(a),z);
      if(k){
        const b=k*slices+i, c=k*slices+(i+1)%slices;
        indices.push(b-slices,c-slices,c,b-slices,c,b);
      }
    }
  });
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.BufferAttribute(new Float32Array(positions),3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

async function renderer(canvas,context) {
  const [spec,bytes]=await Promise.all([
    fetch(asset('model/meshes.json')).then(r=>r.json()),
    fetch(asset('model/meshes.bin')).then(r=>r.arrayBuffer())
  ]);
  const gl=new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  gl.setPixelRatio(Math.min(1.8,devicePixelRatio));
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(24,1,.01,40);
  camera.up.set(0,0,1);
  const env=new T.RoomEnvironment(), pm=new T.PMREMGenerator(gl);
  scene.environment=pm.fromScene(env,.03).texture;
  scene.environmentIntensity=1.08;
  pm.dispose(); env.dispose();
  for(const [color,power,x,y,z] of [
    [0xfffaf3,2.15,3,-4,6],[0xbbffff,3.1,-4,2,3],[0x76e0cf,1.3,1,2,.2],[0xd8e8ff,.8,-1,-3,1]
  ]){
    const lamp=new T.DirectionalLight(color,power);
    lamp.position.set(x,y,z);
    scene.add(lamp);
  }
  scene.add(new T.AmbientLight(0xffffff,.45));
  const finish=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness});
  const silver=finish(0xced6de,.8,.31), black=finish(0x20242a,.48,.36), glass=finish(0x111920,.68,.17);
  let offset=0;
  const elements=spec.map(({vertexCount,indexCount,black:dark,name})=>{
    const geo=new T.BufferGeometry();
    for(const key of ['position','normal']){
      geo.setAttribute(key,new T.BufferAttribute(new Float32Array(bytes,offset,vertexCount*3),3));
      offset+=vertexCount*12;
    }
    geo.setIndex(new T.BufferAttribute(new Uint16Array(bytes,offset,indexCount),1));
    offset=(offset+indexCount*2+3)&~3;
    return {geo,finish:name==='head_link'?glass:dark?black:silver};
  });
  // Tint the forecast by view angle. Depth against the real metal is retained.
  elements.push({geo:shield(),finish:finish(0x09101a,.6,.21)});
  const bodies=[0,.072,.14,.51].map((opacity,i)=>{
    const jade=new T.MeshStandardMaterial({transparent:true,depthWrite:false,opacity});
    jade.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float rim = 1. - abs(dot(normalize(vViewPosition),normal));
        float lambert = max(0., dot(normal,normalize(vec3(.55,.95,.3))));
        outgoingLight = mix(vec3(.003,.21,.175),vec3(.18,.92,.69),lambert);
        outgoingLight = mix(outgoingLight, vec3(.005,.43,.36), rim);
        diffuseColor.a = min(.92, opacity * (.48 + rim * .95 + .25 * (1.-lambert)));
        #include <opaque_fragment>
      `);
    };
    return elements.map(({geo,finish})=>{
      const mesh=new T.Mesh(geo,i?jade:finish);
      mesh.renderOrder=i;
      scene.add(mesh);
      return mesh;
    });
  });
  return {
    resize(w,h){gl.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();},
    draw(sim,ghosts,eye,target) {
      const poses=[sim,...ghosts];
      for(let k=0;k<4;k++){
        const a=poses[k];
        bodies[k].forEach((mesh,i)=>{
          mesh.visible=!!a;
          if(!a)return;
          if (i===spec.length) i=18;
          mesh.position.fromArray(a,i*7);
          mesh.quaternion.fromArray(a,i*7+3);
        });
      }
      camera.position.copy(eye);
      camera.lookAt(target);
      gl.render(scene,camera);
    }
  };
}

const fp=(p,i,project,height=0)=>project(p[7*i],p[7*i+1],p[7*i+2]+height);
function ellipse(c,x,y,w,h,opacity){
  c.save(); c.translate(x,y); c.scale(w,h);
  const fade=c.createRadialGradient(0,0,.03,0,0,1);
  fade.addColorStop(0,'rgba(26,58,59,'+opacity+')');
  fade.addColorStop(1,'rgba(36,55,63,0)');
  c.fillStyle=fade;c.fillRect(-1,-1,2,2);c.restore();
}

export async function studio() {
  const stage=$('stage'),hit=$('hit'),hint=$('hint');
  let canvas=document.createElement('canvas'),gpu,ctx,c,v,w,h;
  const context=canvas.getContext('webgl2',{alpha:true,antialias:true});
  if(context) {
    try { gpu=await renderer(canvas,context); }
    catch(e){console.warn('Switching to canvas',e);canvas=document.createElement('canvas');}
  }
  $('vector').before(canvas);
  canvas.id='robot';
  stage.tabIndex=0;
  stage.setAttribute('aria-label','G1 robot. Drag to push. Use arrow keys to rotate the camera.');
  let dirty=true;
  function resize(){
    w=stage.clientWidth;h=stage.clientHeight;
    if(!w||!h)return;
    if(gpu)gpu.resize(w,h);
    else ctx=surface(canvas,w,h);
    c=surface($('floor'),w,h);
    v=surface($('vector'),w,h);
    ink();
    dirty=true;
  }
  canvas.addEventListener('webglcontextlost',()=>{
    const replacement=document.createElement('canvas');
    replacement.id='robot';canvas.replaceWith(replacement);
    canvas=replacement;gpu=null;resize();
  });
  resize();
  new ResizeObserver(resize).observe(stage);

  const sim=pose(), phantoms=[pose(),pose(),pose()];
  let az=-1.04, elev=.122, zoom=1, dist=4.4;
  const target=vec(),eye=vec(),right=vec(),up=vec(),gaze=vec(),delta=vec();
  const focal=1/(2*Math.tan(Math.PI/15));
  function project(x,y,z){
    delta.set(x,y,z).sub(eye);
    const depth=-delta.dot(gaze);
    const s=h*focal/depth;
    return [w*.5+delta.dot(right)*s,h*.5-delta.dot(up)*s,depth];
  }
  function orbit(x,y) {
    az+=x;
    elev=clamp(elev+y,.03,1.38);dirty=true;
  }
  let rotating;
  stage.addEventListener('pointerdown', e=>{
    if(e.target!==stage||e.button!==0)return;
    rotating=[e.clientX,e.clientY];
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove',e=>{
    if(!rotating)return;
    orbit((rotating[0]-e.clientX)*.009,(e.clientY-rotating[1])*.007);
    rotating=[e.clientX,e.clientY];
  });
  stage.onlostpointercapture=()=>{rotating=null;};
  stage.onkeydown=e=>{
    const d={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[e.key];
    if(d){e.preventDefault();orbit(...d);}
  };
  stage.addEventListener('wheel',e=>{
    if(e.defaultPrevented||!document.body.classList.contains('wide'))return;
    e.preventDefault();
    zoom=clamp(zoom*Math.exp(e.deltaY*.001),.74,2);
    dirty=true;
  },{passive:false});

  function draw({q,path,n,arrow,pointer,hideHint,switched,portrait=false}){
    if(!w||!h||!q)return;
    dirty=false;
    forward(q,0,sim);
    const ghosts=path ? phantoms:[];
    if(path){
      for(let i=0;i<3;i++)forward(path,Math.max(1,Math.round(n*(i+1)/3))*36,ghosts[i]);
    }
    gaze.set(Math.cos(az)*Math.cos(elev),Math.sin(az)*Math.cos(elev),Math.sin(elev));
    right.set(-Math.sin(az),Math.cos(az),0);
    up.crossVectors(gaze,right);
    const last=ghosts[2];
    let dx=last?last[0]-q[0]:portrait?0:.7,dy=last?last[1]-q[1]:0;
    const gap=Math.max(1,Math.hypot(dx,dy)/2.1);
    dx/=gap;dy/=gap;
    const side=Math.abs(right.x*dx+right.y*dy);
    const depth=Math.abs(gaze.x*dx+gaze.y*dy);

    const focusX=q[0]+.47*dx,focusY=q[1]+.47*dy;
    const midZ=.69+clamp((q[2]-.74)*.6,-.21,.95);
    target.set(focusX,focusY,midZ);
    // Fit projected body landmarks before rendering. Widen quickly on
    // a hard shove, then ease back to the normal portrait distance.
    let radius=Math.max(4.06,(1.08+side)*h*focal/w)+depth*.46;
    function fit(p,j,z=0) {
      delta.fromArray(p,7*j).sub(target);
      delta.z+=z;
      const across=(Math.abs(delta.dot(right))+.115)*h/w;
      const vertical=Math.abs(delta.dot(up))+.09;
      radius=Math.max(radius,focal*Math.max(across,vertical)/.47+delta.dot(gaze));
    }
    for(const p of [sim,...ghosts]){
      fit(p,18,.52);
      for(const j of [0,7,13,26,34])fit(p,j);
    }
    radius=Math.min(10,radius);
    dist=switched||dist<radius?radius:dist*.88+radius*.12;
    eye.copy(gaze).multiplyScalar(dist*zoom).add(target);
    c.clearRect(0,0,w,h);
    const scale=h*focal/dist/zoom;
    const [x,y]=project(q[0],q[1],0);
    // Expanding rings sit in the world plane and follow the camera.
    const [cx,cy]=project(focusX,focusY,0);
    const flat=Math.sin(elev+.08);
    const mist=c.createRadialGradient(cx,cy,scale*.2,cx,cy,Math.min(w*.495,scale*1.39));
    mist.addColorStop(0,'#23847548');mist.addColorStop(.68,'#23847530');mist.addColorStop(1,'#23847500');
    c.strokeStyle=mist;c.lineWidth=.95;
    for(const r of [.75,.78,1.02,1.27]){
      c.beginPath();c.ellipse(cx,cy,scale*r,scale*r*flat*.68,0,0,Math.PI*2);c.stroke();
    }
    ellipse(c,x,y,scale*.55,scale*.09,.22);
    for(const p of [sim,...ghosts.slice(-1)]){
      for(const i of [7,13]){
        const [fx,fy]=project(p[i*7],p[i*7+1],0);
        const a=p===sim?.53:.14;
        ellipse(c,fx,fy,scale*.21,scale*.044,a*clamp(1.35-6*p[i*7+2],.17,1));
      }
    }
    if(gpu) gpu.draw(sim,ghosts,eye,target);
    else {
      ctx.clearRect(0,0,w,h);
      drawFallback(ctx,w,h,{sim,ghosts,project});
    }
    const a=[0,7,13,16,26,34].map(i=>fp(sim,i,project));
    a.push(fp(sim,18,project,.48));
    const xs=a.map(k=>k[0]),ys=a.map(k=>k[1]),margin=Math.max(15,scale*.12);
    const l=clamp(Math.min(...xs)-margin,0,w), t=clamp(Math.min(...ys)-margin,0,h);
    hit.style.cssText='left:'+l+'px;top:'+t+'px;width:'+(Math.min(w,Math.max(...xs)+margin)-l)+'px;height:'+(Math.min(h,Math.max(...ys)+margin)-t)+'px';
    const [tx,ty]=fp(sim,16,project,.18);
    const stem=clamp(scale*.38,32,144);
    const reverse=true;
    hint.classList.toggle('reverse',reverse);
    hint.classList.toggle('faded',hideHint||!!arrow||!!rotating||tx<stem+hint.offsetWidth);
    hint.style.setProperty('--stem',stem+'px');
    hint.style.left=(tx-stem-hint.offsetWidth)+'px';
    hint.style.top=ty+'px';
    v.clearRect(0,0,w,h);
    if(!arrow)return;
    const end=project(sim[112]+arrow[0],sim[113]+arrow[1],sim[114]+.18+arrow[2]);
    const sx=pointer?pointer[0]:tx,sy=pointer?pointer[1]:ty;
    const vx=pointer?pointer[2]-sx:end[0]-sx,vy=pointer?pointer[3]-sy:end[1]-sy;
    const angle=Math.atan2(vy,vx), len=Math.max(13,Math.hypot(vx,vy));
    v.save();v.translate(sx,sy);v.rotate(angle);v.lineCap='round';
    v.fillStyle=v.strokeStyle='#ed602e';
    v.shadowColor='#ffffffb0';v.shadowBlur=4;
    v.lineWidth=3.5;
    v.beginPath();v.moveTo(0,0);v.lineTo(len-4,0);v.stroke();
    v.beginPath();v.moveTo(len,0);v.lineTo(len-15,7);v.lineTo(len-15,-7);v.closePath();v.fill();
    v.beginPath();v.arc(0,0,5,0,2*Math.PI);v.fill();
    v.lineWidth=1.4;v.beginPath();v.arc(0,0,10,0,2*Math.PI);v.stroke();
    v.restore();
  }
  return {draw, get dirty(){return dirty;}, get azimuth(){return az;}, home(){az=-1.04;elev=.122;zoom=1;dirty=true;}};
}

export function strip(path, actual=false){
  const canvas=$('sequence'), w=canvas.clientWidth,h=canvas.clientHeight;
  if(!w||!path)return;
  const c=surface(canvas,w,h);
  const s=Math.min(w/5.5,h/1.65);
  for(let k=0;k<5;k++){
    const q=forward(path,k*8*36,pose());
    c.save();
    c.beginPath();c.rect(w*k/5,0,w/5,h);c.clip();
    const x0=w*(k+.5)/5;
    const project=(x,y,z)=>[x0+s*((x-q[0])*.91+(y-q[1])*.414),h*.5+s*(.68-z),4-.414*x+.91*y];
    ellipse(c,x0,h*.5+s*.68,s*.46,s*.045,.22);
    const prediction=k>0&&!actual;
    drawFallback(c,w,h,{sim:prediction?null:q,ghosts:prediction?[q]:[],project});
    c.restore();
  }
}
