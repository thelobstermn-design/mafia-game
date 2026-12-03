// game3d.js — 3D-рендер «Мафия: Охота» (Three.js r128) + звук.
// Сервер не меняется: он по-прежнему авторитетный и шлёт координаты (x,y) в пикселях карты 1600x1000.
// 1 единица мира = 20 px сервера; серверный y -> мировой z. Если Three.js/WebGL недоступны — работает 2D-запасной рендер в index.html.
(function () {
'use strict';
const TAU = Math.PI * 2, cl = (v, a, b) => v < a ? a : v > b ? b : v, S = 20;
const $$ = id => document.getElementById(id);

// ======================= ЗВУК (WebAudio, без файлов) =======================
const AU = { ac:null, vol:.7, music:true, m:'off', _hb:0, _mt:0 };
window.AU = AU;
AU.on = () => { const c = $$('snd'); return !c || c.checked; };
AU.apply = () => { if (AU.master) AU.master.gain.value = AU.on() ? AU.vol : 0; };
AU.init = function () {
  if (AU.ac) { AU.ac.state === 'suspended' && AU.ac.resume(); return; }
  try { AU.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
  const ac = AU.ac; AU.master = ac.createGain(); AU.master.connect(ac.destination); AU.apply();
  const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0); let last = 0;
  for (let i = 0; i < len; i++) { last = (last + .02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }   // бурый шум
  AU.noise = buf;
  AU.amb = ac.createGain(); AU.amb.gain.value = 0; AU.amb.connect(AU.master);
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
  const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380; src.connect(lp); lp.connect(AU.amb); src.start();
  const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .12; lg.gain.value = 160; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
  const dr = ac.createOscillator(), dg = ac.createGain(), df = ac.createBiquadFilter();
  dr.type = 'sawtooth'; dr.frequency.value = 41; dg.gain.value = .05; df.type = 'lowpass'; df.frequency.value = 120; dr.connect(df); df.connect(dg); dg.connect(AU.amb); dr.start();
  AU.chase = ac.createGain(); AU.chase.gain.value = 0; AU.chase.connect(AU.master);        // тревожный гул погони
  const c1 = ac.createOscillator(), c2 = ac.createOscillator(), cf = ac.createBiquadFilter();
  c1.type = c2.type = 'sawtooth'; c1.frequency.value = 58; c2.frequency.value = 61.5; cf.type = 'lowpass'; cf.frequency.value = 500;
  c1.connect(cf); c2.connect(cf); cf.connect(AU.chase); c1.start(); c2.start();
  AU.mode(AU.m);
};
AU.mode = function (m) {
  AU.m = m; if (!AU.ac) return; const t = AU.ac.currentTime;
  AU.amb.gain.setTargetAtTime(m === 'game' ? .5 : m === 'menu' ? .16 : 0, t, .6);
  if (m !== 'game') AU.chase.gain.setTargetAtTime(0, t, .3);
  if (m === 'menu') AU.menuMusic();
};
AU.setVol = v => { AU.vol = v; AU.apply(); };
AU.setMusic = on => { AU.music = on; if (on && AU.m === 'menu') AU.menuMusic(); };
AU.tone = function (f, t, d, v, type) {
  const ac = AU.ac, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .5); g.gain.exponentialRampToValueAtTime(.0001, t + d);
  o.connect(g); g.connect(AU.master); o.start(t); o.stop(t + d + .1);
};
AU.menuMusic = function () {                      // тихая тёмная музыка меню
  if (AU._mt || !AU.ac) return; const N = [110, 130.81, 146.83, 164.81, 196, 220, 261.63];
  const loop = () => {
    if (!AU.ac || AU.m !== 'menu' || !AU.music) { AU._mt = 0; return; }
    const t = AU.ac.currentTime, f = N[(Math.random() * N.length) | 0];
    AU.tone(f, t, 3.2, .07, 'triangle'); if (Math.random() < .5) AU.tone(f * 1.5, t + .4, 2.6, .03, 'sine');
    AU._mt = setTimeout(loop, 1700 + Math.random() * 900);
  }; loop();
};
AU.thump = function (v) {
  if (!AU.ac) return; const ac = AU.ac, hit = (dt, f0, f1, vv) => {
    const t = ac.currentTime + dt, o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + .15);
    g.gain.setValueAtTime(vv, t); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g); g.connect(AU.master); o.start(t); o.stop(t + .25);
  }; hit(0, 70, 38, v); hit(.18, 60, 34, v * .7);
};
AU.tick = function (dt, close) {                  // сердцебиение и гул, когда рядом мафия
  if (!AU.ac || AU.m !== 'game') return;
  AU.chase.gain.setTargetAtTime(close * .12, AU.ac.currentTime, .2);
  if (close > .05 && AU.on()) { AU._hb -= dt; if (AU._hb <= 0) { AU._hb = .95 - .5 * close; AU.thump(.25 + .5 * close); } }
};
AU.burst = function (dur, freq, type, v, q) {
  if (!AU.ac || !AU.noise) return; const ac = AU.ac, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), t = ac.currentTime;
  s.buffer = AU.noise; f.type = type; f.frequency.value = freq; if (q) f.Q.value = q;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
  s.connect(f); f.connect(g); g.connect(AU.master); s.start(t, Math.random() * 1.5); s.stop(t + dur + .05);
};
AU.step = v => AU.burst(.11, 700, 'bandpass', v, 1.2);
AU.thunder = () => { AU.burst(2.2, 220, 'lowpass', .8); };

if (!window.THREE) { window.R3 = { ok:false }; return; }
const T = THREE, R3 = { ok:false }; window.R3 = R3;

// ======================= ОБЩЕЕ =======================
const Q = {
  low:  { pr:.75, shadow:0,    lights:0, rain:0,   dust:0,   far:55, fogK:1.25, tex:128, trees:36,  aa:false },
  med:  { pr:1,   shadow:512,  lights:3, rain:320, dust:70,  far:75, fogK:1,    tex:256, trees:70,  aa:false },
  high: { pr:Math.min(window.devicePixelRatio || 1, 2), shadow:2048, lights:6, rain:900, dust:160, far:95, fogK:.9, tex:256, trees:120, aa:true }
};
const touchDev = 'ontouchstart' in window;
const quality = () => Q[localStorage.gfx] || Q[touchDev ? 'med' : 'high'];
const mul32 = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const hsh = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
let rnd = mul32(1);
const GC = new Map();                                                        // общие геометрии (не удаляются)
const sharedGeo = (k, f) => { let g = GC.get(k); if (!g) { g = f(); g.userData.shared = true; GC.set(k, g); } return g; };
const boxG = (w, h, d) => sharedGeo('b' + w + ',' + h + ',' + d, () => new T.BoxGeometry(w, h, d));

function mkTex(size, draw, rx, ry) {
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); draw(g, size);
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx || 1, ry || 1); return t;
}
const speck = (g, s, n, cols, a, b) => { for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; const w = a + rnd() * (b - a); g.fillRect(rnd() * s, rnd() * s, w, w * (.4 + rnd())); } };

