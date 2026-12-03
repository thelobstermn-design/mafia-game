// Авторитетный сервер: комнаты, экономика, магазин, игровая логика.
// Клиент шлёт только намерения (ввод, покупка, способность); деньги начисляет только сервер.
// Протокол (JSON): c->s: hello{token,name} shop_buy{id} select{id} room_create{priv,map} room_join{code}
//   room_list room_leave ready{v} chat{t} input{dx,dy,run,e} ability{} rematch{}
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, DB = path.join(__dirname, 'players.json');

// ---------- Классы ----------
const CLASSES = {
  runner:  { role:'s', name:'Бегун',    price:0,   speed:1.0,  cd:20, desc:'Рывок: скорость x1.7 на 3 с' },
  medic:   { role:'s', name:'Медик',    price:300, speed:1.0,  cd:40, desc:'Освобождает ближайшего пленного' },
  ninja:   { role:'s', name:'Ниндзя',   price:500, speed:1.0,  cd:30, desc:'Невидимость на 4 с' },
  engineer:{ role:'s', name:'Инженер',  price:600, speed:1.0,  cd:35, desc:'Открывает тайный проход на 15 с' },
  spy:     { role:'s', name:'Шпион',    price:700, speed:1.0,  cd:25, desc:'Показывает мафию на 3 с' },
  defender:{ role:'s', name:'Защитник', price:800, speed:0.95, cd:35, desc:'Щит себе и союзникам рядом на 5 с' },
  hunter:  { role:'m', name:'Охотник',  price:0,   speed:1.0,  cd:0,  desc:'Стандартная мафия' },
  ghost:   { role:'m', name:'Призрак',  price:900, speed:0.95, cd:35, desc:'Невидимость на 4 с' },
  fast:    { role:'m', name:'Скоростной',price:1000,speed:1.12, cd:0,  desc:'Быстрее, но ловит ближе' },
  tracker: { role:'m', name:'Следопыт', price:1100,speed:1.0,  cd:30, desc:'Показывает выживших на 3 с' },
  titan:   { role:'m', name:'Титан',    price:1500,speed:0.82, cd:30, desc:'Удар: оглушает выживших рядом на 2 с' }
};
const BASE_SPEED = 170, RUN_MULT = 1.5, R = 14, CATCH = 34, TICK = 30, SEND_EVERY = 2;
const ROUND_TIME = 180, MIN_PLAYERS = 2, MAX_PLAYERS = 8;

// ---------- Карты (1600x1000) ----------
const border = [[0,-20,1600,20],[0,1000,1600,20],[-20,0,20,1000],[1600,0,20,1000]];
const MAPS = {
  hospital: { name:'Заброшенная больница', base:[60,60,220,180], jail:[170,150],
    spawns:[[1400,880],[1500,800],[1300,900],[1450,700],[1200,850],[1500,900],[1350,780]],
    walls:[...border,[320,0,20,300],[320,380,20,300],[0,300,260,20],[500,200,400,20],[500,200,20,300],[700,400,400,20],[1000,100,20,320],
      [1100,100,300,20],[600,650,500,20],[900,650,20,350],[1200,500,20,300],[1200,500,300,20],[400,800,300,20],[200,600,20,300]],
    secret:[320,300,20,80] },
  forest: { name:'Тёмный лес', base:[1340,60,200,200], jail:[1440,160],
    spawns:[[100,900],[200,850],[100,700],[300,920],[180,780],[60,820],[260,700]],
    walls:[...border,[300,200,60,60],[500,400,80,80],[700,150,60,60],[900,500,100,60],[400,700,60,100],[1100,300,70,70],
      [1000,800,80,80],[650,600,60,60],[200,450,70,70],[1250,600,60,100],[850,250,40,140],[1150,900,100,40]],
    secret:[1260,260,80,20] },
  factory: { name:'Заброшенная фабрика', base:[700,380,200,200], jail:[800,480],
    spawns:[[100,100],[100,900],[1500,100],[1500,900],[100,500],[1500,500],[800,60]],
    walls:[...border,[300,0,20,350],[300,650,20,350],[1280,0,20,350],[1280,650,20,350],[500,200,250,20],[850,200,250,20],
      [500,780,250,20],[850,780,250,20],[500,200,20,150],[1080,200,20,150],[500,650,20,150],[1080,650,20,150],[700,340,20,20]],
    secret:[300,350,20,300] }
};

