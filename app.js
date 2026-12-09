// Meditation timer. Tap a duration: 10 s silent countdown, then silence, then a bell.
// The screen is kept on with a wake lock. As a backup for when the screen turns off
// anyway, the whole session (countdown + silence + bell) plays as one audio track,
// so the bell rings on time even while the page's JavaScript is frozen.
// Double-tap anywhere to stop.
{
const MINS = [5, 10, 15, 20, 25, 30], COUNT = 10;
const UNIT = 60; // seconds per minute
const app = document.getElementById('app'), au = document.getElementById('au');

/* ---------- squircle mask: superellipse |x|^n + |y|^n = 1 ---------- */
{
  const n = 5, pts = [];
  for (let i = 0; i < 96; i++) {
    const t = i / 96 * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t);
    pts.push(`${(50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n)).toFixed(2)},${(50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n)).toFixed(2)}`);
  }
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='M${pts.join('L')}Z'/></svg>`;
  document.documentElement.style.setProperty('--sq', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
}

/* ---------- bell: synthesised singing-bowl strike ---------- */
const SR = 8000;
let bellCache = null;
function bell() {
  if (bellCache) return bellCache;
  const n = SR * 24, out = new Float32Array(n), f0 = 196;
  // [ratio, amplitude, decay seconds, beat Hz]
  const P = [[1, 1, 16, .6], [2.71, .5, 10, .9], [5.15, .28, 6, 1.3], [8.3, .15, 4, 1.7], [12.1, .07, 2.5, 2.1], [16.5, .04, .3, 0]];
  for (const [r, a, tau, beat] of P) {
    const w1 = 2 * Math.PI * f0 * r / SR, w2 = 2 * Math.PI * (f0 * r + beat) / SR;
    for (let i = 0; i < n; i++) {
      const t = i / SR, env = a * Math.exp(-t / tau) * Math.min(1, t / .008);
      out[i] += env * .5 * (Math.sin(w1 * i) + Math.sin(w2 * i));
    }
  }
  let pk = 0; for (const v of out) pk = Math.max(pk, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= .7 / pk;
  for (let i = n - SR; i < n; i++) out[i] *= (n - i) / SR; // fade the last second
  return bellCache = out;
}
// near-silent lead of `sec` seconds, then the bell, as one WAV blob URL
function track(sec) {
  const b = bell(), lead = Math.round(sec * SR), n = lead + b.length;
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const s = (o, str) => { for (let i = 0; i < str.length; i++) v.setUint8(o + i, str.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); s(8, 'WAVE'); s(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  const pcm = new Int16Array(buf, 44, n);
  for (let i = 0; i < lead; i++) pcm[i] = (Math.random() * 4 - 2) | 0; // inaudible noise floor, not digital silence
  for (let i = 0; i < b.length; i++) pcm[lead + i] = b[i] * 32767 | 0;
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}

/* ---------- wake lock ---------- */
let lock = null;
async function wake() {
  try {
    if ('wakeLock' in navigator && !lock) {
      const l = await navigator.wakeLock.request('screen');
      l.addEventListener('release', () => { if (lock === l) lock = null; });
      // the session may have ended while the request was pending
      if (S.phase === 'menu') l.release(); else lock = l;
    }
  } catch (e) { /* refused: the audio track still carries the bell */ }
}
function sleep() { if (lock) { lock.release(); lock = null; } }

/* ---------- session ---------- */
const S = { phase: 'menu', total: 0, t0: 0, audioOK: false, url: null, timer: null };
function setSrc(url) { if (S.url) URL.revokeObjectURL(S.url); S.url = url; au.src = url; }
function start(m) {
  S.total = m * UNIT; S.t0 = Date.now(); S.phase = 'count'; S.audioOK = false;
  setSrc(track(COUNT + S.total));
  au.play().then(() => S.audioOK = true).catch(() => {});
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Meditation' });
  wake();
  S.timer = setInterval(tick, 250); tick();
}
function stop() {
  clearInterval(S.timer); au.pause(); au.removeAttribute('src'); au.load();
  if (S.url) URL.revokeObjectURL(S.url); S.url = null;
  sleep(); S.phase = 'menu'; render();
}
function tick() {
  const e = (Date.now() - S.t0) / 1000;
  if (e < COUNT) S.phase = 'count';
  else if (e < COUNT + S.total) S.phase = 'run';
  else if (S.phase !== 'bell') {
    S.phase = 'bell';
    // the long track never started (or was interrupted): ring the bell now
    if (!S.audioOK || au.paused) { setSrc(track(0)); au.play().catch(() => {}); }
  }
  if (S.phase === 'bell' && e > COUNT + S.total + 26) return stop();
  render();
}
au.addEventListener('ended', () => { if (S.phase !== 'menu') stop(); });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && S.phase !== 'menu') { wake(); tick(); }
});

/* ---------- render ---------- */
function render() {
  let html = '';
  if (S.phase === 'menu') html = `<div class="menu"><div class="grid">${MINS.map(m => `<button data-m="${m}" aria-label="${m} minutes">${m}</button>`).join('')}</div>
    <button class="temp" data-m="1" aria-label="1 minute">1</button></div>`; // TEMPORARY: 1-minute button for testing on the phone
  else if (S.phase === 'count') html = `<div class="count">${Math.ceil(COUNT - (Date.now() - S.t0) / 1000)}</div>`;
  else if (S.phase === 'run') {
    // thin line that fills from left to right over the session
    const f = Math.min(1, ((Date.now() - S.t0) / 1000 - COUNT) / S.total);
    html = `<div class="line"><div style="transform:scaleX(${f.toFixed(4)})"></div></div>`;
  }
  if (app.innerHTML !== html) app.innerHTML = html;
}

/* ---------- input ---------- */
app.addEventListener('click', e => {
  if (S.phase !== 'menu') return;
  const b = e.target.closest('[data-m]');
  if (b) start(+b.dataset.m);
});
let lastTap = 0;
document.addEventListener('pointerup', () => {
  if (S.phase === 'menu') return;
  const t = Date.now();
  if (t - lastTap < 400) { lastTap = 0; stop(); } else lastTap = t;
});

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