// ======================= ТЕМЫ КАРТ =======================
const TH = {
  hospital: { fog:0x0a1411, fd:.058, amb:0x4a5f58, ai:.85, moon:0x7f9d96, mi:.35, wallH:3.8, lamp:0xcfe9d6, lampI:1.1,
    floor:(g, s) => { g.fillStyle = '#7b8984'; g.fillRect(0, 0, s, s); g.strokeStyle = '#4a5651'; g.lineWidth = 2;
      for (let i = 0; i <= s; i += s / 4) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.moveTo(0, i); g.lineTo(s, i); g.stroke(); }
      speck(g, s, s, ['#68756f', '#8a9893', '#5b4640'], 1, 5); },
    wall:(g, s) => { const gr = g.createLinearGradient(0, 0, 0, s); gr.addColorStop(0, '#a9bbb1'); gr.addColorStop(.62, '#8fa398'); gr.addColorStop(.63, '#3f5a4d'); gr.addColorStop(1, '#2f463b');
      g.fillStyle = gr; g.fillRect(0, 0, s, s); for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(30,25,15,' + (.05 + rnd() * .1) + ')'; g.fillRect(rnd() * s, 0, 2 + rnd() * 5, s * (.3 + rnd() * .7)); }
      speck(g, s, s / 2, ['#6c5b4a', '#c9d3cb'], 1, 4); },
    lamps:[[200,420],[600,120],[800,300],[1000,520],[1300,300],[1400,800],[700,820],[300,700],[1450,120]] },
  forest: { fog:0x070d12, fd:.05, amb:0x34455c, ai:.8, moon:0x8fa8ff, mi:.5, wallH:1.7, lamp:0xffd9a0, lampI:1.0, rain:true, storm:true,
    floor:(g, s) => { g.fillStyle = '#1b2a1b'; g.fillRect(0, 0, s, s); speck(g, s, s * 1.5, ['#142014', '#26391f', '#3a2f1c', '#2d2a18'], 1, 6); },
    wall:(g, s) => { g.fillStyle = '#4b3824'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += s / 6) { g.fillStyle = '#2f2214'; g.fillRect(i, 0, 3, s); } speck(g, s, s / 2, ['#5a452d', '#2a1d10'], 1, 4); },
    lamps:[[600,300],[1000,650],[300,520],[1200,150],[800,880],[150,200]] },
  factory: { fog:0x120b06, fd:.05, amb:0x5a4636, ai:.85, moon:0x9a7a55, mi:.3, wallH:4.6, lamp:0xffa55a, lampI:1.25, steam:true,
    floor:(g, s) => { g.fillStyle = '#3a3a3d'; g.fillRect(0, 0, s, s); speck(g, s, s, ['#2b2b2e', '#4a4a4e', '#4a3a2a'], 1, 5); g.fillStyle = '#b89a1e'; g.fillRect(0, 0, s, s / 24); },
    wall:(g, s) => { g.fillStyle = '#5b4b3e'; g.fillRect(0, 0, s, s); for (let i = 0; i < s; i += s / 16) { g.fillStyle = (i / (s / 16)) % 2 ? '#4d3f34' : '#6a5848'; g.fillRect(i, 0, s / 16, s); }
      speck(g, s, s / 2, ['#8a4a22', '#3b2a1e'], 1, 5); },
    lamps:[[800,300],[800,700],[450,500],[1150,500],[200,200],[1400,200],[200,800],[1400,800]] }
};

// ======================= ПЕРСОНАЖИ =======================
const SKIN = [0xf1c9a5, 0xe0ac82, 0xc68863, 0x8d5a3b, 0x5a3a26], HAIR = [0x2b1d14, 0x6b4423, 0xc9a227, 0x151515, 0x9a3322, 0x8a8a8a],
  SHIRT = [0x3b6ea5, 0x2f8a4e, 0xb5452f, 0x8a5fb0, 0xc9a63a, 0x4a4a55, 0x2a7f86, 0xa84a78], PANTS = [0x2d3547, 0x3a3a3a, 0x4a3a2a, 0x28404a, 0x2a2a35];