// ---------- Хранилище ----------
let players = {}; try { players = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) {}
let saveT = null;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => fs.writeFile(DB, JSON.stringify(players), () => {}), 500); };
const lvl = xp => Math.floor(Math.sqrt(xp / 50)) + 1;
function profile(tok, name) {
  if (!players[tok]) players[tok] = { name, money:0, xp:0, owned:['runner','hunter'], sel:{ s:'runner', m:'hunter' },
    stats:{ wins:0, losses:0, rescues:0, catches:0, rounds:0 }, history:[] };
  if (name) players[tok].name = String(name).slice(0, 16);
  return players[tok];
}
const pub = p => ({ name:p.name, money:p.money, xp:p.xp, level:lvl(p.xp), owned:p.owned, sel:p.sel, stats:p.stats, history:p.history.slice(-20) });
function reward(p, amount, xp, why) {
  p.money += amount; p.xp += xp; p.history.push({ t:Date.now(), amount, why }); if (p.history.length > 100) p.history.shift(); save();
}

// ---------- Сеть ----------
const server = http.createServer((req, res) => {
  // index.html может лежать рядом с server.js или в папке public
  const f = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(p => fs.existsSync(p));
  if (!f) { res.writeHead(404); return res.end('index.html не найден'); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); fs.createReadStream(f).pipe(res);
});
const wss = new WebSocketServer({ server });
const clients = new Set(), rooms = {};
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const code = () => { let c; do c = Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms[c]); return c; };

wss.on('connection', ws => {
  ws.u = null; ws.room = null; ws.rl = { n:0, t:Date.now() };
  clients.add(ws);
  ws.on('message', raw => {
    const now = Date.now(); if (now - ws.rl.t > 1000) ws.rl = { n:0, t:now };
    if (++ws.rl.n > 120 || raw.length > 2000) return;       // защита от флуда
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws); });
});

function handle(ws, m) {
  if (m.type === 'hello') {
    if (typeof m.token !== 'string' || m.token.length < 16) return send(ws, { type:'error', msg:'bad token' });
    ws.tok = m.token; ws.u = profile(m.token, m.name || 'Игрок');
    for (const c of clients) if (c !== ws && c.tok === ws.tok) { leave(c); c.close(); clients.delete(c); } // одна сессия на аккаунт
    return send(ws, { type:'welcome', me:pub(ws.u), classes:CLASSES, maps:Object.fromEntries(Object.entries(MAPS).map(([k, v]) => [k, v.name])) });
  }
  if (!ws.u) return;
  const u = ws.u, r = ws.room && rooms[ws.room];
  switch (m.type) {
    case 'shop_buy': {
      const c = CLASSES[m.id];
      if (!c) return send(ws, { type:'error', msg:'Нет такого класса' });
      if (u.owned.includes(m.id)) return send(ws, { type:'error', msg:'Уже куплено' });
      if (u.money < c.price) return send(ws, { type:'error', msg:'Недостаточно денег' });
      u.money -= c.price; u.owned.push(m.id); u.history.push({ t:Date.now(), amount:-c.price, why:'Покупка: ' + c.name }); save();
      return send(ws, { type:'me', me:pub(u) });
    }
    case 'select': {
      const c = CLASSES[m.id];
      if (!c || !u.owned.includes(m.id) || (r && r.state !== 'lobby')) return;
      u.sel[c.role] = m.id; save(); send(ws, { type:'me', me:pub(u) }); return r && lobbyUpdate(r);
    }
    case 'room_list': return send(ws, { type:'rooms', list:Object.values(rooms).filter(x => !x.priv && x.state === 'lobby')
      .map(x => ({ code:x.code, map:MAPS[x.map].name, n:x.players.size })) });
    case 'room_create': {
      if (r) return;
      const id = code(), map = MAPS[m.map] ? m.map : 'hospital';
      rooms[id] = { code:id, priv:!!m.priv, map, state:'lobby', players:new Map(), host:ws, timer:null, countdown:null, chat:[] };
      return join(ws, rooms[id]);
    }
    case 'room_join': {
      const t = rooms[String(m.code || '').toUpperCase()];
      if (!t || r) return send(ws, { type:'error', msg:'Комната не найдена' });
      if (t.state !== 'lobby') return send(ws, { type:'error', msg:'Матч уже идёт' });
      if (t.players.size >= MAX_PLAYERS) return send(ws, { type:'error', msg:'Комната заполнена' });
      return join(ws, t);
    }
    case 'room_leave': return leave(ws);
    case 'ready': if (r && r.state === 'lobby') { r.players.get(ws).ready = !!m.v; lobbyUpdate(r); checkStart(r); } return;
    case 'chat': if (r && typeof m.t === 'string') {
      const t = m.t.trim().slice(0, 120); if (t) broadcast(r, { type:'chat', from:u.name, t }); } return;
    case 'input': if (r && r.state === 'play') {
      const p = r.players.get(ws), l = Math.hypot(+m.dx || 0, +m.dy || 0) || 1;
      p.in = { dx:Math.max(-1, Math.min(1, +m.dx || 0)) / Math.max(1, l), dy:Math.max(-1, Math.min(1, +m.dy || 0)) / Math.max(1, l), run:!!m.run, e:!!m.e }; } return;
    case 'ability': if (r && r.state === 'play') useAbility(r, r.players.get(ws)); return;
    case 'rematch': if (r && r.state === 'end' && r.host === ws) toLobby(r); return;
  }
}

