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

export async function buildScene(canvas,context,stage,orbit) {
  const [spec, geometry, buffer] = await Promise.all(['meshes.json','meshes.bin','poses.bin'].map(data));
  const poses = new Float32Array(buffer);
  const frames = 111;
  if (poses.length !== 2 * frames * spec.length * 7) throw new Error('Incomplete replay');
  const renderer = new T.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio));
  renderer.setScissorTest(true);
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
  const torso = parts.find(p => p.name==='torso_link');
  const dirs = [vector(70.80,-495.08,0).normalize(),vector(102.32,-489.54,0).normalize()];
  const arrow = new T.Group();
  const orange = new T.MeshBasicMaterial({color:0xff5621});
  const shaft = new T.Mesh(new T.CylinderGeometry(.013,.013,.32,12),orange);
  const tip = new T.Mesh(new T.ConeGeometry(.052,.115,18),orange);
  shaft.position.y = -.275;
  tip.position.y = -.0575;
  arrow.add(tip,shaft);
  scene.add(arrow);
  const axis = vector(0,1,0);
  // The pelvis position is the floating-base origin. Plot the same time and
  // height scales for both policies so the two traces can be read together.
  const charts = [...stage.querySelectorAll('.height')].map((el,side) => {
    const z = Array.from({length:frames},(_,i) => poses[((side*frames+i)*spec.length)*7+2]);
    const path = 'M'+z.map((v,i) => i+','+(34-32*v).toFixed(2)).join(' L');
    el.hidden = false;
    el.innerHTML = 'Hip height &nbsp;<b></b><svg viewBox="-2 0 114 35" aria-hidden="true">' +
      '<path opacity=".24" d="'+path+'"/><path d="'+path+'"/>' +
      '<circle r="2.5" fill="currentColor"/></svg>';
    return n => {
      const x = n, y = 34-32*z[n];
      el.querySelector('b').textContent = z[n].toFixed(2)+' m';
      el.querySelector('path+path').setAttribute('d','M'+z.slice(0,n+1).map((v,i) => i+','+(34-32*v).toFixed(2)).join(' L'));
      el.querySelector('circle').setAttribute('transform','translate('+x+' '+y+')');
    };
  });

  let azimuth = Math.PI + .14, elevation = .135, w, h, frame, stacked;
  function draw(n) {
    frame = n;
    if (!w || !h) return;
    const aspect = camera.aspect;
    const radius = 4.1 * Math.max(1,.81/aspect);
    for (let side=0;side<2;side++) {
      charts[side](n);
      let offset = (side*frames+n)*parts.length*7;
      for (const part of parts) {
        part.position.fromArray(poses,offset);
        part.quaternion.fromArray(poses,offset+3);
        offset += 7;
      }
      arrow.visible = n>=20 && n<30;
      if (arrow.visible) {
        arrow.position.set(-.07,0,.15).applyQuaternion(torso.quaternion).add(torso.position);
        arrow.quaternion.setFromUnitVectors(axis,dirs[side]);
      }
      for (const {id,contact} of contacts) {
        const p = parts[id].position;
        contact.position.set(p.x,p.y,.001);
        const size = (id === 0 ? .64 : .41) + p.z*.65;
        contact.scale.set(size,size,1);
        contact.material.opacity = clamp(1.05-p.z*1.5,id === 0 ? .33 : 0,.9);
      }
      const target = parts[0].position.clone();
      target.z = .69;
      camera.position.set(Math.cos(azimuth)*Math.cos(elevation),
        Math.sin(azimuth)*Math.cos(elevation),Math.sin(elevation)).multiplyScalar(radius).add(target);
      camera.lookAt(target);
      const viewport = stacked ? [0,(1-side)*h/2,w,h/2] : [side*w/2,0,w/2,h];
      renderer.setViewport(...viewport);
      renderer.setScissor(...viewport);
      renderer.render(scene,camera);
    }
  }
  function resize() {
    w = stage.clientWidth;
    h = stage.clientHeight;
    renderer.setSize(w,h,false);
    stacked = w < h * 1.06;
    stage.classList.toggle('stack',stacked);
    camera.aspect = stacked ? 2*w / h : w / (2*h);
    camera.updateProjectionMatrix();
    draw(frame ?? 25);
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label','Synchronized robots. Use arrow keys to rotate the camera and space to play or pause.');
  function rotate(horizontal,vertical) {
    orbit();
    azimuth += horizontal;
    elevation = clamp(elevation+vertical,.016,1.18);
    draw(frame);
  }
  let drag;
  canvas.onpointerdown = e => {
    drag = {x:e.clientX, y:e.clientY};
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!drag) return;
    rotate((drag.x-e.clientX)*.012,(e.clientY-drag.y)*.007);
    drag = {x:e.clientX,y:e.clientY};
  };
  canvas.onlostpointercapture = () => { drag = null; };
  canvas.onkeydown = e => {
    const delta = {ArrowLeft:[-.15,0],ArrowRight:[.15,0],ArrowUp:[0,.08],ArrowDown:[0,-.08]}[e.key];
    if (delta) { e.preventDefault(); rotate(...delta); }
  };
  return { draw, view(index) {
    azimuth = [Math.PI+.14,Math.PI+.93,Math.PI*1.5+.17][index];
    elevation = [.135,.23,.13][index];
    draw(frame);
  }};
}