function look(name) {
  const h = hsh(String(name)), pick = (a, k) => a[(h >>> k) % a.length];
  return { skin:pick(SKIN, 0), hair:pick(HAIR, 3), style:(h >>> 6) % 4, shirt:pick(SHIRT, 9), pants:pick(PANTS, 12), shoes:(h >>> 15) & 1 ? 0x222222 : 0x5a3a22 };
}
function person(o) {
  const mats = [], L = look(o.name || 'x'), mafia = o.role === 'm', cls = o.cls;
  const lam = c => { const x = new T.MeshLambertMaterial({ color:c }); mats.push(x); return x; };
  const glow = c => { const x = new T.MeshBasicMaterial({ color:c }); mats.push(x); return x; };
  let shirt = mafia ? 0x15151b : L.shirt, pants = mafia ? 0x1b1b24 : L.pants, shoes = mafia ? 0x0e0e10 : L.shoes, skin = L.skin, sleeve = null;
  const CO = { medic:[0xe8ece8, 0x3a6a5a], ninja:[0x0c0c10, 0x0c0c10], engineer:[0xc8631f, 0xc8631f], spy:[0x1d2430, 0x1d2430], defender:[0x3d4a5a, 0x2a3340],
    runner:[0xe0b030, 0x222228], fast:[0x7a0f14, 0x1b1b24], tracker:[0x4a3a28, 0x2a2118], titan:[0x2a2a30, 0x1b1b20], ghost:[0xdde4ea, 0xdde4ea] };
  if (CO[cls]) { shirt = CO[cls][0]; pants = CO[cls][1]; if (cls === 'ninja' || cls === 'ghost') shoes = pants; }
  sleeve = sleeve == null ? shirt : sleeve;
  const g = new T.Group(), root = new T.Group(), body = new T.Group(), upper = new T.Group(), head = new T.Group();
  g.add(root); root.add(body); body.add(upper); upper.position.y = .98; upper.add(head); head.position.y = .98;
  const box = (w, h, d, c, x, y, z, p, mt) => { const m = new T.Mesh(boxG(w, h, d), mt || lam(c)); m.position.set(x, y, z); m.castShadow = true; (p || body).add(m); return m; };
  const add = (geo, mt, x, y, z, p) => { const m = new T.Mesh(geo, mt); m.position.set(x, y, z); m.castShadow = true; (p || body).add(m); return m; };
  const sph = (r, ws, hs, a, b, c, d) => sharedGeo('s' + [r, ws, hs, a, b, c, d].join(), () => new T.SphereGeometry(r, ws, hs, a, b, c, d));
  const cyl = (a, b, h, n, open) => sharedGeo('c' + [a, b, h, n, open].join(), () => new T.CylinderGeometry(a, b, h, n, 1, !!open));
  const cone = (r, h, n) => sharedGeo('k' + [r, h, n].join(), () => new T.ConeGeometry(r, h, n));
  const leg = sx => { const h = new T.Group(); h.position.set(sx * .15, .95, 0); body.add(h); box(.23, .5, .25, pants, 0, -.25, 0, h);
    const kn = new T.Group(); kn.position.y = -.5; h.add(kn); box(.2, .46, .22, pants, 0, -.23, 0, kn); box(.23, .12, .42, shoes, 0, -.5, .08, kn); return { h, kn }; };
  const arm = sx => { const s = new T.Group(); s.position.set(sx * .4, .6, 0); upper.add(s); box(.18, .42, .2, sleeve, 0, -.21, 0, s);
    const el = new T.Group(); el.position.y = -.42; s.add(el); box(.16, .38, .18, (cls === 'ninja' || cls === 'ghost' || mafia) ? sleeve : skin, 0, -.19, 0, el);
    add(sph(.1, 8, 6), lam(cls === 'ninja' || cls === 'tracker' ? 0x111111 : skin), 0, -.42, 0, el); return { s, el }; };
  const LL = leg(1), LR = leg(-1), AL = arm(1), AR = arm(-1);
  box(.56, .2, .3, pants, 0, .98, 0);                                              // таз
  box(.62, .72, .34, shirt, 0, .34, 0, upper);                                     // торс
  add(cyl(.07, .08, .14, 8), lam(skin), 0, .74, 0, upper);                         // шея
  add(sph(.22, 12, 10), lam(cls === 'ninja' ? 0x0c0c10 : skin), 0, .12, 0, head).scale.y = 1.1;
  const eyeC = mafia ? 0xff2a1a : cls === 'ghost' ? 0xffffff : 0x111111, eyeM = (mafia || cls === 'ghost') ? glow(eyeC) : lam(eyeC), es = mafia ? .075 : .05;
  box(es, es, .03, 0, -.085, .15, .2, head, eyeM); box(es, es, .03, 0, .085, .15, .2, head, eyeM);
  const hairM = lam(L.hair), hooded = ['ninja', 'hunter', 'tracker', 'ghost', 'engineer', 'spy', 'defender'].indexOf(cls) >= 0;
  if (!hooded && cls !== 'runner') {
    if (L.style !== 2) add(sph(.235, 12, 8, 0, TAU, 0, Math.PI * .55), hairM, 0, .13, -.01, head);
    if (L.style === 1) box(.4, .42, .12, 0, 0, -.05, -.18, head, hairM);
    if (L.style === 3) for (let i = -1; i <= 1; i++) add(cone(.06, .2, 5), hairM, i * .1, .38, 0, head);
  }
  // --- снаряжение классов ---
  const hat = (c) => lam(c);
  if (cls === 'runner') { add(cyl(.235, .235, .07, 12, true), lam(0xd03030), 0, .22, 0, head).material.side = T.DoubleSide; box(.4, .46, .2, 0x7a3b1a, 0, .3, -.28, upper); }
  if (cls === 'medic') { box(.3, .08, .1, 0xcc2222, 0, .46, .18, upper); box(.08, .3, .1, 0xcc2222, 0, .46, .18, upper); box(.36, .1, .3, 0xffffff, 0, .36, 0, head); }
  if (cls === 'engineer') { add(sph(.26, 12, 8, 0, TAU, 0, Math.PI / 2), hat(0xf2c21a), 0, .15, 0, head); box(.5, .04, .5, 0xf2c21a, 0, .14, .05, head); box(.3, .07, .04, 0x222222, 0, .12, .22, head); box(.66, .5, .08, 0xe8e030, 0, .34, .2, upper); }
  if (cls === 'spy') { add(cyl(.36, .36, .03, 14), hat(0x22262e), 0, .24, 0, head); add(cyl(.2, .21, .2, 12), hat(0x22262e), 0, .35, 0, head); box(.3, .07, .04, 0x050505, 0, .13, .2, head); box(.7, .5, .36, 0x1d2430, 0, -.1, 0, upper); }
  if (cls === 'defender') { add(sph(.26, 12, 8, 0, TAU, 0, Math.PI * .6), hat(0x8a96a3), 0, .12, 0, head); box(.34, .1, .06, 0x2a2f36, 0, .13, .22, head);
    box(.3, .14, .34, 0x8a96a3, 0, -.0, 0, AL.s); box(.3, .14, .34, 0x8a96a3, 0, -.0, 0, AR.s); box(.66, .5, .07, 0x8a96a3, 0, .38, .2, upper); }
  if (cls === 'ninja') { box(.3, .07, .05, skin, 0, .14, .2, head); box(.5, .12, .5, 0x0c0c10, 0, .0, 0, head); box(.62, .14, .42, 0x8a1c1c, 0, .72, 0, upper); }
  if (cls === 'hunter') { add(sph(.25, 12, 8, 0, TAU, 0, Math.PI * .75), lam(0x101015), 0, .1, -.02, head); box(.3, .36, .06, 0xe8e8e0, 0, .08, .22, head); box(.06, .1, .03, 0x000000, -.07, .12, .26, head); box(.06, .1, .03, 0x000000, .07, .12, .26, head); }
  if (cls === 'fast') { box(.32, .13, .27, 0xb01820, 0, .0, .08, head); add(cyl(.235, .235, .07, 12, true), lam(0xb01820), 0, .24, 0, head).material.side = T.DoubleSide; }
  if (cls === 'tracker') { add(sph(.25, 12, 8, 0, TAU, 0, Math.PI * .75), lam(0x2a2118), 0, .1, -.02, head); add(cone(.07, .2, 5), lam(0x2a2118), -.14, .36, 0, head); add(cone(.07, .2, 5), lam(0x2a2118), .14, .36, 0, head);
    box(.3, .26, .14, 0x6a5a48, 0, .0, .2, head); box(.06, .05, .03, 0, -.08, .12, .28, head, glow(0xffcc22)); box(.06, .05, .03, 0, .08, .12, .28, head, glow(0xffcc22)); }
  if (cls === 'titan') { for (const sx of [-1, 1]) { add(cone(.1, .3, 5), lam(0x555560), sx * .42, .74, 0, upper); add(sph(.2, 8, 6), lam(0x3a3a42), sx * .4, .66, 0, upper); } box(.66, .56, .08, 0x3a3a42, 0, .36, .2, upper); add(sph(.25, 12, 8, 0, TAU, 0, Math.PI * .6), lam(0x2a2a30), 0, .12, 0, head); }
  if (cls === 'ghost') { add(sph(.25, 12, 8, 0, TAU, 0, Math.PI * .8), lam(0xdde4ea), 0, .1, -.02, head); box(.72, 1.3, .44, 0xdde4ea, 0, -.3, 0, upper); }
  if (mafia && cls === 'hunter') box(.7, .5, .36, 0x101015, 0, -.1, 0, upper);
  root.scale.setScalar(({ titan:1.32, fast:.97 }[cls] || 1) * 1.1);
  const star = new T.Group(); star.visible = false; for (let i = 0; i < 3; i++) { const s = new T.Mesh(sph(.08, 6, 5), glow(0xffee55)); s.position.set(Math.cos(i * 2.1) * .45, 0, Math.sin(i * 2.1) * .45); star.add(s); }
  head.add(star); star.position.y = .5;
  const bubble = new T.Mesh(sph(1.5, 14, 10), new T.MeshBasicMaterial({ color:0x66ccff, transparent:true, opacity:.22, depthWrite:false })); bubble.position.y = 1.1; bubble.visible = false; g.add(bubble);
  return { g, root, body, upper, head, LL, LR, AL, AR, mats, star, bubble, parts:[AL, AR] };
}
function label(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = 'bold 30px system-ui,sans-serif'; x.textAlign = 'center'; const w = Math.min(250, x.measureText(text).width + 24);
  x.fillStyle = 'rgba(0,0,0,.55)'; x.fillRect(128 - w / 2, 8, w, 48); x.fillStyle = color; x.fillText(text, 128, 43);
  const s = new T.Sprite(new T.SpriteMaterial({ map:new T.CanvasTexture(c), depthTest:false, transparent:true })); s.scale.set(3.2, .8, 1); s.renderOrder = 20; return s;
}
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

