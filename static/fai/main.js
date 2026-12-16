import { cells, scores, notes } from './data.js';
import { traces } from './method/traces.js';
import { replay } from './player.js?v=2';

const $ = selector => document.querySelector(selector);
const $$ = selector => Array.from(document.querySelectorAll(selector));
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

function navigation() {
  const dialog = $('dialog');
  const links = $$('nav a');
  const menu = $('.menu');
  const toggle = (show) => {
    $('header').classList.toggle('open', show);
    menu.setAttribute('aria-expanded', show);
  };
  menu.onclick = () => toggle(menu.getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', e => {
    if (!menu.contains(e.target)) toggle(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('header').classList.contains('open')) {
      toggle(false);
      menu.focus();
    }
  });
  $$('[data-brief]').forEach(button => {
    button.onclick = () => {
      dialog.showModal();
      dialog.scrollTop = button.closest('#results') ? $('dialog dl').offsetTop - 120 : 0;
    };
  });
  $('#dismiss').onclick = () => dialog.close();
  dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
  let active;
  function setCurrent() {
    const current = links.filter(item => $(item.hash).getBoundingClientRect().top < innerHeight * .36).pop() || links[0];
    if (active === current) return;
    links.forEach(item => item.removeAttribute('aria-current'));
    current.setAttribute('aria-current', 'location');
    active = current;
  }
  addEventListener('scroll', setCurrent, { passive: true });
  setCurrent();
}

// Particles travel along the light filaments. The cover image never moves.
function trails() {
  const canvas = $('#trails');
  const ctx = canvas.getContext('2d');
  if (!ctx) { $('#motion').hidden = true; return; }
  const button = $('#motion');
  const pointer = { x: -200, y: -200 };
  const paths = [
    [.83, .09, .38, .12], [.74, .24, .35, .25], [.755, .42, .24, .36],
    [.69, .48, .35, .54], [.58, .65, .31, .69], [.437, .896, .2, .88],
  ];
  const sparks = Array.from({length: 170}, (_, i) => ({
    route: paths[i % paths.length], offset: Math.random(), speed: .13 + Math.random() * .24,
    amplitude: .006 + Math.random() * .016, shift: Math.random() * 6.28,
    height: Math.random() - .5, size: Math.random() ** 4,
  }));
  let enabled = !reduced.matches, visible = false, raf, w, h, time = 0, prev;
  function tick(now) {
    raf = requestAnimationFrame(tick);
    if (prev && now - prev < 30) return;
    time += Math.min(60, now - (prev || now)) / 1000;
    prev = now;
    ctx.clearRect(0, 0, w, h);
    const width = Math.min(w, h * 2), height = width / 2;
    const ox = w - width, oy = (h - height) / 2;
    for (const s of sparks) {
      const [x0, y0, x1, y1] = s.route;
      const t = (time * s.speed + s.offset) % 1;
      const x = ox + (x0 + t * (x1 - x0)) * width;
      const y = oy + (y0 + (y1 - y0) * t + s.amplitude * Math.sin(t * 10 + s.shift) +
        s.height * (t * .17 + .02)) * height;
      const dx = x - pointer.x, dy = y - pointer.y;
      const push = Math.max(0, 1 - Math.hypot(dx,dy) / 110) ** 2;
      const alpha = Math.sin(t * Math.PI) * (.35 + s.size * .55) * (1 - t * .55);
      ctx.fillStyle = 'rgba(255,104,38,' + alpha + ')';
      ctx.fillRect(x + dx * push * 2, y + dy * push * 2, 1 + s.size * 3, .65 + s.size * .95);
    }
  }
  function sync() {
    cancelAnimationFrame(raf);
    if (visible && enabled && !document.hidden) raf = requestAnimationFrame(tick);
    button.title = enabled ? 'Pause light trails' : 'Animate light trails';
    button.setAttribute('aria-label',button.title);
    button.firstChild.firstChild.setAttribute('href',enabled ? '#pause' : '#play');
  }
  button.onclick = () => { enabled = !enabled; sync(); };
  reduced.onchange = () => { enabled = !reduced.matches; sync(); };
  document.addEventListener('visibilitychange',sync);
  $('.hero').addEventListener('pointermove',e => {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
  });
  $('.hero').addEventListener('pointerleave', () => { pointer.x = -200; });
  new ResizeObserver(() => {
    w = canvas.clientWidth; h = canvas.clientHeight;
    const ratio = Math.min(1.5,devicePixelRatio);
    canvas.width = w * ratio; canvas.height = h * ratio;
    ctx.scale(ratio,ratio);
  }).observe(canvas);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }).observe(canvas);
}