function join(ws, r) {
  ws.room = r.code; r.players.set(ws, { ws, ready:false, x:0, y:0, st:'free', in:{ dx:0, dy:0, run:false, e:false }, t:{}, cdUntil:0, role:'s', cls:'runner', rescue:0, stat:{ rescues:0, catches:0 } });
  send(ws, { type:'room', code:r.code, priv:r.priv, map:r.map, host:r.host === ws });
  lobbyUpdate(r);
}
function leave(ws) {
  const r = ws.room && rooms[ws.room]; if (!r) return;
  const p = r.players.get(ws); r.players.delete(ws); ws.room = null; send(ws, { type:'left' });
  if (!r.players.size) { clearInterval(r.timer); clearTimeout(r.countdown); delete rooms[r.code]; return; }
  if (r.host === ws) r.host = r.players.keys().next().value;
  if (r.state === 'play') { if (p && p.cap) { /* мафия ушла — освободить пленных */ } endCheck(r, true); }
  else lobbyUpdate(r);
}
const broadcast = (r, o) => { for (const ws of r.players.keys()) send(ws, o); };
function lobbyUpdate(r) {
  broadcast(r, { type:'lobby', code:r.code, map:r.map, state:r.state, players:[...r.players].map(([ws, p]) =>
    ({ name:ws.u.name, level:lvl(ws.u.xp), ready:p.ready, host:ws === r.host, cls:[ws.u.sel.s, ws.u.sel.m] })) });
}
function checkStart(r) {
  clearTimeout(r.countdown);
  if (r.players.size >= MIN_PLAYERS && [...r.players.values()].every(p => p.ready)) {
    broadcast(r, { type:'countdown', s:5 }); r.countdown = setTimeout(() => startRound(r), 5000);
  }
}