// анимация скелета: o = { ph, amp, run, state, t, cast, jump, carrying, rescue, stun, seed }
function pose(P, o) {
  const f = Math.sin(o.ph), a = o.amp, up = P.upper, set = (j, x) => j.rotation.x = x;
  P.body.position.set(0, 0, 0); P.body.rotation.set(0, 0, 0); up.rotation.set(0, 0, 0); P.head.rotation.set(0, 0, 0);
  P.AL.s.rotation.set(0, 0, 0); P.AR.s.rotation.set(0, 0, 0);
  if (o.state === 'carried') {                                       // висит на плече мафии
    P.body.rotation.z = Math.PI / 2; P.body.position.set(.95, 1.95, -.05); set(P.LL.h, .2); set(P.LR.h, -.1); set(P.LL.kn, .3); set(P.LR.kn, .1);
    set(P.AL.s, -.3 + Math.sin(o.t * 5) * .15); set(P.AR.s, -.2 - Math.sin(o.t * 5) * .15); set(P.AL.el, -.3); set(P.AR.el, -.3); return;
  }
  if (o.state === 'jailed') {                                        // сидит, скрючившись
    P.body.position.y = -.38; set(P.LL.h, -1.5); set(P.LR.h, -1.5); set(P.LL.kn, 1.7); set(P.LR.kn, 1.7); up.rotation.x = .55; P.head.rotation.x = .45;
    set(P.AL.s, -.9); set(P.AR.s, -.9); set(P.AL.el, -1.3); set(P.AR.el, -1.3); return;
  }
  set(P.LL.h, -f * .9 * a); set(P.LR.h, f * .9 * a);
  set(P.LL.kn, Math.max(0, Math.cos(o.ph)) * 1.0 * a); set(P.LR.kn, Math.max(0, -Math.cos(o.ph)) * 1.0 * a);
  set(P.AL.s, f * .8 * a); set(P.AR.s, -f * .8 * a); set(P.AL.el, -(.25 + .6 * a * (o.run ? 1.5 : 1))); set(P.AR.el, -(.25 + .6 * a * (o.run ? 1.5 : 1)));
  up.rotation.x = (o.run ? .2 : .06) * a; up.position.y = .98 + Math.abs(Math.cos(o.ph)) * .05 * a;
  if (a < .05) { up.scale.y = 1 + Math.sin(o.t * 2 + o.seed) * .012; P.head.rotation.y = Math.sin(o.t * .7 + o.seed) * .4; set(P.AL.s, Math.sin(o.t * 1.3 + o.seed) * .05); }
  else up.scale.y = 1;
  if (o.carrying) { set(P.AL.s, -2.3); set(P.AR.s, -1.9); set(P.AL.el, -.3); set(P.AR.el, -.5); up.rotation.x += .1; }
  if (o.rescue) { up.rotation.x = .5 + Math.sin(o.t * 12) * .06; set(P.AL.s, -1.5); set(P.AR.s, -1.5); set(P.AL.el, -.2); set(P.AR.el, -.2); set(P.LL.h, -.9); set(P.LL.kn, 1.4); set(P.LR.h, -.1); }
  if (o.cast > 0) { set(P.AL.s, -2.7); set(P.AR.s, -2.7); set(P.AL.el, -.1); set(P.AR.el, -.1); up.rotation.x = -.15; }
  if (o.jump > 0) { set(P.AL.s, -2.2); set(P.AR.s, -2.2); set(P.LL.h, -.5); set(P.LR.h, .2); set(P.LL.kn, .8); set(P.LR.kn, .5); }
  if (o.stun) { up.rotation.z = Math.sin(o.t * 12) * .15; P.head.rotation.z = Math.sin(o.t * 9) * .3; }
}

// ======================= МИР =======================
let renderer, scene, camera, th, q, G = null, mapId = '', chars = {}, lamps = [], walls = [], secret = null, secretGlow = null, fxs = [], pings = [];
let moon, amb, flash, rain, rainBase, dust, dustBase, steam, base = null, light = { next:8, t:0 }, last = 0, firstSnap = true;
const CAM = { yaw:0, pitch:.72, dist:7.5, x:40, z:25 };
const dummy = new T.Object3D();

