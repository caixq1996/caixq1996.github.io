import * as T from './vendor/three.min.js';

const vector = (...args) => new T.Vector3(...args);
const clamp = (a, min, max) => Math.max(min, Math.min(a, max));

async function data(file) {
  const result = await fetch('replay/' + file);
  if (!result.ok) throw new Error(file);
  return file.endsWith('.json') ? result.json() : result.arrayBuffer();
}

// One local indexed mesh per visual geom. Each frame stores world-space
// positions and xyzw rotations in the same order as the geometry manifest.
function robotParts(spec, bytes, scene) {
  let offset = 0;
  const silver = new T.MeshStandardMaterial({color:0xa7afb9,metalness:.65,roughness:.32});
  const graphite = new T.MeshStandardMaterial({color:0x30343b,metalness:.48,roughness:.34});
  const glass = new T.MeshStandardMaterial({color:0x262a30,metalness:.74,roughness:.19});
  return spec.map(({name,black,vertexCount,indexCount}) => {
    const geometry = new T.BufferGeometry();
    for (const attr of ['position','normal']) {
      geometry.setAttribute(attr,new T.BufferAttribute(new Float32Array(bytes,offset,vertexCount*3),3));
      offset += vertexCount * 12;
    }
    geometry.setIndex(new T.BufferAttribute(new Uint16Array(bytes,offset,indexCount),1));
    offset = (offset + indexCount * 2 + 3) & ~3;
    const mesh = new T.Mesh(geometry,name==='head_link' ? glass : black ? graphite : silver);
    mesh.name = name;
    scene.add(mesh);
    return mesh;
  });
}

function light(scene, color, intensity, pos) {
  const lamp = new T.DirectionalLight(color,intensity);
  lamp.position.set(...pos);
  scene.add(lamp);
}

function floor(scene) {
  const grid = new T.GridHelper(14,56,0x626972,0x626972);
  grid.rotation.x = Math.PI/2;
  grid.material.transparent = true;
  grid.material.opacity = .29;
  scene.add(grid);
  const surface = document.createElement('canvas');
  surface.width = surface.height = 128;
  const ctx = surface.getContext('2d');
  const shadow = ctx.createRadialGradient(64,64,0,64,64,64);
  shadow.addColorStop(0,'rgba(0,0,0,.95)');
  shadow.addColorStop(1,'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(0,0,128,128);
  const tex = new T.CanvasTexture(surface);
  return [0,7,13,16,18].map(id => {
    const contact = new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({
      map:tex, transparent:true, depthWrite:false, fog:false
    }));
    contact.position.z = .001;
    scene.add(contact);
    return {id,contact};
  });
}

