import { SAMPLES } from './samples.js';

const $ = (id) => document.getElementById(id);
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

const VERDICTS = {
  scam: ['Run.', "This has the marks of a scam. Don't reply, don't pay, and don't send them anything with your name on it."],
  careful: ['Careful.', "Some of this is how scammers write. Find the job on the company's own website before you go any further."],
  dead: ["Nobody's home.", "We doubt there's a job behind this door. If you still want it, ask before you put the hours in."],
  faint: ['Faint pulse.', "There might be a job here, but it's keeping secrets. A short message should settle it."],
  alive: ["It's alive.", 'This reads like a real job that real people want to fill. Off you go.'],
};
const TAGS = { scam: 'Scam', ghost: 'Ghost', vague: 'Vague', alive: 'Alive' };

const form = $('form'), post = $('post'), seance = $('seance');
let sample = null;

form.addEventListener('submit', (e) => { e.preventDefault(); check(post.value, post.value.trim() === sample); });
document.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => {
  sample = SAMPLES[b.dataset.s].trim();
  post.value = sample;
  check(sample, true);
}));
document.querySelectorAll('a[href="#check"]').forEach((a) => a.addEventListener('click', () => { if (seance.hidden) setTimeout(() => post.focus({ preventScroll: true }), still ? 0 : 500); }));

async function check(text, isSample) {
  $('err').textContent = '';
  const go = $('go');
  go.disabled = true;
  go.textContent = 'Knocking';
  try {
    const r = await fetch('/api/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, sample: isSample }) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || 'Something broke on our side. Try again.');
    show(data);
  } catch (e) {
    $('err').textContent = e instanceof TypeError ? "We can't reach the server. Check your connection and try again." : e.message;
    post.focus();
  } finally {
    go.disabled = false;
    go.textContent = 'Knock and see';
  }
}

function show(d) {
  form.hidden = true;
  seance.hidden = false;
  const [word, line] = VERDICTS[d.verdict];
  $('line').textContent = line;
  document.querySelector('.verdict').classList.toggle('hot', d.verdict === 'scam' || d.verdict === 'careful');
  $('scores').replaceChildren(...['scam', 'ghost', 'vague'].map((k) => {
    const div = el('div', d.scores[k] >= 60 ? 'hi' : '');
    div.append(el('dt', '', `${TAGS[k]} signs`), el('dd', '', d.scores[k]));
    return div;
  }));

  // The advert, with evidence marked. Where findings overlap, the more serious one wins.
  const taken = [];
  d.findings.forEach((f, i) => f.spans.forEach((s) => { if (!taken.some((t) => s.start < t.end && t.start < s.end)) taken.push({ ...s, i, kind: f.kind, title: f.title }); }));
  taken.sort((a, b) => a.start - b.start);
  const box = $('text'), marks = [];
  box.replaceChildren();
  let at = 0;
  for (const s of taken) {
    box.append(d.text.slice(at, s.start));
    const m = el('mark', s.kind, d.text.slice(s.start, s.end));
    m.dataset.i = s.i;
    m.title = s.title;
    m.addEventListener('click', () => { const li = $('finds').children[s.i]; li?.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' }); });
    marks.push(m);
    box.append(m);
    at = s.end;
  }
  box.append(d.text.slice(at));

  $('finds').replaceChildren(...d.findings.map((f, i) => {
    const li = el('li', f.kind), b = el('button'), tx = el('span');
    b.type = 'button';
    const mine = marks.filter((m) => +m.dataset.i === i);
    b.disabled = !mine.length;
    let n = 0;
    b.addEventListener('click', () => {
      const m = mine[n++ % mine.length];
      m.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
      m.classList.remove('hit'); void m.offsetWidth; m.classList.add('hit');
    });
    tx.append(el('b', '', f.title), el('span', 'why', f.why));
    b.append(el('span', 'tag', TAGS[f.kind]), tx);
    li.append(b);
    return li;
  }));
  if (!d.findings.length) $('finds').append(el('li', '', "Nothing stood out, good or bad. That tells you they're not saying much."));
  $('note').hidden = !d.message;
  $('msg').textContent = d.message || '';

  $('check').scrollIntoView({ behavior: 'auto' });
  perform(word, d.decay, marks);
}

// The reading: the verdict decays into place while a light passes down the page, waking each mark as it goes.
let run = 0;
function perform(word, decay, marks) {
  const id = ++run, h = $('word'), end = Math.round(decay * 5), scan = $('scan'), paper = scan.parentElement;
  h.textContent = word;
  h.focus({ preventScroll: true });
  if (still) { h.style.fontFamily = `R${end}`; marks.forEach((m) => m.classList.add('on')); return; }
  h.style.fontFamily = 'R0';
  const t0 = performance.now(), D = 2400;
  const f = (now) => {
    if (id !== run) return;
    const k = Math.min(1, (now - t0) / D), y = k * paper.clientHeight;
    h.style.fontFamily = `R${Math.min(end, Math.floor(k * 1.6 * (end + 1)))}`;
    scan.style.opacity = k < 1 ? 1 : 0;
    scan.style.transform = `translateY(${y}px)`;
    const top = paper.getBoundingClientRect().top;
    marks.forEach((m) => { if (!m.classList.contains('on') && m.getBoundingClientRect().top - top <= y) m.classList.add('on'); });
    if (k < 1) requestAnimationFrame(f); else marks.forEach((m) => m.classList.add('on'));
  };
  requestAnimationFrame(f);
}

$('copy').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('msg').textContent); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('msg')); $('copy').textContent = 'Selected. Press Ctrl+C'; }
  setTimeout(() => { $('copy').textContent = 'Copy message'; }, 2200);
});
$('again').addEventListener('click', () => { run++; seance.hidden = true; form.hidden = false; post.value = ''; $('check').scrollIntoView({ behavior: 'auto' }); post.focus({ preventScroll: true }); });

fetch('/api/tally').then((r) => r.json()).then((t) => {
  const n = Object.values(t).reduce((a, b) => a + b, 0);
  if (n > 0) $('tally').textContent = `${n.toLocaleString()} ${n === 1 ? 'advert' : 'adverts'} checked here so far. ${(t.scam || 0).toLocaleString()} looked like scams.`;
}).catch(() => {});
