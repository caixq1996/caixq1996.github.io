const $ = selector => document.querySelector(selector);


export function replay() {
  const player = $('#player'), stage = $('#stage'), start = $('#start');
  const scrub = $('#scrub'), speed = $('#speed'), expand = $('#fullscreen');
  const cameras = [...document.querySelectorAll('#mode button')];
  const stills = [10,20,25,30,50,80];
  const poster = [...document.querySelectorAll('.posters img')];
  const fps = 50;
  let frame = 25, rate = .5, scene, ready, fallback = false;
  let playing = false, raf, last, position, request = 0, previousFocus;

  function setCamera(index) {
    cameras.forEach((button,i) => button.setAttribute('aria-pressed',i===index));
    if (scene) scene.view(index);
  }
  cameras.forEach((button,i) => button.onclick = () => setCamera(i));
  function label(button, title, icon) {
    button.title = title;
    button.setAttribute('aria-label',title);
    button.querySelector('use').setAttribute('href','#'+icon);
  }
  function draw(n) {
    frame = n;
    if (fallback) {
      const key = stills.findLastIndex(v => v <= n);
      frame = stills[Math.max(0,key)];
      ['dr','fai'].forEach((name,i) => {
        const src = 'replay/' + name + Math.max(0,key) + '.webp';
        if (poster[i].getAttribute('src') !== src) poster[i].src = src;
      });
    }
    const min = Number(scrub.min), span = Number(scrub.max) - min;
    const stamp = ((frame-20)/fps).toFixed(2).replace('-', '−');
    $('#time').value = (frame > 20 ? '+' : '') + stamp + ' s';
    scrub.value = fallback ? stills.indexOf(frame) : frame;
    scrub.setAttribute('aria-valuetext',$('#time').value);
    $('.scrubber').style.setProperty('--progress',(Number(scrub.value)-min)/span*100+'%');
    const state = frame < 20 ? 'Approach' : frame < 30 ? 'Push active' : 'After push';
    $('#dr-status').textContent = frame >= 39 ? 'Fell' : state;
    $('#fai-status').textContent = frame >= 62 ? 'Recovered' : state;
    scene?.draw(frame);
  }
  function stop() {
    request++;
    playing = false;
    cancelAnimationFrame(raf);
    label(start,'Play replay','play');
  }
  function toStills() {
    if (playing) stop();
    stage.querySelectorAll(".height").forEach(el => el.hidden = true);
    stage.classList.remove("stack");
    fallback = true;
    scene = null;
    stage.querySelector('canvas')?.remove();
    $('#mode').hidden = true;
    $('.posters').hidden = false;
    $('#format').textContent = 'Keyframes';
    $('#cue').textContent = 'Six recorded keyframes';
    $('#cue').hidden = false;
    $('#launch').lastChild.textContent = 'Watch replay';
    scrub.max = 5;
    $('.scrubber').style.setProperty('--from','20%');
    $('.scrubber').style.setProperty('--span','40%');
    for (const arm of ['dr','fai']) {
      for (let i=0;i<6;i++) new Image().src = 'replay/'+arm+i+'.webp';
    }
    draw(frame);
  }
  function load() {
    if (ready) return ready;
    ready = (async () => {
      try {
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('webgl2',{antialias:true,alpha:true});
        if (!context) { toStills(); return; }
        $('#cue').textContent = 'Loading 3D replay…';
        const { buildScene } = await import('./scene.js');
        scene = await buildScene(canvas,context,stage, () => {
          cameras.forEach(button => button.setAttribute('aria-pressed','false'));
          $('#cue').hidden = true;
        });
        stage.prepend(canvas);
        canvas.addEventListener('webglcontextlost',toStills,{once:true});
        $('#mode').hidden = false;
        $('#format').textContent = '50 Hz';
        $('#cue').textContent = 'Drag to rotate';
        $('.posters').hidden = true;
        draw(frame);
      } catch (error) {
        console.warn('Using recorded frames.',error);
        toStills();
      }
    })();
    return ready;
  }
  function tick(now) {
    if (!playing) return;
    const dt = Math.min(now - (last || now), 250);
    last = now;
    position += dt / 1000 * rate * (fallback ? 2.8 : fps);
    const current = Math.min(Number(scrub.max),Math.floor(position));
    if (current !== Number(scrub.value)) draw(fallback ? stills[current] : current);
    if (current >= Number(scrub.max)) stop();
    else raf = requestAnimationFrame(tick);
  }
  async function play(reset = false) {
    const pending = ++request;
    await load();
    if (request !== pending) return;
    cancelAnimationFrame(raf);
    if (reset || scrub.value === scrub.max) draw(fallback ? stills[0] : 0);
    playing = true;
    last = 0;
    position = Number(scrub.value);
    label(start,'Pause replay','pause');
    raf = requestAnimationFrame(tick);
  }
  $('#launch').onclick = async e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    stop();
    const token = request;
    if (location.hash !== '#replay') history.pushState(null,'','#replay');
    player.scrollIntoView({block:'center'});
    await load();
    // Smooth scrolling and WebGL compilation can finish in either order.
    // Wait until the player is in view so the first impact is visible.
    const deadline = performance.now() + 3000;
    function whenVisible() {
      if (request !== token || document.hidden) return;
      const box = player.getBoundingClientRect();
      const center = box.top + box.height / 2;
      if (center >= innerHeight * .35 && center <= innerHeight * .65) play(true);
      else if (performance.now() < deadline) requestAnimationFrame(whenVisible);
    }
    whenVisible();
  };
  start.onclick = () => playing ? stop() : play();
  $('#restart').onclick = () => play(true);
  scrub.oninput = () => {
    stop();
    draw(fallback ? stills[Number(scrub.value)] : Number(scrub.value));
  };
  speed.onclick = () => {
    rate = rate === .5 ? 1 : rate === 1 ? .25 : .5;
    speed.textContent = rate + '×';
    speed.setAttribute('aria-label','Playback speed, ' + rate + ' times');
  };
  function fullscreen(on) {
    player.classList.toggle('expanded',on);
    label(expand,on?'Close expanded replay':'Expand replay',on?'close':'expand');
    for (const child of document.querySelectorAll('header,footer,main>section:not(#replay),#replay>:not(#player),.skip')) child.inert = on;
    if (on) { previousFocus = document.activeElement; expand.focus(); }
    else previousFocus?.focus({preventScroll:true});
  }
  expand.onclick = () => fullscreen(!player.classList.contains('expanded'));
  document.addEventListener('keydown',e => {
    if (e.key === 'Escape' && player.classList.contains('expanded')) fullscreen(false);
  });
  player.addEventListener('keydown',e => {
    if (e.target.tagName === 'CANVAS' && e.code === 'Space') {
      e.preventDefault();
      start.click();
    }
  });
  document.addEventListener('visibilitychange',() => { if (document.hidden) stop(); });
  new IntersectionObserver(([entry],observer) => {
    if (entry.isIntersecting) { observer.disconnect(); load(); }
  },{rootMargin:'160px'}).observe(player);
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting && playing) stop();
  }).observe(player);
  draw(frame);
}