function wallKind(w, i) {
  if (i < 4) return 'border'; const mx = Math.max(w[2], w[3]), mn = Math.min(w[2], w[3]);
  if (mapId !== 'forest') return (mx <= 30) ? 'pillar' : 'wall';
  if (mn <= 40 && mx >= 100) return 'fence'; if (mx / mn >= 1.4 && mn >= 40) return 'car'; return i % 3 === 0 ? 'rock' : 'tree';
}
function disposeScene(sc) {
  sc.traverse(o => { if (o.geometry && !(o.geometry.userData && o.geometry.userData.shared)) o.geometry.dispose();
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; ms.forEach(m => { m.map && m.map.dispose(); m.dispose(); }); });
}
function clearWorld() {
  if (scene) disposeScene(scene);
  scene = null; chars = {}; lamps = []; walls = []; secret = null; secretGlow = null; fxs = []; pings = []; rain = dust = steam = null; base = null;
}
function build(geom, map) {
  clearWorld(); G = geom; mapId = map; th = TH[map] || TH.hospital; q = quality(); rnd = mul32(hsh(map));
  renderer.setPixelRatio(q.pr); renderer.shadowMap.enabled = q.shadow > 0; renderer.shadowMap.type = T.PCFSoftShadowMap; resize();
  scene = new T.Scene(); scene.background = new T.Color(th.fog); scene.fog = new T.FogExp2(th.fog, th.fd * q.fogK);
  camera = new T.PerspectiveCamera(62, innerWidth / innerHeight, .1, q.far);
  amb = new T.AmbientLight(th.amb, th.ai); scene.add(amb);
  moon = new T.DirectionalLight(th.moon, th.mi); moon.position.set(20, 40, 12); scene.add(moon); scene.add(moon.target);
  if (q.shadow) { moon.castShadow = true; moon.shadow.mapSize.set(q.shadow, q.shadow); const c = moon.shadow.camera; c.left = -24; c.right = 24; c.top = 24; c.bottom = -24; c.near = 1; c.far = 90; moon.shadow.bias = -.0008; }
  flash = new T.SpotLight(0xfff0d8, 1.7, 28, .62, .55, 1.1); scene.add(flash); scene.add(flash.target);
  // пол (с запасом за границами карты)
  const ft = mkTex(q.tex, th.floor, 1, 1); ft.repeat.set(60, 45);
  const floor = new T.Mesh(new T.PlaneGeometry(240, 180), new T.MeshLambertMaterial({ map:ft })); floor.rotation.x = -Math.PI / 2; floor.position.set(40, 0, 25); floor.receiveShadow = true; scene.add(floor);
  // стены/объекты по серверной геометрии столкновений
  const wt = mkTex(q.tex, th.wall, 1, 1), treeM = new T.MeshLambertMaterial({ color:0x13251a }), trunkM = new T.MeshLambertMaterial({ color:0x3a2a1c }), rockM = new T.MeshLambertMaterial({ color:0x4a4d52 });
  G.walls.forEach((w, i) => {
    const kind = wallKind(w, i), cx = (w[0] + w[2] / 2) / S, cz = (w[1] + w[3] / 2) / S, sx = w[2] / S, sz = w[3] / S, isSecret = G.secret && w[0] === G.secret[0] && w[1] === G.secret[1];
    if (kind === 'tree') {
      const g = new T.Group(), r = Math.max(sx, sz) * .78, h = 3.4 + rnd() * 1.6; const tr = new T.Mesh(sharedGeo('tk', () => new T.CylinderGeometry(.35, .5, 1, 7)), trunkM); tr.scale.y = h * .7; tr.position.y = h * .35; tr.castShadow = true; g.add(tr);
      for (let k = 0; k < 3; k++) { const c = new T.Mesh(sharedGeo('tc', () => new T.ConeGeometry(1, 1.8, 8)), treeM); c.scale.set(r * (1.5 - k * .32), 1, r * (1.5 - k * .32)); c.position.y = h * .6 + k * 1.15; c.castShadow = true; g.add(c); }
      g.position.set(cx, 0, cz); scene.add(g); return;
    }
    if (kind === 'rock') { const m = new T.Mesh(sharedGeo('rk', () => new T.DodecahedronGeometry(1, 0)), rockM); m.scale.set(sx * .62, 1.3, sz * .62); m.position.set(cx, .8, cz); m.rotation.y = rnd() * 6; m.castShadow = m.receiveShadow = true; scene.add(m); return; }
    if (kind === 'car') {
      const lenU = Math.max(sx, sz), widU = Math.min(sx, sz) * .92, g = new T.Group(), colr = [0x6a2a22, 0x2c4a58, 0x6b6a58, 0x3a3a3f][i % 4], m = c => new T.MeshLambertMaterial({ color:c });
      const add = (geo, mt, x, y, z) => { const o = new T.Mesh(geo, mt); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
      add(boxG(lenU, .8, widU), m(colr), 0, .75, 0); add(boxG(lenU * .5, .6, widU * .88), m(0x15181c), -lenU * .05, 1.35, 0); add(boxG(.1, .2, widU * .8), new T.MeshBasicMaterial({ color:0x554422 }), lenU * .5, .85, 0);
      for (const a of [-1, 1]) for (const b of [-1, 1]) { const wh = add(sharedGeo('wh', () => new T.CylinderGeometry(.38, .38, .3, 10)), m(0x101010), a * lenU * .32, .38, b * widU * .5); wh.rotation.x = Math.PI / 2; }
      g.position.set(cx, 0, cz); g.rotation.y = (sx >= sz ? 0 : Math.PI / 2) + (rnd() - .5) * .1; scene.add(g); return;
    }
    if (kind === 'pillar') { const m = new T.Mesh(sharedGeo('pl', () => new T.CylinderGeometry(.55, .6, 1, 10)), new T.MeshLambertMaterial({ color:0x6b6358 })); m.scale.y = th.wallH; m.position.set(cx, th.wallH / 2, cz); m.castShadow = m.receiveShadow = true; scene.add(m); return; }
    const hh = kind === 'border' ? th.wallH * 1.5 : kind === 'fence' ? th.wallH : th.wallH, tx = wt.clone(); tx.needsUpdate = true; tx.repeat.set(Math.max(sx, sz) / 4, hh / 4);
    const mesh = new T.Mesh(boxG(sx, hh, sz), new T.MeshLambertMaterial({ map:tx, color:kind === 'border' ? 0x777777 : 0xffffff })); mesh.position.set(cx, hh / 2, cz); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh);
    if (kind === 'fence') for (let k = 0; k <= Math.max(sx, sz); k += 2) { const p = new T.Mesh(boxG(.25, hh * 1.2, .25), new T.MeshLambertMaterial({ color:0x2f2214 })); p.position.set(sx > sz ? w[0] / S + k : cx, hh * .6, sx > sz ? cz : w[1] / S + k); scene.add(p); }
    if (isSecret) { secret = mesh; const gl = new T.Mesh(boxG(sx + .3, .08, sz + .3), new T.MeshBasicMaterial({ color:0x33ff88, transparent:true, opacity:.5 })); gl.position.set(cx, .06, cz); gl.visible = false; scene.add(gl); secretGlow = gl;
      const mk = new T.Mesh(boxG(sx > sz ? sx * .6 : .06, .14, sx > sz ? .06 : sz * .6), new T.MeshBasicMaterial({ color:0x2a6a44 })); mk.position.set(cx, hh * .55, cz); scene.add(mk); }
    walls.push(mesh);
  });
  // фоновый лес за границей (instanced)
  if (map === 'forest') {
    const n = q.trees, tg = sharedGeo('bt', () => new T.ConeGeometry(1, 1, 7)), tm = new T.InstancedMesh(tg, treeM, n), tk = new T.InstancedMesh(sharedGeo('btk', () => new T.CylinderGeometry(.3, .4, 1, 6)), trunkM, n);
    for (let i = 0; i < n; i++) { let x, z; do { x = rnd() * 130 - 25; z = rnd() * 100 - 25; } while (x > -1.5 && x < 81.5 && z > -1.5 && z < 51.5);
      const s = 2.2 + rnd() * 2.4; dummy.position.set(x, s * 1.9, z); dummy.scale.set(s, s * 3.8, s); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); tm.setMatrixAt(i, dummy.matrix);
      dummy.position.set(x, s * .5, z); dummy.scale.set(s * .6, s, s * .6); dummy.updateMatrix(); tk.setMatrixAt(i, dummy.matrix); }
    tm.instanceMatrix.needsUpdate = tk.instanceMatrix.needsUpdate = true; scene.add(tm); scene.add(tk);
  }
  // база мафии: красный пол, ограда, табличка
  const b = G.base, bx = (b[0] + b[2] / 2) / S, bz = (b[1] + b[3] / 2) / S;
  const bf = new T.Mesh(new T.PlaneGeometry(b[2] / S, b[3] / S), new T.MeshBasicMaterial({ color:0x6a1018, transparent:true, opacity:.4 })); bf.rotation.x = -Math.PI / 2; bf.position.set(bx, .03, bz); scene.add(bf);
  const pm = new T.MeshLambertMaterial({ color:0x2a1014 });
  for (let k = 0; k <= b[2] / S; k += 1.6) for (const zz of [b[1] / S, (b[1] + b[3]) / S]) { const p = new T.Mesh(sharedGeo('post', () => new T.CylinderGeometry(.08, .08, 1.6, 5)), pm); p.position.set(b[0] / S + k, .8, zz); scene.add(p); }
  const sign = label('БАЗА МАФИИ', '#ff5a5a'); sign.position.set(bx, 3.4, bz); sign.scale.set(6, 1.5, 1); scene.add(sign);
  const rl = new T.Mesh(sharedGeo('sp', () => new T.SphereGeometry(.2, 8, 6)), new T.MeshBasicMaterial({ color:0xff2222 })); rl.position.set(bx, 3.0, bz); scene.add(rl); base = rl;
  // клетка для пленных
  const jx = G.jail[0] / S, jz = G.jail[1] / S, bm = new T.MeshLambertMaterial({ color:0x20242a });
  for (let k = 0; k < 14; k++) { const a = k / 14 * TAU, p = new T.Mesh(sharedGeo('bar', () => new T.CylinderGeometry(.07, .07, 3, 5)), bm); p.position.set(jx + Math.cos(a) * 2.5, 1.5, jz + Math.sin(a) * 2.5); scene.add(p); }
  const ring = new T.Mesh(sharedGeo('jr', () => new T.TorusGeometry(2.5, .08, 5, 20)), bm); ring.rotation.x = Math.PI / 2; ring.position.set(jx, 3, jz); scene.add(ring);
  // лужи крови, бумаги, мусор на полу
  const bt = mkTex(128, (g, s) => { g.fillStyle = 'rgba(0,0,0,0)'; g.clearRect(0, 0, s, s); for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(' + (90 + rnd() * 50 | 0) + ',5,8,' + (.35 + rnd() * .4) + ')'; g.beginPath(); g.arc(s / 2 + (rnd() - .5) * s * .6, s / 2 + (rnd() - .5) * s * .6, 3 + rnd() * s * .12, 0, TAU); g.fill(); } }, 1, 1);
  const stainM = new T.MeshBasicMaterial({ map:bt, transparent:true, depthWrite:false });
  for (let i = 0; i < (map === 'forest' ? 6 : 14); i++) { const m = new T.Mesh(sharedGeo('pl1', () => new T.PlaneGeometry(1, 1)), stainM); const sc = 1.2 + rnd() * 2.2; m.scale.set(sc, sc, 1); m.rotation.set(-Math.PI / 2, 0, rnd() * 6); m.position.set(rnd() * 80, .02 + i * .0005, rnd() * 50); scene.add(m); }
  const paperM = new T.MeshLambertMaterial({ color:0xcfcab8 });
  for (let i = 0; i < 22; i++) { const m = new T.Mesh(boxG(.5, .02, .35), paperM); m.position.set(rnd() * 80, .03, rnd() * 50); m.rotation.y = rnd() * 6; scene.add(m); }
  // лампы (мигающие); реальные источники света — только первые N по качеству
  th.lamps.forEach((p, i) => {
    const x = p[0] / S, z = p[1] / S, hang = map !== 'forest', y = hang ? 3.6 : 3.4, g = new T.Group();
    const bulb = new T.Mesh(sharedGeo('bulb', () => new T.SphereGeometry(.18, 8, 6)), new T.MeshBasicMaterial({ color:th.lamp }));
    if (hang) { const cord = new T.Mesh(sharedGeo('cord', () => new T.CylinderGeometry(.02, .02, 1.2, 4)), pm); cord.position.set(x, y + .6, z); g.add(cord); const sh = new T.Mesh(sharedGeo('shade', () => new T.ConeGeometry(.45, .3, 10)), new T.MeshLambertMaterial({ color:0x333333 })); sh.position.set(x, y + .12, z); g.add(sh); }
    else { const pole = new T.Mesh(sharedGeo('pole', () => new T.CylinderGeometry(.07, .09, 3.4, 6)), pm); pole.position.set(x, 1.7, z); g.add(pole); }
    bulb.position.set(x, y, z); g.add(bulb); scene.add(g);
    const L = i < q.lights ? new T.PointLight(th.lamp, th.lampI, 17, 1.6) : null; if (L) { L.position.set(x, y - .2, z); scene.add(L); }
    lamps.push({ bulb, L, ph:rnd() * 100, broken:i % 4 === 3, base:th.lampI });
  });
  // погода и частицы
  if (th.rain && q.rain) {
    const n = q.rain; rainBase = new Float32Array(n * 3); for (let i = 0; i < n; i++) { rainBase[i * 3] = (rnd() - .5) * 56; rainBase[i * 3 + 1] = rnd() * 20; rainBase[i * 3 + 2] = (rnd() - .5) * 56; }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 6), 3));
    rain = new T.LineSegments(geo, new T.LineBasicMaterial({ color:0x8ea0c0, transparent:true, opacity:.35 })); rain.frustumCulled = false; scene.add(rain);
  }
  if (!th.rain && q.dust) {
    const n = q.dust; dustBase = new Float32Array(n * 3); for (let i = 0; i < n; i++) { dustBase[i * 3] = (rnd() - .5) * 40; dustBase[i * 3 + 1] = rnd() * 6; dustBase[i * 3 + 2] = (rnd() - .5) * 40; }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3));
    dust = new T.Points(geo, new T.PointsMaterial({ color:th.steam ? 0x997755 : 0xaab5b0, size:.13, transparent:true, opacity:.4 })); dust.frustumCulled = false; scene.add(dust);
  }
  light = { next:6 + rnd() * 10, t:0 }; firstSnap = true; last = 0;
}
function resize() {
  if (!renderer) return; renderer.setSize(innerWidth, innerHeight, false); if (camera) { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
}
const clearCharsOf = n => { const E = chars[n]; if (!E) return; scene.remove(E.P.g); E.P.mats.forEach(m => m.dispose()); if (E.tag) { E.tag.material.map.dispose(); E.tag.material.dispose(); } delete chars[n]; };

// ======================= КАДР =======================
const FXC = { runner:[0xffcc33, 3], medic:[0x55ff99, 4.5], ninja:[0x9966ff, 3], engineer:[0x33ccff, 5], spy:[0xff44ff, 6], defender:[0x66ccff, 8], ghost:[0xccddff, 3], tracker:[0xff8833, 6], titan:[0xff3322, 7.5] };
R3.fx = function (m) {
  if (!scene) return; const c = FXC[m.cls] || [0xffffff, 3], mt = new T.MeshBasicMaterial({ color:c[0], transparent:true, opacity:.8, side:T.DoubleSide, depthWrite:false });
  const r = new T.Mesh(sharedGeo('ring', () => new T.RingGeometry(.9, 1, 40)), mt); r.rotation.x = -Math.PI / 2; r.position.set(m.x / S, .08, m.y / S); scene.add(r);
  fxs.push({ r, t:0, max:c[1] }); const E = chars[m.who]; if (E) E.cast = .55;
  if (m.cls === 'titan') AU.burst(.5, 120, 'lowpass', .7);
};
R3.mv = function (st, fw) { const fx = Math.sin(CAM.yaw), fz = Math.cos(CAM.yaw); return [fx * fw - fz * st, fz * fw + fx * st]; };
R3.jump = function () { const E = Object.values(chars).find(e => e.me); if (E && E.jump <= 0 && E.st === 'free') E.jump = .6; };   // косметический прыжок (на сервер не влияет)

R3.draw = function (snap, ent, meP, dt, t) {
  if (!scene) return; const now = t, me = meP; let meE = null, close = 0, seen = {};
  for (const p of snap.p) {
    const e = ent[p.n]; if (!e) continue; seen[p.n] = 1; let E = chars[p.n];
    if (!E || E.cls !== p.c || E.role !== p.r) {
      if (E) clearCharsOf(p.n);
      const P = person({ name:p.n, cls:p.c, role:p.r }), tag = label((typeof EM !== 'undefined' && EM[p.c] ? EM[p.c] + ' ' : '') + p.n, p.me ? '#6cf' : p.r === 'm' ? '#f66' : '#7e7');
      tag.position.set(0, 3.0, 0); P.g.add(tag); scene.add(P.g);
      E = chars[p.n] = { P, tag, cls:p.c, role:p.r, ph:0, yaw:Math.PI / 2 - (p.f || 0), lx:e.x / S, lz:e.y / S, spd:0, cast:0, jump:0, seed:hsh(p.n) % 100, stepN:0, st:'free', alpha:1, me:!!p.me };
      P.mats.forEach(mt => mt.userData.base = mt.opacity);
    }
    E.me = !!p.me; E.st = p.st; E.fx = p.fx; E.vis = true; E.P.g.visible = true;
    const x = e.x / S, z = e.y / S, sp = Math.hypot(x - E.lx, z - E.lz) / Math.max(dt, .001); E.lx = x; E.lz = z; E.spd += (cl(sp, 0, 30) - E.spd) * cl(dt * 10, 0, 1);
    const moving = E.spd > 1.2; E.moving = moving; if (moving) E.ph += dt * E.spd * 1.15;
    if (moving && p.st === 'free') E.yaw += angDiff(Math.PI / 2 - p.f, E.yaw) * cl(dt * 12, 0, 1);
    E.cast = Math.max(0, E.cast - dt); E.jump = Math.max(0, E.jump - dt);
    E.P.g.position.set(x, 0, z); E.P.root.rotation.y = E.yaw;
    const carr = p.r === 'm' && snap.p.some(v => v.st === 'carried');
    pose(E.P, { ph:E.ph, amp:cl(E.spd / 6, 0, 1), run:E.spd > 10.5, state:p.st, t:now, cast:E.cast, jump:E.jump, carrying:carr, seed:E.seed, stun:!!(p.fx & 8),
      rescue:p.me && snap.rescue > 0 });
    if (E.jump > 0) E.P.g.position.y = Math.sin((1 - E.jump / .6) * Math.PI) * 1.3;
    if (p.st === 'carried') { const m2 = snap.p.find(v => v.r === 'm' && ent[v.n]); const ce = m2 && chars[m2.n]; if (ce) E.yaw = ce.yaw + Math.PI / 2; }
    E.P.star.visible = !!(p.fx & 8); E.P.star.rotation.y = now * 5; E.P.bubble.visible = !!(p.fx & 4); if (p.fx & 4) E.P.bubble.scale.setScalar(1 + Math.sin(now * 6) * .04);
    const inv = (p.fx & 2) ? .22 : 1; if (E.alpha !== inv) { E.alpha = inv; E.P.mats.forEach(mt => { mt.transparent = inv < 1; mt.opacity = inv; mt.needsUpdate = true; }); }
    const sn = Math.floor(E.ph / Math.PI);
    if (moving && sn !== E.stepN && p.st === 'free') { E.stepN = sn; const d = me && ent[me.n] ? Math.hypot(e.x - ent[me.n].x, e.y - ent[me.n].y) / S : 0; if (p.me) AU.step(.1); else if (d < 13) AU.step(.12 * (1 - d / 13)); }
    if (p.me) { meE = E; } if (p.st === 'jailed') E.P.g.position.y = 0;
    E.tag.position.y = p.st === 'jailed' ? 2.2 : 3.0 + (E.P.root.scale.x > 1.3 ? .6 : 0);
  }
  for (const n in chars) if (!seen[n]) { chars[n].P.g.visible = false; }       // невидимые противники не приходят в snap
  // камера от третьего лица
  if (meE) {
    const px = meE.P.g.position.x, pz = meE.P.g.position.z;
    if (firstSnap) { firstSnap = false; CAM.x = px; CAM.z = pz; CAM.yaw = Math.atan2(40 - px, 25 - pz); }
    const k = cl(dt * 9, 0, 1); CAM.x += (px - CAM.x) * k; CAM.z += (pz - CAM.z) * k;
    const f = Math.sin(CAM.yaw), fz = Math.cos(CAM.yaw), cp = Math.cos(CAM.pitch), sp = Math.sin(CAM.pitch), ty = 1.7 + (meE.P.g.position.y || 0) * .5;
    for (const v of snap.p) if (v.r === 'm' && !v.me && me && me.r === 's' && ent[v.n] && ent[me.n]) close = Math.max(close, cl(1 - (Math.hypot(ent[v.n].x - ent[me.n].x, ent[v.n].y - ent[me.n].y) / S - 3) / 11, 0, 1));
    const shake = close * .06 * Math.sin(now * 40);
    camera.position.set(CAM.x - f * CAM.dist * cp + shake, ty + CAM.dist * sp, CAM.z - fz * CAM.dist * cp); camera.lookAt(CAM.x, ty, CAM.z);
    moon.position.set(CAM.x + 18, 40, CAM.z + 10); moon.target.position.set(CAM.x, 0, CAM.z);
    flash.position.set(CAM.x, 2.2, CAM.z); flash.target.position.set(CAM.x + f * 9, .3, CAM.z + fz * 9);
    if (rain) { const a = rain.geometry.attributes.position.array, n = rainBase.length / 3; for (let i = 0; i < n; i++) { rainBase[i * 3 + 1] -= 24 * dt; if (rainBase[i * 3 + 1] < 0) rainBase[i * 3 + 1] += 20;
      const x = CAM.x + rainBase[i * 3], y = rainBase[i * 3 + 1], z = CAM.z + rainBase[i * 3 + 2]; a[i * 6] = x; a[i * 6 + 1] = y; a[i * 6 + 2] = z; a[i * 6 + 3] = x + .06; a[i * 6 + 4] = y - .7; a[i * 6 + 5] = z; } rain.geometry.attributes.position.needsUpdate = true; }
    if (dust) { const a = dust.geometry.attributes.position.array, n = dustBase.length / 3; for (let i = 0; i < n; i++) { dustBase[i * 3 + 1] += (th.steam ? .6 : .05) * dt; if (dustBase[i * 3 + 1] > 6) dustBase[i * 3 + 1] = 0;
      a[i * 3] = CAM.x + dustBase[i * 3] + Math.sin(now * .3 + i) * .6; a[i * 3 + 1] = dustBase[i * 3 + 1]; a[i * 3 + 2] = CAM.z + dustBase[i * 3 + 2]; } dust.geometry.attributes.position.needsUpdate = true; }
  }
  // мигающий свет: сильнее, когда рядом мафия
  for (const l of lamps) {
    const s = Math.sin(now * 3 + l.ph) * Math.sin(now * 7.3 + l.ph * 2), off = l.broken ? (s > .15) : (s > .9 - close * .35), v = off ? .05 : (.88 + .12 * Math.sin(now * 20 + l.ph));
    if (l.L) l.L.intensity = l.base * v; l.bulb.material.color.setHex(off ? 0x222018 : th.lamp);
  }
  if (base) base.material.color.setHex(Math.sin(now * 4) > 0 ? 0xff2222 : 0x661111);
  // гроза
  if (th.storm) { light.next -= dt; if (light.next <= 0) { light.next = 9 + rnd() * 14; light.t = .35; setTimeout(() => AU.thunder(), 500 + Math.random() * 900); } }
  if (light.t > 0) { light.t -= dt; const on = (Math.floor(light.t * 14) % 2) === 1; amb.intensity = th.ai + (on ? 2.2 : 0); } else amb.intensity = th.ai;
  // тайный проход
  if (secret) { secret.visible = !snap.secret; if (secretGlow) { secretGlow.visible = !!snap.secret; secretGlow.material.opacity = .35 + Math.sin(now * 6) * .15; } }
  // эффекты способностей
  for (let i = fxs.length - 1; i >= 0; i--) { const f = fxs[i]; f.t += dt / .8; if (f.t >= 1) { scene.remove(f.r); f.r.material.dispose(); fxs.splice(i, 1); continue; } const s = .5 + f.t * f.max; f.r.scale.set(s, s, 1); f.r.material.opacity = (1 - f.t) * .8; }
  // маячки шпиона / следопыта
  const pl = snap.ping || []; while (pings.length < pl.length) { const m = new T.Mesh(sharedGeo('beam', () => new T.CylinderGeometry(.5, .5, 14, 10, 1, true)), new T.MeshBasicMaterial({ color:0xff44ff, transparent:true, opacity:.35, side:T.DoubleSide, depthWrite:false })); m.position.y = 7; scene.add(m); pings.push(m); }
  pings.forEach((m, i) => { const p = pl[i]; m.visible = !!p; if (p) { m.position.x = p.x / S; m.position.z = p.y / S; m.material.opacity = .25 + Math.sin(now * 6) * .12; } });
  const vg = document.getElementById('vig'); if (vg) vg.style.opacity = (close * .7).toFixed(2);
  AU.tick(dt, close);
  renderer.render(scene, camera);
};
R3.stop = function () { clearWorld(); G = null; };
R3.start = function (geom, map) { if (renderer) build(geom, map); };

// ======================= УПРАВЛЕНИЕ КАМЕРОЙ =======================
function initInput(el) {
  const rot = (dx, dy, k) => { CAM.yaw -= dx * k; CAM.pitch = cl(CAM.pitch + dy * k * .7, .25, 1.15); };
  el.addEventListener('click', () => { if (!touchDev && document.pointerLockElement !== el && el.requestPointerLock) el.requestPointerLock(); });
  document.addEventListener('mousemove', e => { if (document.pointerLockElement === el || (e.buttons & 1 && e.target === el)) rot(e.movementX, e.movementY, .0035); });
  addEventListener('keydown', e => { if (e.key === 'Enter' && document.exitPointerLock) document.exitPointerLock(); });
  el.addEventListener('wheel', e => { CAM.dist = cl(CAM.dist + e.deltaY * .005, 4, 12); e.preventDefault(); }, { passive:false });
  const ts = {};
  el.addEventListener('touchstart', e => { for (const t of e.changedTouches) ts[t.identifier] = [t.clientX, t.clientY]; e.preventDefault(); }, { passive:false });
  el.addEventListener('touchmove', e => { for (const t of e.changedTouches) { const p = ts[t.identifier]; if (!p) continue; rot(t.clientX - p[0], t.clientY - p[1], .006); ts[t.identifier] = [t.clientX, t.clientY]; } e.preventDefault(); }, { passive:false });
  const end = e => { for (const t of e.changedTouches) delete ts[t.identifier]; }; el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
}

// ======================= 3D-ПРОСМОТР ПЕРСОНАЖА (меню / «Персонаж») =======================
const V = { r:null, s:null, c:null, P:null, key:'', on:false, rot:.5, drag:null, t0:0 };
R3.viewer = {
  start(canvas) {
    if (!V.r) {
      try { V.r = new T.WebGLRenderer({ canvas, antialias:true, alpha:true }); } catch (e) { return; }
      V.s = new T.Scene(); V.c = new T.PerspectiveCamera(34, 1, .1, 50); V.c.position.set(0, 1.7, 6.2); V.c.lookAt(0, 1.2, 0);
      V.s.add(new T.AmbientLight(0x6a7488, .9)); const key = new T.DirectionalLight(0xffe3c0, 1.1); key.position.set(3, 5, 4); V.s.add(key);
      const rim = new T.DirectionalLight(0xff3a3a, .9); rim.position.set(-4, 3, -3); V.s.add(rim);
      const disc = new T.Mesh(new T.CylinderGeometry(1.4, 1.5, .1, 28), new T.MeshLambertMaterial({ color:0x1a1a22 })); disc.position.y = -.05; V.s.add(disc);
      canvas.addEventListener('pointerdown', e => { V.drag = e.clientX; try { canvas.setPointerCapture(e.pointerId); } catch (x) {} });
      canvas.addEventListener('pointermove', e => { if (V.drag != null) { V.rot += (e.clientX - V.drag) * .012; V.drag = e.clientX; } });
      canvas.addEventListener('pointerup', () => V.drag = null); canvas.style.touchAction = 'none';
    }
    V.on = true; if (!V.raf) { V.t0 = performance.now(); V.raf = requestAnimationFrame(V.loop); }
  },
  stop() { V.on = false; },
  set(cls, role, name) {
    if (!V.r) return; const key = cls + '|' + role + '|' + name; if (key === V.key) return; V.key = key;
    if (V.P) { V.s.remove(V.P.g); V.P.mats.forEach(m => m.dispose()); }
    V.P = person({ name, cls, role }); V.s.add(V.P.g); V.P.g.scale.setScalar(1.25);
  }
};
V.loop = function () {
  V.raf = 0; if (!V.on || !V.r) return; V.raf = requestAnimationFrame(V.loop);
  const c = V.r.domElement, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return;
  if (c.width !== Math.round(w * Math.min(devicePixelRatio, 2)) || c.height !== Math.round(h * Math.min(devicePixelRatio, 2))) { V.r.setPixelRatio(Math.min(devicePixelRatio, 2)); V.r.setSize(w, h, false); V.c.aspect = w / h; V.c.updateProjectionMatrix(); }
  const t = (performance.now() - V.t0) / 1000;
  if (V.P) { if (V.drag == null) V.rot += .006; V.P.g.rotation.y = V.rot; pose(V.P, { ph:0, amp:0, run:false, state:'free', t, cast:0, jump:0, seed:3 }); }
  V.r.render(V.s, V.c);
};

// ======================= ИНИЦИАЛИЗАЦИЯ =======================
try {
  const cv = $$('gl'); if (!cv) throw 0; const q0 = quality();
  renderer = new T.WebGLRenderer({ canvas:cv, antialias:q0.aa, powerPreference:'high-performance' });
  if (!renderer.getContext || !renderer.getContext()) throw 0;
  initInput(cv); addEventListener('resize', resize); R3.ok = true; R3.resize = resize; document.body.classList.add('r3');
} catch (e) { R3.ok = false; console.warn('3D недоступно, включён 2D-режим'); }
})();
