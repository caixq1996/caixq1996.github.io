import { loadTrials, onset, frames, horizon, fps, starts, durations } from './trials.js';

const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v));
const seconds = steps => (steps / fps).toFixed(2) + ' s';
const time = n => (n > onset ? '+' : '') + seconds(n-onset).replace('-', '−');

function group(id,select) {
  const buttons = all('#'+id+' button');
  buttons.forEach((button,i) => button.onclick = () => select(i));
  return index => buttons.forEach((button,i) => button.setAttribute('aria-pressed',i===index));
}
function label(button,title,icon) {
  button.title = title;
  button.setAttribute('aria-label',title);
  button.querySelector('use').setAttribute('href','#'+icon);
}

function chart(el,arm,cfg) {
  const start = starts[cfg.branch];
  const point = (i,z) => i+','+(36-34*z).toFixed(2);
  const path = (fn,i,count) => 'M'+Array.from({length:count},(_,j) => point(i+j,fn(i+j))).join(' L');
  const sim = path(arm.height,0,frames);
  const prediction = arm.valid && cfg.layer!=='sim' ? path(arm.imaginedHeight,start,horizon+1) : '';
  el.hidden = false;
  el.innerHTML = 'Hip height &nbsp;<b></b><svg viewBox="-2 0 114 39" aria-hidden="true">' +
    (cfg.layer==='imag' ? '' : '<path opacity=".42" d="'+sim+'"/><circle r="2.4" fill="currentColor"/>') +
    (prediction ? '<path class="forecast" d="'+prediction+'"/><circle class="forecast" r="2.4" fill="currentColor"/>' : '') + '</svg>';
  const dots = el.querySelectorAll('circle');
  return n => {
    const z = arm.height(n), predicted = arm.imaginedHeight(n);
    const value = cfg.layer==='imag' ? predicted : z;
    el.querySelector('b').textContent = value==null ? '—' : value.toFixed(2)+' m';
    dots.forEach(dot => {
      const v = dot.classList.contains('forecast') ? predicted : z;
      dot.style.display = v==null ? 'none' : '';
      if (v!=null) dot.setAttribute('transform','translate('+point(n,v)+')');
    });
  };
}