async function webGL(canvas,context) {
  const [spec, geometry] = await Promise.all(['meshes.json','meshes.bin'].map(data));
  const renderer = new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio));
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(26,1,.01,26);
  camera.up.set(0,0,1);
  const env = new T.RoomEnvironment();
  const pmrem = new T.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(env,.04).texture;
  scene.environmentIntensity = .65;
  pmrem.dispose();
  env.dispose();
  light(scene,0xffffff,2.1,[-3,-4,5]);
  light(scene,0xff6629,6,[4,1,.5]);
  light(scene,0xbbd5ff,1.55,[2,-1,4]);
  scene.add(new T.AmbientLight(0xffffff,.62));
  const parts = robotParts(spec,geometry,scene);
  const contacts = floor(scene);

  // Render the predicted body at its own world coordinates. A translucent
  // Fresnel rim keeps the simulated body visible even when the two overlap.
  const glow = new T.MeshStandardMaterial({color:0x169ec7,emissive:0x064566,
    roughness:.55,transparent:true,depthTest:false,depthWrite:false});
  glow.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.2);
      float scan = smoothstep(.65, 1., sin(gl_FragCoord.y * 1.57));
      outgoingLight = vec3(0.005, 0.38, 0.64) * (0.58 + abs(normal.y)*.8)
        + vec3(.14, .85, 1.) * (rim * 1.3 + scan * .27);
      diffuseColor.a = min(1., opacity + .45 * rim + scan * .13);
      #include <opaque_fragment>
    `);
  };
  const ghost = parts.map(part => {
    const mesh = new T.Mesh(part.geometry,glow);
    mesh.renderOrder = 2;
    scene.add(mesh);
    return mesh;
  });
  const arrow = new T.Group();
  const orange = new T.MeshBasicMaterial({color:0xff602b,transparent:true,depthTest:false});
  const shaft = new T.Mesh(new T.CylinderGeometry(.014,.014,.32,12),orange);
  const tip = new T.Mesh(new T.ConeGeometry(.053,.115,18),orange);
  shaft.position.y=-.275;
  tip.position.y=-.0575;
  shaft.renderOrder=tip.renderOrder=4;
  arrow.renderOrder=4;
  arrow.add(tip,shaft);
  scene.add(arrow);
  const axis = vector(0,1,0);
  // End-on arrows collapse to a point. Use a ring with a dot (toward
  // the camera) or a cross (away) when the arrow is nearly axial.
  const endMarkers=[false,true].map(toward => {
    const texture=document.createElement('canvas');
    texture.width=texture.height=128;
    const ctx=texture.getContext('2d');
    ctx.lineWidth=12;
    ctx.strokeStyle=ctx.fillStyle='#ff602b';
    ctx.beginPath(); ctx.arc(64,64,54,0,Math.PI*2); ctx.stroke();
    ctx.beginPath();
    if (toward) { ctx.arc(64,64,17,0,Math.PI*2); ctx.fill(); }
    else { ctx.moveTo(41,41); ctx.lineTo(87,87); ctx.moveTo(41,87); ctx.lineTo(87,41); ctx.stroke(); }
    const map=new T.CanvasTexture(texture);
    map.colorSpace=T.SRGBColorSpace;
    const icon=new T.Mesh(new T.PlaneGeometry(.16,.16),new T.MeshBasicMaterial({
      map,transparent:true,depthTest:false,depthWrite:false
    }));
    icon.renderOrder=5;
    scene.add(icon);
    return icon;
  });

  function position(meshes,pose,visible) {
    meshes.forEach((part,i) => {
      part.visible=visible;
      if (!visible) return;
      part.position.fromArray(pose,i*7);
      part.quaternion.fromArray(pose,i*7+3);
    });
  }
  renderer.setScissorTest(true);
  return {
    resize(w,h) { renderer.setSize(w,h,false); },
    panel(x,y,w,h,state) {
      const {sim,imag,layer,dir,forceScale,instant,azimuth,elevation}=state;
      const overlay=layer==='both' && !!imag;
      const imagined=layer==='imag' && !!imag;
      glow.opacity=overlay ? .29 : .78;
      position(parts,sim,!imagined);
      position(ghost,imag,!!imag);
      const body=imagined ? ghost : parts;
      arrow.visible=state.arrow;
      if (state.arrow) {
        const origin=instant ? body[0] : body[16];
        const direction=vector(...dir).normalize();
        arrow.position.set(0,0,instant ? -.04 : .15).applyQuaternion(origin.quaternion)
          .add(origin.position).addScaledVector(direction,-.091);
        arrow.quaternion.setFromUnitVectors(axis,direction);
        shaft.scale.y=forceScale;
        shaft.position.y=-.115-.16*forceScale;
      }
      for (const {id,contact} of contacts) {
        const p=body[id].position;
        contact.position.set(p.x,p.y,.001);
        const size=(id===0 ? .64 : .41) + p.z*.65;
        contact.scale.set(size,size,1);
        contact.material.opacity=clamp(1.05-p.z*1.5,id===0 ? .33 : 0,.9);
      }
      const target=body[0].position.clone();
      const gaze=vector(Math.cos(azimuth)*Math.cos(elevation),
        Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation));
      const aspect=w/h;
      let radius=4.18*Math.max(1,.81/aspect);
      if (overlay || state.follow) {
        const gap=overlay ? vector().subVectors(ghost[0].position,target) : vector(...state.follow,0);
        target.addScaledVector(gap,.5);
        const sideways=Math.abs(gap.y*Math.cos(azimuth)-gap.x*Math.sin(azimuth));
        const depth=Math.abs(gaze.dot(gap));
        radius=Math.max(radius, (1.53+sideways)/(aspect*.46)) + depth*.5;
      }
      target.z=.69;
      camera.position.copy(gaze).multiplyScalar(radius).add(target);
      camera.lookAt(target);
      endMarkers.forEach(icon => icon.visible=false);
      if (arrow.visible) {
        const facing=gaze.dot(vector(...dir));
        if (Math.abs(facing)>.955) {
          arrow.visible=false;
          const icon=endMarkers[Number(facing>0)];
          icon.visible=true;
          icon.position.copy(arrow.position);
          icon.quaternion.copy(camera.quaternion);
        }
      }
      camera.aspect=aspect;
      camera.updateProjectionMatrix();
      const bottom=canvas.clientHeight-y-h;
      renderer.setViewport(x,bottom,w,h);
      renderer.setScissor(x,bottom,w,h);
      renderer.render(scene,camera);
      // Enclose both moving silhouettes, leaving the floor free for orbiting.
      const anchors=[];
      for (const parts of overlay ? [body,ghost] : [body]) {
        for (const i of [0,7,13,16,26,34]) anchors.push(parts[i].position.clone().project(camera));
        anchors.push(vector(0,0,.5).applyQuaternion(parts[18].quaternion).add(parts[18].position).project(camera));
      }
      const xs=anchors.map(a => w*(a.x+1)/2), ys=anchors.map(a => h*(1-a.y)/2);
      const margin=Math.max(20,h*.08);
      return [Math.min(...xs)-margin, Math.min(...ys)-margin, Math.max(...xs)+margin, Math.max(...ys)+margin];
    }
  };
}

async function planar(canvas) {
  const { drawFlat }=await import('./flat.js');
  const ctx=canvas.getContext('2d');
  return {
    resize(w,h) {
      const ratio=Math.min(2,devicePixelRatio);
      canvas.width=w*ratio;
      canvas.height=h*ratio;
      ctx.scale(ratio,ratio);
    },
    panel(x,y,w,h,state) {
      ctx.save();
      ctx.translate(x,y);
      drawFlat(ctx,w,h,state);
      ctx.restore();
    }
  };
}

export async function buildScene(stage,orbit) {
  let canvas=document.createElement('canvas');
  const context=canvas.getContext('webgl2',{antialias:true,alpha:true});
  let renderer, w, h, stacked, states;
  let azimuth=Math.PI+.17, elevation=.145;
  if (context) {
    try { renderer=await webGL(canvas,context); }
    catch (error) { console.warn('Using the 2D renderer.',error); }
  }
  if (!renderer) {
    canvas=document.createElement('canvas');
    renderer=await planar(canvas);
  }
  const targets=[...stage.querySelectorAll('.push-target')];
  function redraw() {
    if (!states || !w || !h) return;
    states.forEach((state,side) => {
      const viewport=stacked ? [0,side*h/2,w,h/2] : [side*w/2,0,w/2,h];
      const bounds=renderer.panel(...viewport,{...state,azimuth,elevation});
      const [x,y,width,height]=viewport;
      const [left,top,right,bottom]=bounds || [width*.2,height*.15,width*.8,height*.85];
      const target=targets[side];
      const l=Math.max(0,left), t=Math.max(0,top);
      target.style.left=(x+l)+'px';
      target.style.top=(y+t)+'px';
      target.style.width=(Math.min(width,right)-l)+'px';
      target.style.height=(Math.min(height,bottom)-t)+'px';
    });
  }
  function resize() {
    w=stage.clientWidth;
    h=stage.clientHeight;
    stacked=w<h*1.06;
    stage.classList.toggle('stack',stacked);
    renderer.resize(w,h);
    redraw();
  }
  function rotate(horizontal,vertical) {
    orbit();
    azimuth+=horizontal;
    elevation=clamp(elevation+vertical,.016,1.18);
    redraw();
  }
  function attach() {
    stage.prepend(canvas);
    canvas.tabIndex=0;
    canvas.setAttribute('aria-label','Synchronized robots. Arrow keys rotate the camera. Space plays or pauses.');
    let drag;
    canvas.onpointerdown=e => {
      drag={x:e.clientX,y:e.clientY};
      canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove=e => {
      if (!drag) return;
      rotate((drag.x-e.clientX)*.012,(e.clientY-drag.y)*.007);
      drag={x:e.clientX,y:e.clientY};
    };
    canvas.onlostpointercapture=() => { drag=null; };
    canvas.onkeydown=e => {
      const delta={ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[e.key];
      if (delta) { e.preventDefault(); rotate(...delta); }
    };
    resize();
  }
  if (context && canvas===context.canvas) {
    canvas.addEventListener('webglcontextlost',async () => {
      const next=document.createElement('canvas');
      renderer=await planar(next);
      canvas.remove();
      canvas=next;
      attach();
    },{once:true});
  }
  attach();
  new ResizeObserver(resize).observe(stage);
  return {
    draw(pair) { states=pair; redraw(); },
    azimuth:() => azimuth,
    view(index) {
      azimuth=[Math.PI+.17,Math.PI+.93,Math.PI*1.5+.17][index];
      elevation=[.145,.23,.13][index];
      redraw();
    }
  };
}
