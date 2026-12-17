// Project the G1's visual frames directly. Local profile dimensions are in mm.
function local(pose, id, x = 0, y = 0, z = 0) {
  const j = id * 7;
  const a = pose[j+3], b = pose[j+4], c = pose[j+5], d = pose[j+6];
  const u = 2*(b*z-c*y), v = 2*(c*x-a*z), w = 2*(a*y-b*x);
  return [pose[j]   + .001*(x+d*u+b*w-c*v),
          pose[j+1] + .001*(y+d*v+c*u-a*w),
          pose[j+2] + .001*(z+d*w+a*v-b*u)];
}

const metal = ['#73808a','#bbc5cb','#f8fcfd','#d9e1e5','#a1adb5','#5c6974','#98a5ac'];
const rubber = ['#10171c','#334048','#45545f','#263037','#10161c','#080c10','#2b363e'];
const glass = ['#131c20','#27343b','#485962','#152026','#06090d','#0d151a','#43515b'];
const jade = ['#009982','#5bd3bd','#a0f1db','#71dfc8','#45c6af','#009982','#20af99'];
const deepJade = ['#007967','#0caa91','#54d5b8','#1fbea4','#009982','#007c6e','#20aa98'];
const stops = [0,.11,.32,.49,.68,.93,1];

function softShadow(ctx, x, y, rx, ry, alpha, ghost) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(rx,ry);
  ctx.globalAlpha *= alpha;
  const g = ctx.createRadialGradient(0,0,0,0,0,1);
  g.addColorStop(0, ghost ? '#00816d' : '#182a31');
  g.addColorStop(.48, ghost ? '#00998260' : '#1d333e65');
  g.addColorStop(1, ghost ? '#00998200' : '#223b4500');
  ctx.fillStyle = g;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();
}

// Estimate the pixel scale from the local projection Jacobian. This also
// works for a nearly vertical camera and while zooming or orbiting.
function scaleAt(pose, project) {
  const x = pose[0], y = pose[1], z = pose[2];
  const p = project(x,y,z), a = project(x+.04,y,z);
  const b = project(x,y+.04,z), c = project(x,y,z+.04);
  return Math.hypot(a[0]-p[0],a[1]-p[1],b[0]-p[0],b[1]-p[1],
                    c[0]-p[0],c[1]-p[1]) / (40*Math.SQRT2);
}