// ---------- Раунд ----------
function startRound(r) {
  if (r.players.size < MIN_PLAYERS) return;
  const mp = MAPS[r.map], list = [...r.players.values()], mafia = list[Math.floor(Math.random() * list.length)];
  list.forEach((p, i) => {
    const m = p === mafia; p.role = m ? 'm' : 's'; p.cls = p.ws.u.sel[p.role]; p.st = 'free'; p.t = {}; p.cdUntil = 0; p.rescue = 0; p.carry = null; p.stat = { rescues:0, catches:0 };
    const sp = m ? [mp.base[0] + mp.base[2] / 2, mp.base[1] + mp.base[3] + 30] : mp.spawns[i % mp.spawns.length];
    p.x = sp[0]; p.y = sp[1];
  });
  Object.assign(r, { state:'play', time:ROUND_TIME, secretUntil:0, tick:0 });
  broadcast(r, { type:'start', map:r.map, geom:{ walls:mp.walls, base:mp.base, jail:mp.jail, secret:mp.secret }, time:ROUND_TIME });
  r.timer = setInterval(() => step(r), 1000 / TICK);
}
function walls(r) { const mp = MAPS[r.map]; return Date.now() < r.secretUntil ? mp.walls.filter(w => w !== mp.secret) : mp.walls; }
function collide(p, W) {
  for (const [x, y, w, h] of W) {
    const cx = Math.max(x, Math.min(p.x, x + w)), cy = Math.max(y, Math.min(p.y, y + h)), dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
    if (d < R) { if (d > 0.001) { p.x += dx / d * (R - d); p.y += dy / d * (R - d); } else p.y -= R; }
  }
}
function step(r) {
  const dt = 1 / TICK, now = Date.now(), W = walls(r), mp = MAPS[r.map], ps = [...r.players.values()];
  r.time -= dt; r.tick++;
  const mafia = ps.find(p => p.role === 'm');
  for (const p of ps) {
    if (p.st !== 'free') continue;
    const c = CLASSES[p.cls];
    if ((p.t.stun || 0) > now) continue;
    let sp = BASE_SPEED * c.speed * (p.in.run ? RUN_MULT : 1) * ((p.t.boost || 0) > now ? 1.7 : 1);
    p.x += p.in.dx * sp * dt; p.y += p.in.dy * sp * dt;
    if (p.in.dx || p.in.dy) p.face = Math.atan2(p.in.dy, p.in.dx);
    collide(p, W);
  }
  if (mafia) {
    const catchR = mafia.cls === 'fast' ? CATCH - 8 : mafia.cls === 'titan' ? CATCH + 12 : CATCH;
    if (mafia.carry && mafia.carry.st === 'carried') {
      mafia.carry.x = mafia.x; mafia.carry.y = mafia.y - 6;
      const b = mp.base;
      if (mafia.x > b[0] && mafia.x < b[0] + b[2] && mafia.y > b[1] && mafia.y < b[1] + b[3]) {
        const v = mafia.carry; v.st = 'jailed'; v.x = mp.jail[0] + (Math.random() * 60 - 30); v.y = mp.jail[1] + (Math.random() * 60 - 30);
        mafia.carry = null; broadcast(r, { type:'event', t:v.ws.u.name + ' в плену!' }); endCheck(r);
      }
    } else if (!mafia.carry && mafia.st === 'free' && (mafia.t.stun || 0) < now) {
      for (const v of ps) if (v.role === 's' && v.st === 'free' && (v.t.shield || 0) < now && Math.hypot(v.x - mafia.x, v.y - mafia.y) < catchR + R) {
        v.st = 'carried'; mafia.carry = v; mafia.stat.catches++; broadcast(r, { type:'event', t:v.ws.u.name + ' пойман!' }); break;
      }
    }
  }
  // спасение: удерживать E рядом с пленным 2 секунды
  for (const s of ps) {
    if (s.role !== 's' || s.st !== 'free') continue;
    const cap = s.in.e && ps.find(v => v.st === 'jailed' && Math.hypot(v.x - s.x, v.y - s.y) < 50);
    if (cap) { s.rescue += dt; if (s.rescue >= 2) { free(r, cap, s); s.rescue = 0; } } else s.rescue = 0;
  }
  if (r.time <= 0) return finish(r, 's');
  if (r.tick % SEND_EVERY === 0) snapshot(r, ps, mafia, now);
}
function free(r, v, by) {
  v.st = 'free'; v.x = MAPS[r.map].base[0] + MAPS[r.map].base[2] + 30; v.y = MAPS[r.map].jail[1]; by.stat.rescues++;
  v.t.shield = Date.now() + 2500; broadcast(r, { type:'event', t:by.ws.u.name + ' спас ' + v.ws.u.name + '!' });
}
function snapshot(r, ps, mafia, now) {
  for (const ws of r.players.keys()) {
    const me = r.players.get(ws), out = [];
    for (const p of ps) {
      const inv = (p.t.invis || 0) > now && p !== me;
      if (inv && me.role !== p.role) continue;                       // невидим для противников
      out.push({ n:p.ws.u.name, x:Math.round(p.x), y:Math.round(p.y), f:p.face || 0, st:p.st, r:p.role, c:p.cls,
        fx:((p.t.boost || 0) > now ? 1 : 0) | (inv ? 2 : 0) | ((p.t.shield || 0) > now ? 4 : 0) | ((p.t.stun || 0) > now ? 8 : 0), me:p === me ? 1 : 0 });
    }
    const left = ps.filter(p => p.role === 's' && p.st !== 'jailed').length;
    send(ws, { type:'snap', time:Math.ceil(r.time), left, cd:Math.max(0, Math.ceil((me.cdUntil - now) / 1000)), p:out,
      ping:me.ping && me.ping.until > now ? me.ping.list() : null, secret:now < r.secretUntil, rescue:+(me.rescue / 2).toFixed(2) });
  }
}
function useAbility(r, p) {
  const now = Date.now(), c = CLASSES[p.cls], ps = [...r.players.values()];
  if (!c.cd || now < p.cdUntil || p.st !== 'free') return;
  const near = (a, d) => ps.filter(v => Math.hypot(v.x - a.x, v.y - a.y) < d);
  switch (p.cls) {
    case 'runner': p.t.boost = now + 3000; break;
    case 'ninja': case 'ghost': p.t.invis = now + 4000; break;
    case 'defender': near(p, 160).filter(v => v.role === 's' && v.st === 'free').forEach(v => v.t.shield = now + 5000); break;
    case 'medic': { const v = near(p, 90).find(v => v.st === 'jailed'); if (!v) return; free(r, v, p); break; }
    case 'engineer': r.secretUntil = now + 15000; break;
    case 'spy': p.ping = { until:now + 3000, list:() => ps.filter(v => v.role === 'm').map(v => ({ x:Math.round(v.x), y:Math.round(v.y) })) }; break;
    case 'tracker': p.ping = { until:now + 3000, list:() => ps.filter(v => v.role === 's' && v.st === 'free').map(v => ({ x:Math.round(v.x), y:Math.round(v.y) })) }; break;
    case 'titan': near(p, 150).filter(v => v.role === 's' && v.st === 'free').forEach(v => v.t.stun = now + 2000); break;
    default: return;
  }
  p.cdUntil = now + c.cd * 1000;
  broadcast(r, { type:'fx', who:p.ws.u.name, cls:p.cls, x:Math.round(p.x), y:Math.round(p.y) });
}
function endCheck(r, force) {
  const ps = [...r.players.values()], surv = ps.filter(p => p.role === 's'), mafia = ps.find(p => p.role === 'm');
  if (!mafia) return finish(r, 's');                                  // мафия вышла
  if (!surv.length) return finish(r, 'm');                            // выжившие вышли
  if (surv.every(p => p.st === 'jailed')) finish(r, 'm');
}
function finish(r, winner) {
  if (r.state !== 'play') return;
  clearInterval(r.timer); r.state = 'end';
  const res = [];
  for (const [ws, p] of r.players) {
    const win = p.role === winner, u = ws.u; let money = 20, xp = 20; const parts = ['участие 20'];
    if (win) { money += 100; xp += 60; parts.push('победа 100'); }
    if (p.stat.rescues) { money += p.stat.rescues * 30; xp += p.stat.rescues * 25; parts.push('спасения ' + p.stat.rescues * 30); }
    if (p.stat.catches) { money += p.stat.catches * 25; xp += p.stat.catches * 20; parts.push('захваты ' + p.stat.catches * 25); }
    if (p.role === 's' && p.st !== 'jailed' && winner === 's') { money += 50; parts.push('выжил 50'); }
    reward(u, money, xp, 'Раунд: ' + parts.join(', '));
    u.stats.rounds++; win ? u.stats.wins++ : u.stats.losses++; u.stats.rescues += p.stat.rescues; u.stats.catches += p.stat.catches; save();
    res.push({ ws, out:{ type:'end', winner, win, money, xp, parts, me:pub(u) } });
  }
  res.forEach(x => send(x.ws, x.out));
}
function toLobby(r) {
  r.state = 'lobby'; r.players.forEach(p => p.ready = false);
  broadcast(r, { type:'room', code:r.code, priv:r.priv, map:r.map, host:false }); send(r.host, { type:'room', code:r.code, priv:r.priv, map:r.map, host:true });
  lobbyUpdate(r);
}
server.listen(PORT, () => console.log('Сервер запущен: http://localhost:' + PORT));