function method() {
  const steps = $$('#steps button');
  const sample = $('#sample');
  const graph = $('#graph svg');
  const parts = [
    ['Collection only','a_imag','The same starting pose. The simulator receives a 3.5 m/s rear impulse at 0 s. The imagined rollout misses it. Select a pose to inspect the pitch.'],
    ['Fresh impulse','b_rear','A 3.5 m/s impulse inside the world model sends the torso forward. The policy can now practice the catch step.'],
    ['Post-force start','c_branch','The imagined rollout starts 0.10 s after impact, from the recorded state. Here the impulse has already ended.']
  ];
  const t = i => ((i - 12) / 50).toFixed(2).replace('-', '−') + ' s';
  const x = i => (i / 72 * 600).toFixed(2);
  const y = v => (117 - v * 3.3).toFixed(2);
  function show(index) {
    steps.forEach((button,i) => {
      button.setAttribute('aria-expanded', i === index);
      button.nextElementSibling.hidden = i !== index;
    });
    const [name, key, note] = parts[index];
    const sim = index === 0 ? traces.a_sim : index === 2 ? traces.c_sim : null;
    const imagined = traces[key];
    const from = index === 2 ? 17 : 0;
    const stamps = index === 2 ? [17,27,53] : [0,12,17,27,72];
    $('#figure-mode').textContent = name;
    $('#sim-label').hidden = !sim;
    $('#chart-note').textContent = note;
    const poses = $('#poses');
    poses.replaceChildren();
    stamps.forEach((n,i) => {
      const button = document.createElement('button');
      if (index === 0) button.innerHTML = '<img src="method/a_sim-' + i + '.webp" alt="" loading="lazy">';
      const pose = new Image();
      pose.src = 'method/' + key + '-' + i + '.webp';
      pose.alt = '';
      if (index === 0) pose.className = 'ghost';
      button.append(pose,t(n));
      button.onclick = () => { sample.value = n; inspect(); };
      poses.append(button);
    });
    const path = (data,offset,color) => '<path stroke="' + color + '" d="M' +
      data.map((v,i) => x(i + offset) + ',' + y(v)).join(' L') + '"/>';
    graph.innerHTML =
      '<line x1="100" x2="100" y1="0" y2="132" stroke="#999" stroke-dasharray="3 5" stroke-width="1"/>' +
      (sim ? path(sim,0,'#a9adb5') : '') + path(imagined,from,'#ff5b2b') +
      '<g id="indicator"><line y1="0" y2="132" stroke="#ffffff88" stroke-width="1"/>' +
      '<circle r="4" fill="#a9adb5"/><circle r="4.5" fill="#ff5b2b"/></g>';
    const cursor = $('#indicator');
    function inspect() {
      const i = Number(sample.value);
      const a = sim?.[i], b = imagined[i-from];
      cursor.setAttribute('transform','translate('+x(i)+' 0)');
      [a,b].forEach((v,n) => {
        const dot = cursor.children[1+n];
        dot.style.display = v == null ? 'none' : '';
        if (v != null) dot.setAttribute('cy', y(v));
      });
      const label = t(i) + '  ·  ' + (a == null ? '' : 'Sim ' + a.toFixed(1) + '°') +
        (a == null || b == null ? '' : '  /  ') + (b == null ? '' : 'Imagined ' + b.toFixed(1) + '°');
      $('#readout').textContent = label;
      sample.setAttribute('aria-valuetext',label);
      [...poses.children].forEach((button,n) => button.classList.toggle('active',i===stamps[n]));
    }
    sample.value = 27;
    sample.oninput = inspect;
    sample.onpointermove = e => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      sample.value = Math.round(e.offsetX / sample.clientWidth * 72);
      inspect();
    };
    inspect();
  }
  steps.forEach((step,i) => step.onclick = () => show(i));
  show(0);
}

function results() {
  function choose(id, change) {
    const buttons = $$(id+' button');
    buttons.forEach((btn,i) => {
      btn.onclick = () => {
        buttons.forEach(b => b.setAttribute('aria-pressed',b === btn));
        change(i,Number(btn.textContent));
      };
    });
  }
  const metrics = [['recovery','Recovery'], ['falls','Fall rate'], ['score','Window return']];
  let duration = .2, impulse = 3;
  const meter = '<div class="meter"><b></b></div>';
  $('#bars').innerHTML = metrics.map(([key,name]) =>
    '<div class="measure" id="' + key + '"><h4>' + name + '<small>' + (key==='falls'?'Lower':'Higher') +
    ' is better</small></h4>' + ['Collection only','FAI'].map(arm =>
      '<div aria-label="' + arm + '">' + meter + '<span></span></div>').join('') + '</div>').join('');
  function display() {
    const data = cells.find(d => d.duration===duration && d.impulse===impulse);
    const force = impulse / duration;
    $('#force').textContent = force + ' N/kg';
    $('#waveform').setAttribute('d','M15 54v-' + (force * 1.26) + 'h' + (duration * 520) + 'V54');
    metrics.forEach(([key]) => {
      const score = key === 'score';
      const rows = $$('#'+key+'>div');
      [data.dr,data.fai].forEach((arm,i) => {
        const value = arm[key];
        rows[i].querySelector('b').style.width = (score ? value * 100 : value) + '%';
        rows[i].querySelector('span').textContent = value.toFixed(score ? 3 : 1) + (score ? '' : '%');
      });
    });
  }
  choose('#impulse', (_,v) => { impulse = v; display(); });
  choose('#duration', (_,v) => { duration = v; display(); });
  display();

  function rank(n) {
    const column = n+1;
    const list = scores.filter(row => row[column] !== null).sort((a,b) => b[column]-a[column]);
    $('#rank').innerHTML = list.map(row =>
      '<div class="' + (row[0].startsWith('FAI') ? 'highlight' : '') + '"><span>' + row[0] +
      '</span>' + meter + '<span class="rank-value">' + row[column].toFixed(3) + '</span></div>').join('');
    $('#bench-note').textContent = notes[n];
    requestAnimationFrame(() => $$('#rank b').forEach((bar,i) => bar.style.width = list[i][column]*100+'%'));
  }
  choose('#conditions',rank);
  rank(0);
}

navigation();
trails();
method();
results();
replay();
