import { studio, strip } from './studio.js';
import { results } from './results.js';
import { asset } from './asset.js';
import { BalanceGuard, ceiling } from './guard.js';
import { modelFiles } from './model-files.js';

const $=id=>document.getElementById(id);
const one=s=>document.querySelector(s);
const all=s=>Array.from(document.querySelectorAll(s));
const clamp=(n,a,b)=>Math.max(a, Math.min(b,n));
const rad=Math.PI/180;
const reduced=matchMedia('(prefers-reduced-motion:reduce)');
const icon=(id,name)=>$(id).querySelector('use').setAttribute('href','#'+name);

function page(){
  const links=all('nav a');
  function scroll(){
    const active=links.filter(a=>one(a.hash).getBoundingClientRect().top<innerHeight*.4).pop() || links[0];
    links.forEach(a=>a===active?a.setAttribute('aria-current','location'):a.removeAttribute('aria-current'));
  }
  addEventListener('scroll',scroll,{passive:true});scroll();
  const brief=one('dialog');
  for(const b of all('[data-brief]'))b.onclick=()=>{
    brief.showModal();
    brief.scrollTop=b.closest('#results')?brief.querySelector('dl').offsetTop-112:0;
  };
  $('help').onclick=()=>$('guidebook').showModal();
  for(const d of all('dialog')){
    d.querySelector('button').onclick=()=>d.close();
    d.onclick=e=>{if(e.target===d)d.close();};
  }
  for(const b of all('.iconbtn'))b.title=b.getAttribute('aria-label');
  results();
}
function fill(slider){
  slider.style.setProperty('--fill',clamp((slider.value-slider.min)/(slider.max-slider.min)*100,0,100)+'%');
}
const angles=$('angles'),stage=$('stage'), hit=$('hit'), note=one('.notice');
let scene, actor, model, state, mass, image, ready=false, busy=false;
let paused=reduced.matches, inView=true, visible=true, crashed=false;
let imagined=true, horizon=32, held=false, aiming=false, dragging=null, proposed=false;
let power=2.4, yaw=-40, pitch=0, lastPower=[power,300], clickTimer, appliedUntil=0;
let dirty=true, changed=true, superseded=false, previousTime=0, displayed=null;
let revision=0, request=0, key='', refreshAfter=0, stripPending=false;
const controls=one('fieldset'), desc=one('#instructions span');
let impact=null;
const peak=()=>Math.floor(ceiling(held,Math.sin(pitch*rad))*100+.000001)/100;
function limit(strength){
  return clamp(Number.isFinite(strength)?strength:0,0,peak());
}
function previewLoad(){
  const {snapshot,credit}=state;
  const {impulse,force,limited}=new BalanceGuard(mass,credit).step(
    snapshot.qpos,snapshot.qvel,held?null:direction(),held?direction():null);
  return {amount:Math.hypot(...(force||impulse||[0,0,0])),limited};
}
function fail(error){
  console.error(error);
  crashed=true;actor?.terminate();model?.terminate();
  controls.disabled=true;
  $('apply').disabled=true;
  $('health').textContent='Simulation unavailable';
  note.hidden=false;
  note.textContent='Could not start. Use a recent browser with WebAssembly SIMD.';
}
function clock(extra={}){
  if(!ready)return;
  const needed=visible||extra.impulse||extra.force||(comparison&&!comparison.complete);
  const run=!!needed&&!paused&&!aiming&&!document.hidden&&!one('dialog[open]');
  actor.postMessage({...extra,run});
  const label=paused?'Resume simulation':'Pause simulation';
  icon('start',paused?'play':'pause');
  $('start').setAttribute('aria-label',label);
  $('start').title=label;
  $('overview').classList.toggle('paused',paused||aiming);
  $('health').textContent=aiming?'Previewing force':paused?'Simulation paused':'Live simulation';
  dirty=true;
}
function change(){
  revision++;
  dirty=true;
  forecast();
}
function direction(strength=power){
  return [Math.cos(yaw*rad)*Math.cos(pitch*rad),Math.sin(yaw*rad)*Math.cos(pitch*rad),Math.sin(pitch*rad)].map(x=>x*strength);
}
// Retain only the most recent intervention. The simulator and the learned
// branch both start at this exact state. Nothing is read from a replay.
let comparison, pending, actual=false, studyVisible=false;
const tabs=all('#view button');
function displayStudy(){
  const c=comparison;
  const done=c?.complete && c?.prediction;
  tabs[0].setAttribute('aria-pressed',!actual);
  tabs[1].setAttribute('aria-pressed',actual);
  tabs[1].disabled=!done;
  $('study').classList.toggle('actual', actual);
  $('source').textContent=c ? c.name : 'Live forecast';
  one('.times span').textContent=c?'At impact':'Now';
  const caption=one('#study figcaption');
  if(!c)caption.textContent='Apply a push to compare the prediction at impact with the simulated response.';
  else if(!done)caption.textContent='Collecting the next 0.64 seconds. Resume the simulation if paused.';
  else caption.textContent=(c.hold?'The model assumes you keep pulling in the initial direction. Both sequences use the balance limit. ':'Both sequences start at the same moment. ')+'Each pose is centered to show the change in posture.';
  const path=actual?c?.seen:c?.prediction||(!c&&image?.path);
  if(studyVisible){
    if(path)strip(path,actual);
    else $('sequence').width=$('sequence').width;
  }
}
function remember(onset){
  const {snapshot,force,impulse,remaining}=onset;
  if(impulse)impact={amount:Math.hypot(...impulse),limited:onset.limited};
  const seen=new Float32Array(33*36);
  seen.set(snapshot.qpos);
  const name=impulse?Math.hypot(...impulse).toFixed(2)+' m/s impulse':
    Math.hypot(...force).toFixed(1)+' N '+(remaining?'for 0.20 s':'at contact');
  actual=false;
  comparison={name,seen,hold:!!force&&!remaining,start:snapshot.phase,epoch:onset.epoch};
  pending=onset;
  displayStudy();
  forecast();
}
function observe(data){
  const c=comparison;
  if(!c||c.complete||data.epoch!==c.epoch)return;
  const offset=data.frame-c.start;
  if(offset>0&&offset<=32&&offset%8===0)c.seen.set(data.snapshot.qpos,offset*36);
  if(offset===32){c.complete=true;displayStudy();if(!visible)clock();}
}
function compare(){
  const {snapshot,impulse,requested:force,remaining,epoch,credit}=pending;
  const pulses=new Float32Array(32*6);
  if(impulse)pulses.set(impulse);
  if(force){
    const delta=force.map(v=>v*.02/mass);
    for(let i=0;i<(remaining||32);i++)pulses.set(delta,6*i+3);
  }
  comparison.sequence=++request;
  model.postMessage({snapshot,pulses,epoch,sequence:request,revision:-1,steps:32,mass,credit});
  busy=true;
  pending=null;
}
function forecast(){
  if(!ready||busy||!state||crashed||document.hidden)return;
  if(pending)return compare();
  if(!visible||!imagined)return;
  const id=[state.epoch,state.frame,revision].join('.');
  if(key===id)return;
  if(!aiming && performance.now()<refreshAfter && state.running)return;
  key=id;
  const {epoch,snapshot,credit}=state;
  const pulses=new Float32Array(32*6);
  const preview=aiming||proposed;
  if(preview&&!held)pulses.set(direction());
  const applied=preview ? (held ? direction() : null) : state.requested;
  if(applied){
    const steps=preview&&held?10:state.remaining||32;
    const delta=applied.map(v=>v*.02/mass);
    for(let i=0;i<steps;i++)pulses.set(delta,6*i+3);
  }
  model.postMessage({snapshot,pulses,epoch,sequence:++request,revision,steps:32,mass,credit});
  busy=true;
  refreshAfter=performance.now()+65;
}
function receive({data}){
  if(crashed)return;
  if(data.type==='error')return fail(data.reason);
  if(data.type==='ready'){
    ready=true;
    $('apply').disabled=controls.disabled=false;
    clock();forecast();
    return;
  }
  busy=false;
  if(data.revision===-1){
    if(data.sequence===comparison?.sequence && data.path.every(Number.isFinite)){
      comparison.prediction=data.path;
      displayStudy();
    }
    forecast();
    return;
  }
  if(imagined && data.epoch===state.epoch && data.path.every(Number.isFinite)){
    // Keep one prediction in flight, even when pointer events arrive faster
    // than the world model runs. The next branch always uses the latest input.
    image=data;
    dirty=stripPending=true;
    if(!state.running||aiming)displayed=null;
  }
  forecast();
}
function render(now){
  if(crashed)return;
  requestAnimationFrame(render);
  if(!state||!scene||!inView)return;
  forecast();
  const elapsed=now-previousTime;
  if(!dirty&&!scene.dirty&&!superseded&&!(appliedUntil>0 && now>=appliedUntil))return;
  previousTime=now;dirty=false;superseded=false;
  if(appliedUntil&&now>=appliedUntil)appliedUntil=0;
  const {snapshot,fallen,force}=state;
  const preview=proposed||aiming;
  const pressing=!!state.requested||appliedUntil>0||preview||dragging?.moved;
  const reading=preview ? previewLoad() : held ? {
    amount:Math.hypot(...(force||[0,0,0])), limited:state.delivered?.limited
  } : impact;
  const amount=reading?.amount??power;
  const ptr=dragging?.moved ? dragging.pt : null;
  const arrow=pressing&&amount>0?direction(.18+.57*amount/peak()):null;
  let message=preview?'Preview':held?'Pushing':'Impulse';
  if(pressing){
    if(reading?.limited)message=amount>.001?'Balance limit':'Recovering';
    else if(power>=peak())message='Max for angle';
    message+=' · '+amount.toFixed(held?1:2)+' '+(held?'N':'m/s')+' · '+Math.round(yaw)+'° / '+Math.round(pitch)+'°';
  }
  if(fallen)message='Lost balance · '+(paused?'Paused':'Resetting');
  note.hidden=!(pressing||fallen);
  if(!note.hidden&&note.textContent!==message)note.textContent=message;
  const show=imagined&&image&&!fallen;
  if(show){
    if(!displayed||changed)displayed=image.path.slice();
    else{
      // Ease between consecutive estimates only while time is advancing.
      // A stopped clock shows the exact forecast, including the launch pose.
      const a=state.running&&!aiming?Math.min(1,elapsed/52):1;
      for(let i=0;i<displayed.length;i++){
        const d=image.path[i]-displayed[i];
        if(Math.abs(d)>.003&&a<1)superseded=true;
        displayed[i]+=d*a;
      }
    }
  }
  // During steady walking, render the launch pose of the visible prediction.
  // A push or pause always takes priority over the asynchronous preview.
  const aligned=show && !pressing && !paused && state.frame-image.frame<10;
  scene.draw({q:aligned?displayed:snapshot.qpos,path:show?displayed:null,n:horizon,arrow,pointer:ptr,
    hideHint:dragging||pressing||fallen,switched:changed});
  $('future').hidden=!show;
  changed=false;
}
const adjust=(v)=>Number(v.toFixed(1));
function setVector(){
  const unit=held?'N':'m/s';
  const label=held?'Apply push':'Apply impulse';
  $('apply').querySelector('span').textContent=label;
  $('fire').firstChild.textContent=label+' ';
  desc.textContent=held?'Drag and hold to push. Release to stop.':'Drag the robot to aim. Release to apply an impulse.';
  icon('apply',held?'hold':'waves');
  $('unit').textContent=unit;
  power=limit(power);
  $('power').max=$('exact').max=peak();
  $('power').title=$('exact').title='Maximum at this angle · '+peak()+' '+unit;
  $('exact').value=Number(power.toFixed(held?2:3));
  $('power').value=power;
  $('power').setAttribute('aria-valuetext',power.toFixed(held?1:2)+' '+unit);
  $('pitch').value=pitch;$('yaw').value=yaw;
  $('needle').style.transform='rotate('+(-yaw)+'deg)';
  $('angle').textContent=adjust(yaw)+'° · '+adjust(pitch)+'°';
  $('bearing').textContent=adjust(yaw)+'°';
  $('tilt').textContent=adjust(pitch)+'°';
  for(const id of ['power','yaw','pitch','horizon'])fill($(id));
  dirty=true;
}
function toggleAngles(open){
  angles.hidden=!open;
  $('aim').setAttribute('aria-expanded',open);
  proposed=open;
  change();
}
function cancel(){
  clearTimeout(clickTimer);
  const end=held&&dragging;
  if(dragging&&hit.hasPointerCapture(dragging.id))hit.releasePointerCapture(dragging.id);
  aiming=proposed=false; dragging=null; appliedUntil=0;impact=null;
  clock(end?{force:null}:{});
  change();
}
function apply(){
  if(!ready||dragging)return;
  toggleAngles(false);
  clearTimeout(clickTimer);
  aiming=true;
  clock({force:null});
  change();
  // Briefly hold the state to show a counterfactual before delivering it.
  clickTimer=setTimeout(()=>{
    aiming=paused=false;
    impact=previewLoad();
    appliedUntil=held?0:performance.now()+370;
    clock(held?{force:direction(),duration:10}:{impulse:direction()});
    change();
  },620);
}
function reset(){
  comparison=pending=null;actual=false;
  displayStudy();
  cancel();toggleAngles(false);
  scene.home();
  clock({reset:true});
}
function expand(on){
  document.body.classList.toggle('wide',on);
  $('wide').setAttribute('aria-pressed',on);
  const label=on?'Exit expanded view':'Expand simulation';
  $('wide').setAttribute('aria-label',label);
  $('wide').title=label;
  icon('wide',on?'contract':'expand');
  dirty=true;
}
function drag(e){
  const d=dragging;
  if(!d||d.id!==e.pointerId)return;
  const dx=e.clientX-d.x,dy=e.clientY-d.y;
  const len=Math.hypot(dx,dy);
  d.moved=len>4;
  if(!d.moved){
    if(held){actor.postMessage({force:null});power=0;setVector();}
    else {power=0;setVector();change();}
    return;
  }
  // A screen drag spans the entire azimuth. Elevation independently
  // rotates that ground vector into the vertical dimension.
  yaw=((scene.azimuth/rad+Math.atan2(dx,dy)/rad+540)%360)-180;
  const extent=Math.min(205,stage.clientWidth*.43);
  power=peak()*Math.min(1,len/extent);
  const r=stage.getBoundingClientRect();
  const scale=Math.min(1,extent/len);
  d.pt=[d.x-r.x,d.y-r.y,d.x+scale*dx-r.x,d.y+scale*dy-r.y];
  setVector();
  if(held){paused=false;clock({force:direction()});}
  change();
}
function bind(){
  setVector();
  const buttons=all('#mode button');
  buttons.forEach((b,i)=>b.onclick=()=>{
    if(held===!!i)return;
    cancel();
    lastPower[Number(held)]=power;
    held=!!i;
    power=lastPower[i];
    buttons.forEach(k=>k.setAttribute('aria-pressed',k===b));
    setVector();toggleAngles(false);
  });
  $('start').onclick=()=>{cancel();paused=!paused;clock();};
  $('restart').onclick=reset;
  $('wide').onclick=()=>expand(!document.body.classList.contains('wide'));
  $('imagine').onclick=()=>{
    imagined=!imagined;
    $('imagine').setAttribute('aria-checked',imagined);
    $('horizon').disabled=!imagined;
    if(!imagined)displayed=null;
    change();
  };
  $('horizon').oninput=e=>{
    horizon=+e.target.value;
    const seconds=(horizon*.02).toFixed(2);
    one('#future b').textContent='+'+seconds+' s';
    e.target.setAttribute('aria-valuetext',seconds+' seconds');
    fill(e.target);dirty=true;
  };
  $('apply').onclick=$('fire').onclick=apply;
  $('aim').onclick=()=>toggleAngles(angles.hidden);
  $('shut').onclick=()=>toggleAngles(false);
  document.addEventListener('pointerdown',e=>{
    if(!angles.hidden&&!e.target.closest('.direction'))toggleAngles(false);
  });
  for(const id of ['power','yaw','pitch','exact']){
    const input=$(id);
    const edit=()=>{
      if(aiming&&!dragging)cancel();
      if(id==='yaw')yaw=+input.value;
      else if(id==='pitch')pitch=+input.value;
      else power=limit(+input.value);
      setVector();proposed=true;change();
    };
    if(id==='exact'){
      input.onfocus=()=>input.select();
      input.oninput=()=>{if(+input.value>peak()||+input.value<0)input.value=limit(+input.value);};
      input.onchange=edit;
      input.onkeydown=e=>{if(e.key==='Enter')input.blur();};
    }else input.oninput=edit;
    if(id==='power'||id==='exact'){
      input.onchange=()=>{edit();proposed=false;change();};
    }
  }
  hit.onpointerdown=e=>{
    if(!ready||dragging||e.button!==0)return;
    e.preventDefault(); e.stopPropagation();
    cancel();toggleAngles(false);
    dragging={x:e.clientX,y:e.clientY,id:e.pointerId,moved:false,power,yaw};
    hit.setPointerCapture(e.pointerId);
    if(!held){aiming=true;power=0;clock({force:null});change();}
  };
  hit.onpointermove=drag;
  // Change the out-of-plane angle without interrupting a drag.
  hit.addEventListener('wheel',e=>{
    if(!dragging)return;
    e.preventDefault();
    pitch=clamp(pitch-e.deltaY*.09,-90,90);
    setVector();
    if(held&&dragging.moved)clock({force:direction()});
    change();
  },{passive:false});
  hit.onpointerup=e=>{
    if(e.pointerId!==dragging?.id)return;
    drag(e);
    const {moved,power:old,yaw:oldYaw}=dragging;
    dragging=null;aiming=false;
    hit.releasePointerCapture(e.pointerId);
    if(!moved){power=old;yaw=oldYaw;setVector();}
    else paused=false;
    if(!held&&moved){impact=previewLoad();appliedUntil=performance.now()+390;}
    clock(held?{force:null}:moved?{impulse:direction()}:{});
    change();
  };
  hit.onlostpointercapture=hit.onpointercancel=()=>{if(dragging)cancel();};
  document.addEventListener('keydown',e=>{
    if(!ready||one('dialog[open]'))return;
    if(e.key==='Escape'){
      if(aiming||dragging)cancel();
      else if(!angles.hidden)toggleAngles(false);
      else expand(false);
      return;
    }
    if(e.target.closest('input,button,a,summary')||e.ctrlKey||e.metaKey||e.altKey||!inView)return;
    if(e.code==='Space'){e.preventDefault();$('start').click();}
    if(e.code==='KeyR')reset();
  });
  const sync=()=>{if(dragging||aiming)cancel();clock();};
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('blur',()=>{if(dragging||aiming)cancel();});
  for(const d of all('dialog'))new MutationObserver(sync).observe(d,{attributes:true,attributeFilter:['open']});
  new IntersectionObserver(([e])=>{
    inView=e.isIntersecting;
    if(inView){dirty=true;visible=true;clock();}
    else{
      visible=false;clock();
      displayStudy();
    }
  }).observe($('overview'));
  const study=$('study');
  tabs.forEach((b,i)=>b.onclick=()=>{actual=i===1;displayStudy();});
  new IntersectionObserver(([e])=>{
    studyVisible=e.isIntersecting;
    if(studyVisible)displayStudy();
  }).observe(study);
  new ResizeObserver(()=>{if(studyVisible)displayStudy();}).observe(study);
  setInterval(()=>{
    if(!comparison&&image&&stripPending&&studyVisible){displayStudy();stripPending=false;}
  },250);
}
async function launch(){
  page();
  bind();
  requestAnimationFrame(render);
  const setup=studio();
  const [manifest,weights,encoder]=await modelFiles(setup);
  actor=new Worker(asset('actor.js'),{type:'module',name:'MuJoCo and policy'});
  model=new Worker(asset('forecast.js'),{type:'module',name:'Imagination'});
  actor.onerror=model.onerror=fail;
  model.onmessage=receive;
  actor.onmessage=({data})=>{
    if(data.type==='error')return fail(data.reason);
    if(data.type==='ready'){
      mass=data.mass;
      model.postMessage({type:'load',weights,manifest,reference:data.reference},[weights]);
      return;
    }
    if(data.type==='onset')return remember(data);
    if(data.epoch!==state?.epoch){
      if(comparison&&!comparison.complete) { comparison=pending=null;actual=false;displayStudy(); }
      image=displayed=null;
      changed=true;
      if(state&&dragging)cancel();
    }
    state=data;
    observe(data);
    dirty=true;
    forecast();
  };
  const decoder=weights.slice(0,2*manifest.wm[0].offset);
  actor.postMessage({type:'load',manifest,encoder,weights:decoder},[decoder,encoder]);
  scene=await setup;
}
launch().catch(fail);
