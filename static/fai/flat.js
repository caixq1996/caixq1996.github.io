// Canvas fallback. Each short link is attached to its corresponding G1
// visual transform, with local offsets in metres for the helmet and digits.
function point(pose, id, x = 0, z = 0) {
  const i = id * 7;
  const [a, b, c, d] = pose.subarray(i + 3, i + 7);
  const u = 2*b*z, v = 2*(c*x - a*z), w = -2*b*x;
  return [pose[i] + x + d*u + b*w - c*v,
          pose[i+1] + d*v + c*u - a*w,
          pose[i+2] + z + d*w + a*v - b*u];
}

export function drawFlat(ctx, width, height, state) {
  const { sim, imag, layer, arrow, instant, dir, forceScale, azimuth, elevation } = state;
  const prediction = layer !== 'sim' && imag;
  const both = prediction && layer === 'both';
  const center = prediction || sim;
  const x0 = both ? (sim[0]+imag[0])/2 : center[0];
  const y0 = both ? (sim[1]+imag[1])/2 : center[1];
  const ca = Math.cos(azimuth), sa = Math.sin(azimuth);
  const ce = Math.cos(elevation), se = Math.sin(elevation);
  const dx = center[0]-x0, dy = center[1]-y0;
  const scale = Math.min(width / (1.66 + 2*Math.abs(dy*ca-dx*sa)),
                         height / (2.02 + 2*se*Math.abs(dx*ca+dy*sa)));
  function project([x,y,z]) {
    const near = ca*(x-x0) + sa*(y-y0);
    return [width/2 + scale*(ca*(y-y0) - sa*(x-x0)),
            height*.53 + scale*(se*near - ce*(z-.67)), ce*near + se*z];
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0,0,width,height);
  ctx.clip();
  ctx.clearRect(0,0,width,height);
  ctx.lineWidth = 1;
  const horizon = project([x0,y0,0])[1];
  const grid = ctx.createLinearGradient(0,horizon-scale*.18,0,horizon+scale*.20);
  grid.addColorStop(0,'#b8c0ca00');
  grid.addColorStop(.45,'#b8c0ca26');
  grid.addColorStop(1,'#b8c0ca00');
  ctx.strokeStyle = grid;
  ctx.beginPath();
  const r = Math.max(width/scale,3);
  for (let j = -r; j <= r; j += .25) {
    const x = Math.round((j+x0)*4)/4, y = Math.round((j+y0)*4)/4;
    ctx.moveTo(...project([x,y0-r,0]));
    ctx.lineTo(...project([x,y0+r,0]));
    ctx.moveTo(...project([x0-r,y,0]));
    ctx.lineTo(...project([x0+r,y,0]));
  }
  ctx.stroke();

  function robot(pose, ghost) {
    const at = (...args) => project(point(pose,...args));
    const links = [];
    const link = (a,b,r,s=r,dark=false) => links.push({a,b,r,s,dark,depth:a[2]+b[2]});
    link(at(0),at(0,0,-.095),.046,.068,true);
    link(at(16),at(16,0,.224),.053,.089);
    link(at(16,0,.262),at(18,0,.435),.045,.032,true);
    link(at(18,.012,.455),at(18,.005,.476),.063,.064,true);
    link(at(18,.072,.444),at(18,.073,.491),.009,.008);
    for (const h of [2,8]) {
      link(at(0,0,-.095),at(h+1),.042,.045,true);
      link(at(h+1),at(h+2),.048,.047);
      link(at(h+2),at(h+3),.044,.036);
      link(at(h+3),at(h+4),.037,.022);
      link(at(h+5,-.04,-.01),at(h+5,.122,-.015),.029,.019,true);
    }
    for (const s of [19,27]) {
      link(at(16,0,.234),at(s+1),.063,.04);
      link(at(s+1),at(s+3),.037,.03);
      link(at(s+3),at(s+6),.031,.025);
      link(at(s+6),at(s+7,.098),.026,.03,true);
    }
    const silver = ['#59626e','#f6fbff','#a9b5c2','#677788'];
    const black = ['#0b0c0f','#3a4554','#15181f','#07090d'];
    const cyan = ['#0b6f99','#70efff','#1698bf','#186188'];
    for (const {a,b,r,s,dark} of links.sort((p,q) => p.depth-q.depth)) {
      const len = Math.hypot(b[1]-a[1],b[0]-a[0]);
      const m = Math.max(r,s)*scale;
      ctx.save();
      ctx.translate(a[0],a[1]);
      ctx.rotate(Math.atan2(b[1]-a[1],b[0]-a[0]));
      const shade = ctx.createLinearGradient(0,-m,0,m);
      const palette = ghost ? cyan : dark ? black : silver;
      palette.forEach((color,i) => shade.addColorStop(i/3,color));
      ctx.fillStyle = shade;
      ctx.strokeStyle = ghost ? '#97f5ff' : dark ? '#8893a3' : '#353b45';
      ctx.lineWidth = Math.max(.7,scale*.003);
      ctx.beginPath();
      ctx.arc(0,0,r*scale,Math.PI/2,Math.PI*1.5);
      ctx.arc(len,0,s*scale,-Math.PI/2,Math.PI/2);
      ctx.closePath();
      ctx.globalAlpha = ghost ? both ? .28 : .65 : layer === 'imag' ? .32 : 1;
      ctx.fill();
      ctx.globalAlpha = ghost ? .92 : ctx.globalAlpha;
      ctx.stroke();
      ctx.restore();
    }
  }

  for (const id of [7,13]) {
    const [x,y,z] = point(center,id,.033,-.025);
    ctx.save();
    ctx.translate(...project([x,y,0]));
    ctx.scale(scale,scale*(.14+.2*se));
    const shadow = ctx.createRadialGradient(0,0,0,0,0,.18);
    shadow.addColorStop(0,'#000b');
    shadow.addColorStop(1,'#0000');
    ctx.globalAlpha = Math.max(0,Math.min(1,1-z*5));
    ctx.fillStyle = shadow;
    ctx.fillRect(-.18,-.18,.36,.36);
    ctx.restore();
  }
  if (!prediction || both) robot(sim,false);
  if (prediction) robot(imag,true);
  if (arrow) {
    const body = layer === 'imag' && imag ? imag : sim;
    const origin = instant ? point(body,0) : point(body,16,0,.15);
    const [x,y,depth] = project(origin);
    const [u,v,near] = project(origin.map((n,k) => n+dir[k]));
    const size = Math.max(100,scale);
    ctx.translate(x,y);
    ctx.scale(size,size);
    ctx.fillStyle = ctx.strokeStyle = '#ff602b';
    ctx.lineWidth = .014;
    if (Math.hypot(u-x,v-y) < .25*scale) {
      // End-on vector. A dot points toward the viewer, a cross away.
      ctx.beginPath();
      ctx.arc(0,0,.058,0,2*Math.PI);
      ctx.stroke();
      ctx.beginPath();
      if (near > depth) {
        ctx.arc(0,0,.021,0,2*Math.PI);
        ctx.fill();
      } else {
        ctx.moveTo(-.024,-.024); ctx.lineTo(.024,.024);
        ctx.moveTo(.024,-.024); ctx.lineTo(-.024,.024);
        ctx.stroke();
      }
    } else {
      ctx.rotate(Math.atan2(v-y,u-x));
      ctx.translate(-.08,0);
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.lineTo(-.1,-.05); ctx.lineTo(-.1,.05);
      ctx.fill();
      ctx.fillRect(-.1,-.013,-.28*forceScale,.026);
    }
  }
  ctx.restore();
}