export function replay() {
  const player = $('#player'), stage = $('#stage'), start = $('#start');
  const scrub = $('#scrub'), speed = $('#speed'), expand = $('#fullscreen');
  const cue = $('#cue'), track = $('.scrubber');
  const cfg = {paper:false, layer:'both', direction:0, strength:3, duration:2, branch:0};
  let savedLayer='both', hold=2, frame=onset+9, rate=.5, ready, data, scene, arms, charts;
  let raf, last, position, playing=false, request=0, previousFocus;
  const chooseSource = group('source',i => {
    if (!!i===cfg.paper) return;
    if (!cfg.paper) savedLayer=cfg.layer;
    cfg.paper=!!i;
    cfg.layer=cfg.paper ? 'sim' : savedLayer;
    update(cfg.paper ? onset+5 : starts[cfg.branch]+9);
  });
  const chooseLayer = group('layer',i => {
    cfg.layer=['sim','both','imag'][i];
    const t=starts[cfg.branch];
    update(i===0 || (frame>=t && frame<=t+horizon) ? frame : t+12);
  });
  const chooseCamera = group('mode',i => { chooseCamera(i); scene?.view(i); });
  const chooseType = group('type',i => { cfg.duration=i ? hold : 0; preview(); });
  const chooseStrength = group('strength',i => { cfg.strength=i+1; preview(); });
  const chooseDuration = group('hold',i => { hold=cfg.duration=i+1; preview(); });
  const chooseDirection = group('direction',i => { cfg.direction=i; preview(); });
  const chooseBranch = group('branch',i => {
    cfg.branch=i;
    if (cfg.layer==='sim') cfg.layer='both';
    update(starts[i]+11);
  });

  function preview() {
    const steps=durations[cfg.duration];
    const eventFrame=onset+(steps ? Math.min(steps-1,8) : 0);
    const branch=starts[cfg.branch];
    update(cfg.layer==='sim' || !cfg.branch ? eventFrame : Math.max(branch+6,eventFrame));
  }

  function refreshControls() {
    const {paper,duration,strength,direction,layer,branch}=cfg;
    const instant = duration===0;
    const steps=paper ? 10 : durations[duration], begin=starts[branch];
    chooseSource(+paper);
    chooseLayer(['sim','both','imag'].indexOf(layer));
    chooseType(+!instant);
    chooseDuration(hold-1);
    chooseStrength(strength-1);
    chooseDirection(direction);
    chooseBranch(branch);
    player.classList.toggle('paper',paper);
    $('#original-label').hidden=!paper;
    $('#hold').hidden=instant;
    $('#jump').hidden=!instant;
    $('#apply span').textContent=instant ? 'Apply impulse' : 'Apply push';
    const name=['Forward','Right','Backward','Left'][direction];
    $('#direction-name').textContent=name;
    const force=instant ? 'Instant impulse · Δv '+strength+' m/s' :
      seconds(steps)+' torso push · '+Math.round(data.kg*strength*fps/steps)+' N · '+strength+' m/s equivalent impulse';
    $('#force-readout').textContent=paper ? '0.20 s rear push · 3 m/s equivalent impulse' : name+' · '+force;
    $('#source-note').textContent=paper ? 'Recorded validation trial / LAFAN1 · walk3_subject1 · Seed 6' :
      'Precomputed MuJoCo + world model / Unitree G1 · 50 Hz';
    const remaining = steps - (begin-onset);
    const info = !branch && instant ? 'FAI receives the velocity jump.' :
      remaining>0 ? 'FAI models '+seconds(remaining)+' of force.' : 'The push has ended.';
    $('#branch-caption').textContent=layer==='sim' ? 'Select a start to show the predicted motion.' :
      arms.every(arm => !arm.valid) ? 'Both robots fell before this start. Choose an earlier time.' :
      info+' Prediction ends at '+time(begin+horizon)+'.';
    scrub.min=layer==='imag' ? begin : 0;
    scrub.max=layer==='imag' ? begin+horizon : frames-1;
    const pct = n => 100*clamp((n-Number(scrub.min))/(scrub.max-scrub.min),0,1);
    track.style.setProperty('--from',pct(onset)+'%');
    track.style.setProperty('--span',pct(onset+steps)-pct(onset)+'%');
    track.style.setProperty('--start',pct(begin)+'%');
    track.style.setProperty('--window',pct(begin+horizon)-pct(begin)+'%');
    $('.track b').hidden = Number(scrub.min)>onset && remaining<=0;
    $('.track em').hidden = layer==='sim';
    cue.hidden=false;
    cue.textContent = paper ? 'Drag to rotate' : 'Drag a robot to push · Drag the floor to rotate';
  }
  function update(n,initial=false) {
    if (!initial) stop();
    if (!scene) { frame=n; load(); return; }
    arms = [0,1].map(side => data.trial(cfg,side));
    refreshControls();
    charts = all('#stage .height').map((el,side) => chart(el,arms[side],cfg));
    draw(clamp(n,+scrub.min,+scrub.max));
  }
  const labels=[$('#dr-status'),$('#fai-status')];
  function draw(n) {
    frame = n;
    scrub.value = n;
    $('#time').value = time(n);
    scrub.setAttribute('aria-valuetext',time(n));
    track.style.setProperty('--progress',(n-scrub.min)/(scrub.max-scrub.min)*100+'%');
    const layer=cfg.layer;
    const steps = cfg.paper ? 10 : durations[cfg.duration];
    const active=n>=onset && n<onset+Math.max(1,steps);
    const instant=steps===0;
    const strength=cfg.paper ? 3 : cfg.strength;
    const forceScale = instant ? .6+.21*strength : .58+.72*Math.sqrt(strength*5/steps);
    const states=arms.map((arm,i) => {
      charts[i](n);
      const sim=arm.pose(n);
      const imag=layer==='sim' ? null : arm.prediction(n);
      const failed=arm.fall>=0 && n>=arm.fall;
      const recovered=arm.recovery>=0 && n>=arm.recovery;
      let status=n<onset ? 'Approach' : active ? instant ? 'Impulse' : 'Push active' : 'After push';
      if (failed) status='Fell';
      else if (recovered) status='Recovered';
      if (layer==='both' && !arm.valid && n>=starts[cfg.branch]) status='Fell before start';
      if (layer==='imag') status=!arm.valid ? 'Fell before start' : i===0 ? 'No force input' :
        active ? instant ? 'Impulse input' : 'Force input' : 'Predicted motion';
      labels[i].textContent=status;
      labels[i].classList.toggle('prediction',layer==='imag' && !!imag);
      // Ease back to the simulator's camera after the final prediction.
      const end=starts[cfg.branch]+horizon;
      const follow=layer==='both' && arm.valid && n>end && n<end+12 ?
        arm.endGap.map(d => d*(1-(n-end)/12)**2) : null;
      return {sim,imag,layer,dir:arm.dir,instant,forceScale,follow,
        arrow:active && !failed && (layer!=='imag' || (i===1 && !!imag))};
    });
    scene.draw(states);
  }

  function stop() {
    request++;
    playing=false;
    cancelAnimationFrame(raf);
    label(start,'Play replay','play');
  }
  function load() {
    if (ready) return ready;
    cue.textContent='Loading robot trajectories…';
    ready=Promise.all([loadTrials(),import('./scene.js?v=2')])
      .then(async ([trials,{buildScene}]) => {
        data=trials;
        scene=await buildScene(stage,() => { chooseCamera(-1); cue.hidden=true; });
        $('.posters').hidden=true;
        update(frame,true);
        return true;
      }).catch(err => {
        cue.textContent='Could not load trajectories. Press play to retry.';
        console.warn(err);
        ready=null;
        return false;
      });
    return ready;
  }

  function tick(now) {
    if (!playing) return;
    const previous = position;
    position+=Math.min(now-(last||now),250)*rate*fps/1000;
    last=now;
    // Hold the one-frame velocity jump briefly so the direction is readable.
    const freeze = !cfg.paper && cfg.duration===0 && +scrub.min<=onset ? .16*fps : 0;
    if (previous<onset && position>=onset) position=onset;
    const n=Math.min(+scrub.max,Math.floor(position<onset ? position : Math.max(onset,position-freeze)));
    if (n!==frame) draw(n);
    if (n>=+scrub.max) stop();
    else raf=requestAnimationFrame(tick);
  }
  async function play(reset=false) {
    const pending=++request;
    if (!await load() || pending!==request) return;
    cancelAnimationFrame(raf);
    if (reset || frame===+scrub.max) draw(+scrub.min);
    cue.hidden=true;
    playing=true;
    position=frame;
    if (!cfg.paper && cfg.duration===0 && +scrub.min<=onset && frame>onset) position+=.16*fps;
    last=0;
    label(start,'Pause replay','pause');
    raf=requestAnimationFrame(tick);
  }
  $('#launch').onclick=async e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (cfg.paper) $('#source button').click();
    stop();
    const token=request;
    if (location.hash!=='#replay') history.pushState(null,'','#replay');
    player.scrollIntoView({block:'center'});
    if (!await load()) return;
    const deadline=performance.now()+3000;
    function whenVisible() {
      if (request!==token || document.hidden) return;
      const box=player.getBoundingClientRect(), center=box.top+box.height/2;
      if (center>=innerHeight*.35 && center<=innerHeight*.65) play(true);
      else if (performance.now()<deadline) requestAnimationFrame(whenVisible);
    }
    whenVisible();
  };
  start.onclick=() => playing ? stop() : play();
  $('#restart').onclick=$('#apply').onclick=() => play(true);
  scrub.oninput=() => {
    stop();
    if (scene) draw(+scrub.value);
    else frame=+scrub.value;
  };
  speed.onclick=() => {
    rate=rate===.5 ? 1 : rate===1 ? .25 : .5;
    speed.textContent=rate+'×';
    speed.setAttribute('aria-label','Playback speed, '+rate+' times');
  };

  // Map a drag into the camera's horizontal plane. Use only measured presets.
  for (const target of all('.push-target')) {
    let origin;
    target.onpointerdown=e => {
      if (!scene || !e.isPrimary || e.button!==0) return;
      target.setPointerCapture(e.pointerId);
      stop();
      origin={x:e.clientX,y:e.clientY,direction:cfg.direction,strength:cfg.strength};
    };
    target.onpointermove=e => {
      if (!origin || !target.hasPointerCapture(e.pointerId)) return;
      const x=e.clientX-origin.x, y=e.clientY-origin.y, d=Math.hypot(x,y);
      if (d<8) return;
      const a=scene.azimuth();
      const scores=data.directions.map(([dx,dy]) =>
        x*(dy*Math.cos(a)-dx*Math.sin(a))+y*(dx*Math.cos(a)+dy*Math.sin(a)));
      const direction=scores.indexOf(Math.max(...scores));
      const strength=clamp(Math.ceil(d/Math.min(38,stage.clientWidth*.06)),1,4);
      if (origin.preview && direction===cfg.direction && strength===cfg.strength) return;
      cfg.direction=direction;
      cfg.strength=strength;
      origin.preview=true;
      preview();
      cue.hidden=false;
      cue.textContent=$('#direction-name').textContent+' · '+cfg.strength+' m/s · Release to apply';
    };
    target.onpointerup=e => {
      if (!origin) return;
      origin=null;
      target.releasePointerCapture(e.pointerId);
      cue.hidden=true;
      play(true);
    };
    target.onlostpointercapture=() => {
      if (!origin) return;
      cfg.direction=origin.direction;
      cfg.strength=origin.strength;
      origin=null;
      preview();
    };
    target.onclick=e => { if (e.detail===0) play(true); };
  }

  function fullscreen(on) {
    player.classList.toggle('expanded',on);
    label(expand,on?'Close expanded view':'Expand view',on?'close':'expand');
    for (const child of all('header,footer,main>section:not(#replay),#replay>:not(#player),.skip')) child.inert=on;
    if (on) { previousFocus=document.activeElement; expand.focus(); }
    else previousFocus?.focus({preventScroll:true});
  }
  expand.onclick=() => fullscreen(!player.classList.contains('expanded'));
  document.addEventListener('keydown',e => {
    if (e.key==='Escape' && player.classList.contains('expanded')) fullscreen(false);
  });
  player.addEventListener('keydown',e => {
    if (e.target.tagName==='CANVAS' && e.code==='Space') {
      e.preventDefault();
      start.click();
    }
  });
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
  new IntersectionObserver(([entry],observer) => {
    if (entry.isIntersecting) { observer.disconnect(); load(); }
  },{rootMargin:'240px'}).observe(player);
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && playing) stop();
  }).observe(player);
}