// Align the sensor window and its reflection with the projected head, even
// when the camera passes behind it.
function helmet(ctx, at, unit, ghost, faint) {
  const p = at(18,3,0,460), up = at(18,3,0,530), f = at(18,73,0,460);
  const angle = Math.atan2(up[1]-p[1],up[0]-p[0])+Math.PI/2;
  const lateral = ((f[0]-p[0])*Math.cos(angle)+(f[1]-p[1])*Math.sin(angle))/(70*unit);
  const profile = Math.min(1,Math.abs(lateral));
  const facing = f[2] < p[2];
  ctx.translate(p[0],p[1]);
  ctx.rotate(angle);
  ctx.scale(unit,unit);
  ctx.beginPath();
  ctx.moveTo(0,-70);
  ctx.bezierCurveTo(52,-70,77,-42,73,2);
  ctx.bezierCurveTo(68,44,50,66,0,65);
  ctx.bezierCurveTo(-50,66,-68,44,-73,2);
  ctx.bezierCurveTo(-77,-42,-52,-70,0,-70);
  if (faint) {
    ctx.fillStyle = deepJade[3];
    ctx.fill();
    return;
  }
  const finish = ghost ? deepJade : glass;
  const coat = ctx.createRadialGradient(-30,-54,3,-20,-34,114);
  coat.addColorStop(0,ghost ? '#b6ffef' : '#96a5af');
  coat.addColorStop(.33,finish[2]);
  coat.addColorStop(.85,finish[4]);
  coat.addColorStop(1,finish[6]);
  ctx.fillStyle = coat;
  ctx.fill();
  ctx.clip();
  ctx.scale(lateral < 0 ? -1 : 1,1);
  const left = facing ? -67+72*profile : 73-68*Math.pow(profile,4);
  const right = 67+12*profile;
  ctx.fillStyle = ghost ? '#008b77' : '#070d10';
  ctx.beginPath();
  const radius = Math.max(0,Math.min(16,(right-left)/2));
  ctx.moveTo(left+radius,-23);
  ctx.arcTo(right,-23,right,26,radius);
  ctx.arcTo(right,26,left,26,radius);
  ctx.arcTo(left,26,left,-23,radius);
  ctx.arcTo(left,-23,right,-23,radius);
  ctx.fill();
  if (right-left > 14) {
    const x = left+(right-left)*.54;
    ctx.fillStyle = ghost ? '#c7fff3' : '#88ece4';
    ctx.fillRect(x-(right-left)*.23,-1,(right-left)*.46,3.5);
    ctx.fillStyle = '#d4f1fa70';
    ctx.fillRect(left+8,-19,(right-left-12)*.87,1.7);
  }
  if (profile>.45) {
    ctx.fillStyle = finish[1];
    ctx.beginPath();
    ctx.ellipse(-32*profile,14,16*profile,17,0,0,Math.PI*2);
    ctx.fill();
    ctx.strokeStyle = ghost ? '#a4ffeb' : '#82919a';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function figure(ctx, pose, project, ghost, faint) {
  const unit = scaleAt(pose,project);
  if (!(unit > 0 && Number.isFinite(unit))) return;
  const at = (id,x,y,z) => project(...local(pose,id,x,y,z));
  const parts = [];
  function shell(a,b,r,s=r,finish=metal,profile='') {
    parts.push({a,b,r:r*unit,s:s*unit,finish,profile,depth:a[2]+b[2]});
  }
  function joint(p,r,finish=metal) {
    shell(p,p,r,r,finish,'joint');
  }

  const [x,y] = project(pose[0],pose[1],0);
  softShadow(ctx,x,y,unit*422,unit*83,.11,ghost);
  for (const id of [7,13]) {
    for (const along of [-26,36,91]) {
      const [fx,fy,fz] = local(pose,id,along,0,-31);
      const q = project(fx,fy,0);
      softShadow(ctx,q[0],q[1],unit*89,unit*24,.25*Math.max(0,1-Math.abs(fz)*6),ghost);
    }
  }
  for (const [id,z] of [[16,160],[18,460]]) {
    const [bx,by,bz] = local(pose,id,0,0,z);
    const b = project(bx,by,0);
    softShadow(ctx,b[0],b[1],unit*210,unit*50,.29*(1-Math.abs(bz)*3),ghost);
  }
  const shoulder = at(16,0,0,226), edge = at(16,0,100,226);
  const side = Math.min(1,Math.hypot(edge[0]-shoulder[0],edge[1]-shoulder[1])/(100*unit));
  shell(at(1,0,0,-41),at(1,0,0,-103),65+11*side,60,metal,'plate');
  shell(at(14,0,0,54),at(14,0,0,-6),48,48,rubber,'plate');
  shell(at(16,0,0,299),at(16,0,0,368),47,39,rubber,'plate');
  shell(shoulder,at(16,0,0,18),82+27*side,61+12*side,metal,'chest');
  shell(at(18,0,0,459),at(18,7,0,437),70,62,glass,'helmet');

  for (const sign of [1,-1]) {
    const h = sign === 1 ? 2 : 8;
    const s = sign === 1 ? 19 : 27;
    // Individual actuator housings keep the joint centres visible in profile.
    shell(at(h,0,-10*sign,0),at(h,0,63*sign,-15),47,44,rubber);
    shell(at(h+1,9,0,0),at(h+2,4,0,0),49,42,metal,'plate');
    joint(at(h+1,8,sign*34,0),31,rubber);
    shell(at(h+2,5,0,-6),at(h+3),44,36,metal,'thigh');
    shell(at(h+3,6,0,0),at(h+4),37,17,metal,'shin');
    joint(at(h+3,0,sign*30,0),28);
    shell(at(h+4,0,0,5),at(h+5),20,17,rubber);
    shell(at(h+5,-43,0,-8),at(h+5,118,0,-15),26,18,rubber,'sole');
    shell(at(s,0,0,0),at(s+1),32,36);
    shell(at(s+1),at(s+2),39,32,metal,'plate');
    shell(at(s+2,0,0,-5),at(s+3),33,29);
    shell(at(s+3),at(s+4),29,26,metal,'plate');
    joint(at(s+3,0,sign*22,0),22);
    shell(at(s+4),at(s+5),28,27);
    shell(at(s+5),at(s+6),26,24,metal,'plate');
    shell(at(s+6),at(s+7),26,21);
    shell(at(s+7),at(s+7,63,0,4),21,25,rubber);
    shell(at(s+7,32,0,19),at(s+7,73,-sign*22,49),11,8,rubber);
    for (let j=0;j<4;j++) {
      const z = 24-15*j;
      shell(at(s+7,58,0,z),at(s+7,[112,125,118,104][j],-sign*23,z-5),8,6,rubber);
    }
  }

  // Sort in camera space, where smaller depth is nearer.
  parts.sort((a,b) => b.depth-a.depth);
  for (const {a,b,r,s,finish,profile} of parts) {
    const dx = b[0]-a[0], dy = b[1]-a[1], l = Math.hypot(dx,dy);
    const m = Math.max(r,s);
    const palette = ghost ? finish === metal ? jade : deepJade : finish;
    ctx.save();
    if (profile === 'helmet') {
      helmet(ctx,at,unit,ghost,faint);
      ctx.restore();
      continue;
    }
    ctx.translate(a[0],a[1]);
    ctx.rotate(Math.atan2(dy,dx));
    if (profile === 'sole' && dx<0) ctx.scale(1,-1);
    const direction = dy+.44*dx >= 0 ? 1 : -1;
    if (faint) {
      ctx.fillStyle = palette[4];
    } else {
      const stripe = ctx.createLinearGradient(0,m*direction,0,-m*direction);
      stops.forEach((pos,j) => stripe.addColorStop(pos,palette[j]));
      ctx.fillStyle = stripe;
    }
    ctx.beginPath();
    if (profile === 'joint' || l < m*.22) {
      ctx.arc(l/2,0,m,0,Math.PI*2);
    } else if (profile === 'sole') {
      ctx.moveTo(-r*.9,r*.83);
      ctx.quadraticCurveTo(-r*1.3,-r*.82,0,-r);
      ctx.bezierCurveTo(l*.38,-r,l*.46,-s*.7,l,-s*.64);
      ctx.quadraticCurveTo(l+s*1.3,-s*.6,l+s*.94,s*.76);
      ctx.quadraticCurveTo(l+s*.7,s*1.2,l*.76,s);
      ctx.closePath();
    } else {
      const cap = profile === 'plate' ? .45 : .84;
      const end = profile === 'chest' ? .37 : profile === 'plate' ? .48 : .82;
      const belly = profile === 'shin' ? .16 : profile === 'thigh' ? .075 : 0;
      ctx.moveTo(0,-r);
      ctx.bezierCurveTo(l*.36,-r*(1+belly),l*.70,-s,l,-s);
      ctx.bezierCurveTo(l+1.33*s*end,-s,l+1.33*s*end,s,l,s);
      ctx.bezierCurveTo(l*.7,s,l*.36,r*(1+belly),0,r);
      if (profile === 'chest') {
        ctx.bezierCurveTo(-r*.58,r,-r*.82,r*.84,-r*.88,0);
        ctx.bezierCurveTo(-r*.82,-r*.84,-r*.58,-r,0,-r);
      } else {
        ctx.bezierCurveTo(-1.33*r*cap,r,-1.33*r*cap,-r,0,-r);
      }
    }
    ctx.fill();
    if (!faint) {
      ctx.strokeStyle = ghost ? '#00867183' : '#2d3b453c';
      ctx.lineWidth = Math.min(.84,unit*2);
      ctx.stroke();
      if (profile === 'joint') {
        const glint = ctx.createRadialGradient(-.45*m,.28*m,0,-.35*m,.26*m,m*1.14);
        glint.addColorStop(0,'#ffffffaa');
        glint.addColorStop(.42,'#ffffff16');
        glint.addColorStop(1,ghost ? '#00736344' : '#0d19273a');
        ctx.fillStyle = glint;
        ctx.fill();
        ctx.strokeStyle = ghost ? '#eafff99c' : '#eef9ffb5';
        ctx.beginPath();
        ctx.arc(0,0,r*.8,0,Math.PI*2);
        ctx.stroke();
        ctx.fillStyle = ghost ? '#00877050' : '#42536565';
        ctx.beginPath();
        ctx.arc(0,0,r*.34,0,Math.PI*2);
        ctx.fill();
      } else if (profile && l > .6*m) {
        ctx.clip();
        // Recessed seams in the brushed panels.
        const x = l*(profile === 'chest' ? .17 : .79);
        ctx.strokeStyle = ghost ? '#006e6459' : '#1a354752';
        ctx.lineWidth = 1.8*unit;
        ctx.beginPath();
        ctx.moveTo(x,-m);
        ctx.quadraticCurveTo(x+.34*m*direction,0,x,m);
        ctx.stroke();
        if (profile === 'chest') {
          ctx.fillStyle = ghost ? '#00857399' : '#25353eac';
          ctx.fillRect(l*.12,-r*.45,5*unit,r*.90);
          ctx.fillStyle = ghost ? '#95f5d9' : '#b1fbef';
          ctx.fillRect(l*.12,-r*.10,3*unit,r*.20);
          ctx.fillStyle = ghost ? '#00857344' : '#2338474f';
          for (let j=0;j<3;j++) ctx.fillRect(l*.64+7*j*unit,-s*.27,3*unit,s*.54);
        }
      }
    }
    ctx.restore();
  }
}

// Composite a complete prediction at once so overlapping links retain a
// uniform translucency. Recycle one temporary drawing surface across frames.
let layer;
export function drawFallback(ctx, w, h, {sim, ghosts = [], project}) {
  if (w <= 0 || h <= 0) return;
  ctx.save();
  if (ghosts.length) {
    if (!layer) layer = document.createElement('canvas').getContext('2d');
    const ratio = Math.max(1,Math.min(1.75,ctx.canvas.width/w,Math.sqrt(1.1e6/(w*h))));
    const width = Math.ceil(w*ratio), height = Math.ceil(h*ratio);
    if (layer.canvas.width !== width) layer.canvas.width = width;
    if (layer.canvas.height !== height) layer.canvas.height = height;
    layer.setTransform(width/w,0,0,height/h,0,0);
    for (let i=0;i<ghosts.length;i++) {
      if (!ghosts[i]) continue;
      const end = i === ghosts.length-1;
      layer.clearRect(0,0,w,h);
      figure(layer,ghosts[i],project,true,!end);
      ctx.globalAlpha = end ? .54 : .07+.08*i/ghosts.length;
      ctx.drawImage(layer.canvas,0,0,w,h);
    }
    ctx.globalAlpha = 1;
  }
  if (sim) figure(ctx,sim,project,false,false);
  ctx.restore();
}
