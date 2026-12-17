import { cells, scores, notes } from "./data.js";
const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
export function results() {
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
