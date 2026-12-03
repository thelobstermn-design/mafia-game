// Авторитетный сервер: комнаты, боты, экономика, магазин, квесты, админ-панель, игровая логика.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || __dirname;
const DB = path.join(DATA, 'players.json'), LOG = path.join(DATA, 'admin.log');
const OWNER_ID = (process.env.OWNER_ID || '').trim().toLowerCase();

const CLASSES = {
  basic:   { role:'s', name:'Выживший', rar:'common',   price:0,    lvl:1,  speed:1.0,  cd:0,  desc:'Без способности. Стартовый класс',
             pros:'Нет слабых мест', cons:'Нет способности' },
  runner:  { role:'s', name:'Бегун',    rar:'uncommon', price:500,  lvl:1,  speed:1.0,  cd:20, desc:'Рывок: скорость x1.7 на 3 с',
             pros:'Лучший побег', cons:'Не защищает других' },
  medic:   { role:'s', name:'Медик',    rar:'uncommon', price:800,  lvl:3,  speed:1.0,  cd:40, desc:'Освобождает ближайшего пленного',
             pros:'Спасает без удержания E', cons:'Нужен пленный рядом' },
  engineer:{ role:'s', name:'Инженер',  rar:'rare',     price:1200, lvl:5,  speed:1.0,  cd:35, desc:'Открывает тайный проход на 15 с',
             pros:'Новые маршруты', cons:'Проход видят и преследователи' },
  spy:     { role:'s', name:'Шпион',    rar:'rare',     price:1800, lvl:8,  speed:1.0,  cd:25, desc:'Показывает мафию на 3 с',
             pros:'Информация о мафии', cons:'Только 3 секунды' },
  ninja:   { role:'s', name:'Ниндзя',   rar:'epic',     price:2500, lvl:15, speed:1.0,  cd:30, desc:'Невидимость на 4 с',
             pros:'Скрытность', cons:'Долгая перезарядка' },
  defender:{ role:'s', name:'Защитник', rar:'epic',     price:3000, lvl:20, speed:0.95, cd:35, desc:'Щит себе и союзникам рядом на 5 с',
             pros:'Защищает команду', cons:'Чуть медленнее' },
  hunter:  { role:'m', name:'Охотник',  rar:'common',   price:0,    lvl:1,  speed:1.0,  cd:0,  desc:'Стандартная мафия',
             pros:'Сбалансирован', cons:'Нет способности' },
  fast:    { role:'m', name:'Скоростной',rar:'uncommon',price:700,  lvl:2,  speed:1.12, cd:0,  desc:'Быстрее, но ловит ближе',
             pros:'Скорость +12%', cons:'Радиус захвата меньше' },
  tracker: { role:'m', name:'Следопыт', rar:'rare',     price:1300, lvl:5,  speed:1.0,  cd:30, desc:'Показывает выживших на 3 с',
             pros:'Находит спрятавшихся', cons:'Только 3 секунды' },
  titan:   { role:'m', name:'Титан',    rar:'rare',     price:2000, lvl:10, speed:0.82, cd:30, desc:'Удар: оглушает выживших рядом на 2 с',
             pros:'Большой радиус захвата', cons:'Медленный' },
  ghost:   { role:'m', name:'Призрак',  rar:'epic',     price:3500, lvl:25, speed:0.95, cd:35, desc:'Невидимость на 4 с',
             pros:'Подкрадывается', cons:'Медленнее и дорогой' }
};

const BOT_DIFF = {
  easy:   { speed:.74, react:650, sight:240, abilProb:.008, runProb:.25 },
  normal: { speed:.90, react:380, sight:340, abilProb:.02,  runProb:.45 },
  hard:   { speed:1.02,react:200, sight:450, abilProb:.045, runProb:.70 },
  expert: { speed:1.12,react:110, sight:560, abilProb:.08,  runProb:.90 }
};

const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined;
const BASE_SPEED = 170, RUN_MULT = 1.5, R = 14, CATCH = 34, TICK = 30, SEND_EVERY = 2;
const ROUND_TIME = 180, MIN_PLAYERS = 1, MAX_PLAYERS = 8;

const START_MONEY = 100;
const PAY = { part:10, win:60, survive:35, rescue:25, catch:15, daily:15 };
const XPR = { part:15, win:40, survive:20, rescue:15, catch:10, daily:10 };
const RESCUE_PAID_MAX = 3, CATCH_PAID_MAX = 4;
const MIN_PAID_ROUND_SEC = 25;
const HOUR_CAP = 450;
const lvl = xp => Math.floor(Math.sqrt(xp / 60)) + 1;
const xpFor = L => 60 * (L - 1) * (L - 1);

const QUESTS = {
  d_rounds: { p:'d', k:'rounds',   n:3,  money:20,  xp:20,  name:'Завершить 3 матча' },
  d_wins:   { p:'d', k:'wins',     n:2,  money:30,  xp:30,  name:'Выиграть 2 раза' },
  d_rescue: { p:'d', k:'rescues',  n:3,  money:30,  xp:30,  name:'Спасти 3 игроков' },
  d_surv:   { p:'d', k:'survived', n:3,  money:30,  xp:30,  name:'Дожить до конца 3 раза' },
  d_mafia:  { p:'d', k:'mafia',    n:2,  money:25,  xp:25,  name:'Сыграть за мафию 2 раза' },
  w_rounds: { p:'w', k:'rounds',   n:15, money:120, xp:120, name:'Завершить 15 матчей' },
  w_wins:   { p:'w', k:'wins',     n:8,  money:200, xp:150, name:'Выиграть 8 раз' },
  w_rescue: { p:'w', k:'rescues',  n:12, money:200, xp:150, name:'Спасти 12 игроков' },
  w_surv:   { p:'w', k:'survived', n:8,  money:180, xp:150, name:'Дожить до конца 8 раз' },
  w_mafia:  { p:'w', k:'mafia',    n:6,  money:150, xp:120, name:'Сыграть за мафию 6 раз' }
};
const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
const weekKey = (t = Date.now()) => { const d = new Date(t), off = (d.getUTCDay() + 6) % 7; return dayKey(t - off * 864e5); };
function questRoll(p) {
  const d = dayKey(), w = weekKey();
  if (p.q.day !== d) { p.q.day = d; p.q.d = {}; for (const k of Object.keys(p.q.claimed)) if (k[0] === 'd') delete p.q.claimed[k]; }
  if (p.q.week !== w) { p.q.week = w; p.q.w = {}; for (const k of Object.keys(p.q.claimed)) if (k[0] === 'w') delete p.q.claimed[k]; }
}
function questTick(p, k, n = 1) { questRoll(p); p.q.d[k] = (p.q.d[k] || 0) + n; p.q.w[k] = (p.q.w[k] || 0) + n; }

const border = [[0,-20,1600,20],[0,1000,1600,20],[-20,0,20,1000],[1600,0,20,1000]];
const MAPS = {
  hospital: { name:'Заброшенная больница', base:[60,60,220,180], jail:[170,150],
    spawns:[[1400,880],[1500,800],[1300,900],[1450,700],[1200,850],[1500,900],[1350,780]],
    waypoints:[[420,160],[820,130],[1250,240],[1420,520],[1120,760],[760,820],[420,720],[620,480],[220,520]],
    walls:[...border,[320,0,20,300],[320,380,20,300],[0,300,260,20],[500,200,400,20],[500,200,20,300],[700,400,400,20],[1000,100,20,320],
      [1100,100,300,20],[600,650,500,20],[900,650,20,350],[1200,500,20,300],[1200,500,300,20],[400,800,300,20],[200,600,20,300]],
    secret:[320,300,20,80] },
  forest: { name:'Тёмный лес', base:[1340,60,200,200], jail:[1440,160],
    spawns:[[100,900],[200,850],[100,700],[300,920],[180,780],[60,820],[260,700]],
    waypoints:[[220,240],[600,120],[980,220],[1200,460],[860,680],[540,540],[260,620],[760,420],[1120,820]],
    walls:[...border,[300,200,60,60],[500,400,80,80],[700,150,60,60],[900,500,100,60],[400,700,60,100],[1100,300,70,70],
      [1000,800,80,80],[650,600,60,60],[200,450,70,70],[1250,600,60,100],[850,250,40,140],[1150,900,100,40]],
    secret:[1260,260,80,20] },
  factory: { name:'Заброшенная фабрика', base:[700,380,200,200], jail:[800,480],
    spawns:[[100,100],[100,900],[1500,100],[1500,900],[100,500],[1500,500],[800,60]],
    waypoints:[[180,240],[420,120],[800,140],[1180,120],[1420,260],[1420,760],[1180,880],[800,860],[420,880],[180,740]],
    walls:[...border,[300,0,20,350],[300,650,20,350],[1280,0,20,350],[1280,650,20,350],[500,200,250,20],[850,200,250,20],
      [500,780,250,20],[850,780,250,20],[500,200,20,150],[1080,200,20,150],[500,650,20,150],[1080,650,20,150],[700,340,20,20]],
    secret:[300,350,20,300] }
};

let players = {}; try { players = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) {}
const byId = Object.create(null);
let saveT = null;
function flush() { try { fs.writeFileSync(DB + '.tmp', JSON.stringify(players)); fs.renameSync(DB + '.tmp', DB); } catch (e) { console.error('save', e.message); } }
const save = () => { clearTimeout(saveT); saveT = setTimeout(flush, 500); };
process.on('SIGTERM', () => { flush(); process.exit(0); });
process.on('SIGINT', () => { flush(); process.exit(0); });

const pid = tok => crypto.createHash('sha256').update(tok).digest('hex').slice(0, 8);
const cleanName = n => String(n || 'Игрок').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, 16) || 'Игрок';
function log(p, amount, why) {
  p.history.push({ t:Date.now(), amount, bal:p.money, why }); if (p.history.length > 200) p.history.shift();
}
function credit(p, amount, xp, why) {
  amount = Math.max(0, Math.floor(amount)); xp = Math.max(0, Math.floor(xp));
  p.money += amount; p.xp += xp; if (amount) log(p, amount, why); save();
}
function debit(p, amount, why) {
  amount = Math.floor(amount); if (!Number.isFinite(amount) || amount < 0 || p.money < amount) return false;
  p.money -= amount; log(p, -amount, why); save(); return true;
}
function profile(tok, name) {
  let p = players[tok];
  if (!p) {
    p = players[tok] = { ver:2, name:cleanName(name), money:START_MONEY, xp:0, owned:['basic','hunter'], sel:{ s:'basic', m:'hunter' },
      stats:{ wins:0, losses:0, rescues:0, catches:0, rounds:0, survived:0, mafiaRounds:0 }, history:[], lastDaily:'', streak:0,
      q:{ day:'', week:'', d:{}, w:{}, claimed:{} }, earn:{ t:0, m:0 }, role:'', ban:null };
    log(p, START_MONEY, 'Стартовый бонус');
  }
  if (!p.ver) {
    p.ver = 2; p.owned = ['basic','hunter']; p.sel = { s:'basic', m:'hunter' }; p.money = START_MONEY; p.history = [];
    p.stats = Object.assign({ wins:0, losses:0, rescues:0, catches:0, rounds:0 }, p.stats, { survived:p.stats?.survived || 0, mafiaRounds:p.stats?.mafiaRounds || 0 });
    p.lastDaily = ''; p.streak = 0; p.q = { day:'', week:'', d:{}, w:{}, claimed:{} }; p.earn = { t:0, m:0 }; p.role = ''; p.ban = null;
    log(p, START_MONEY, 'Сброс экономики v2: стартовые монеты');
  }
  if (name) p.name = cleanName(name);
  p.id = pid(tok); byId[p.id] = tok; return p;
}
for (const t of Object.keys(players)) { try { profile(t); } catch (e) { console.error(e); } }
const myRole = p => (OWNER_ID && p.id === OWNER_ID) ? 'OWNER' : (p.role || '');
const RANK = { MODERATOR:1, ADMIN:2, OWNER:3 };
function pub(p) {
  const L = lvl(p.xp); questRoll(p);
  return { id:p.id, name:p.name, money:p.money, xp:p.xp, level:L, xpCur:xpFor(L), xpNext:xpFor(L + 1), owned:p.owned, sel:p.sel,
    stats:p.stats, history:p.history.slice(-30), role:myRole(p), q:{ d:p.q.d, w:p.q.w, claimed:p.q.claimed }, streak:p.streak };
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (req.url === '/game3d.js') {
    const g = [path.join(__dirname, 'public', 'game3d.js'), path.join(__dirname, 'game3d.js')].find(p => fs.existsSync(p));
    if (!g) { res.writeHead(404); return res.end(''); }
    res.writeHead(200, { 'Content-Type':'application/javascript; charset=utf-8', 'Cache-Control':'no-cache' }); return fs.createReadStream(g).pipe(res);
  }
  const f = [path.join(__dirname, 'public', 'index.html'), path.join(__dirname, 'index.html')].find(p => fs.existsSync(p));
  if (!f) { res.writeHead(404); return res.end('index.html не найден'); }
  res.writeHead(200, { 'Content-Type':'text/html; charset=utf-8', 'Cache-Control':'no-cache' }); fs.createReadStream(f).pipe(res);
});
const wss = new WebSocketServer({ server });
const clients = new Set(), rooms = {};
const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const code = () => { let c; do c = Math.random().toString(36).slice(2, 6).toUpperCase(); while (rooms[c]); return c; };

const BOT_NAMES = ['Бот-Алекс', 'Бот-Марк', 'Бот-Ева', 'Бот-Макс', 'Бот-Кира', 'Бот-Лео', 'Бот-Ника', 'Бот-Тим'];
const SURV_BOT_CLS = ['basic', 'runner', 'medic', 'engineer', 'spy', 'ninja', 'defender'];
const MAF_BOT_CLS = ['hunter', 'fast', 'tracker', 'titan', 'ghost'];

function makeActor(opts) {
  return Object.assign({
    isBot:false, name:'Игрок', role:'s', cls:'basic', x:0, y:0, st:'free', face:0,
    in:{ dx:0, dy:0, run:false, e:false }, t:{}, cdUntil:0, rescue:0, carry:null, ping:null,
    stat:{ rescues:0, catches:0 },
    ai:{ targetWp:0, stuckT:0, lx:0, ly:0, nextThink:0, mode:'roam', tx:0, ty:0 }
  }, opts);
}

function syncRoomBots(r) {
  const want = Math.max(0, Math.min(6, r.botCount || 0));
  const bots = r.bots || [];
  while (bots.length > want) bots.pop();
  while (bots.length < want) {
    const idx = bots.length;
    bots.push(makeActor({
      isBot:true,
      id:'bot_' + (idx + 1),
      name:BOT_NAMES[idx % BOT_NAMES.length] + (idx >= BOT_NAMES.length ? '_' + (idx + 1) : ''),
      cls:SURV_BOT_CLS[idx % SURV_BOT_CLS.length]
    }));
  }
  r.bots = bots;
}

function allActors(r) {
  return [...r.players.values(), ...(r.bots || [])];
}

wss.on('connection', ws => {
  ws.u = null; ws.room = null; ws.rl = { n:0, t:Date.now() };
  clients.add(ws);
  ws.on('message', raw => {
    const now = Date.now(); if (now - ws.rl.t > 1000) ws.rl = { n:0, t:now };
    if (++ws.rl.n > 120 || raw.length > 2000) return;
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => { clients.delete(ws); leave(ws); });
});

function handle(ws, m) {
  if (m.type === 'hello') {
    if (typeof m.token !== 'string' || m.token.length < 16 || m.token.length > 64) return send(ws, { type:'error', msg:'bad token' });
    const u = profile(m.token, m.name || 'Игрок');
    if (u.ban && u.ban.until > Date.now()) { send(ws, { type:'banned', until:u.ban.until, reason:u.ban.reason }); return ws.close(); }
    ws.tok = m.token; ws.u = u;
    for (const c of clients) if (c !== ws && c.tok === ws.tok) { leave(c); c.close(); clients.delete(c); }
    let daily = 0, today = dayKey();
    if (u.lastDaily !== today) {
      u.streak = u.lastDaily === dayKey(Date.now() - 864e5) ? u.streak + 1 : 1; u.lastDaily = today;
      credit(u, PAY.daily, XPR.daily, 'Ежедневный вход (серия ' + u.streak + ')'); daily = PAY.daily;
    }
    return send(ws, { type:'welcome', me:pub(u), daily, classes:CLASSES, quests:QUESTS,
      maps:Object.fromEntries(Object.entries(MAPS).map(([k, v]) => [k, v.name])), econ:{ hourCap:HOUR_CAP } });
  }
  if (!ws.u) return;
  const u = ws.u, r = ws.room && rooms[ws.room];
  switch (m.type) {
    case 'shop_buy': {
      const c = own(CLASSES, m.id);
      if (!c) return send(ws, { type:'error', msg:'Нет такого класса' });
      if (u.owned.includes(m.id)) return send(ws, { type:'error', msg:'Уже куплено' });
      if (lvl(u.xp) < c.lvl) return send(ws, { type:'error', msg:'Нужен уровень ' + c.lvl });
      if (!debit(u, c.price, 'Покупка: ' + c.name)) return send(ws, { type:'error', msg:'Не хватает ' + (c.price - u.money) + ' монет' });
      u.owned.push(m.id);
      return send(ws, { type:'me', me:pub(u), ok:'Куплено: ' + c.name });
    }
    case 'select': {
      const c = own(CLASSES, m.id);
      if (!c || !u.owned.includes(m.id) || (r && r.state !== 'lobby')) return;
      u.sel[c.role] = m.id; save(); send(ws, { type:'me', me:pub(u) }); return r && lobbyUpdate(r);
    }
    case 'quest_claim': {
      const q = own(QUESTS, m.id); if (!q) return; questRoll(u);
      const have = (q.p === 'd' ? u.q.d : u.q.w)[q.k] || 0;
      if (have < q.n) return send(ws, { type:'error', msg:'Задание ещё не выполнено' });
      if (u.q.claimed[m.id]) return send(ws, { type:'error', msg:'Награда уже получена' });
      u.q.claimed[m.id] = 1; credit(u, q.money, q.xp, 'Задание: ' + q.name);
      return send(ws, { type:'me', me:pub(u), ok:'+' + q.money + ' монет' });
    }
    case 'admin': return admin(ws, m);
    case 'room_list': return send(ws, { type:'rooms', list:Object.values(rooms).filter(x => !x.priv && x.state === 'lobby')
      .map(x => ({ code:x.code, map:MAPS[x.map].name, n:x.players.size + (x.botCount || 0) })) });
    case 'room_create': {
      if (r) return;
      const id = code(), map = own(MAPS, m.map) ? m.map : 'hospital';
      const botCount = Math.max(0, Math.min(6, Math.floor(+m.bots || 0)));
      const botDiff = own(BOT_DIFF, m.botDiff) ? m.botDiff : 'normal';
      rooms[id] = { code:id, priv:!!m.priv, map, state:'lobby', players:new Map(), bots:[], botCount, botDiff,
        host:ws, timer:null, countdown:null, chat:[], roundTime:ROUND_TIME, test:false, nextMafia:null };
      syncRoomBots(rooms[id]);
      return join(ws, rooms[id]);
    }
    case 'room_join': {
      const t = own(rooms, String(m.code || '').toUpperCase());
      if (!t || r) return send(ws, { type:'error', msg:'Комната не найдена' });
      if (t.state !== 'lobby') return send(ws, { type:'error', msg:'Матч уже идёт' });
      if (t.players.size + (t.botCount || 0) >= MAX_PLAYERS) return send(ws, { type:'error', msg:'Комната заполнена' });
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

const CMD_RANK = { list:1, kick:1, ban:1, unban:1, tp:1, logs:2, give_money:2, take_money:2, give_xp:2, set_level:2, give_class:2,
  give_ability:2, bot_count:2, bot_diff:2, start_round:2, end_round:2, set_map:2, set_time:2, set_mafia:2, test_mode:2, reset_cd:2, set_role:3 };
const adminLogs = [];
function alog(ws, cmd, m, res) {
  const e = { t:Date.now(), by:ws.u.id, name:ws.u.name, cmd, args:Object.assign({}, m, { type:undefined, cmd:undefined }), res };
  adminLogs.push(e); if (adminLogs.length > 200) adminLogs.shift();
  try { fs.appendFileSync(LOG, JSON.stringify(e) + '\n'); } catch (err) { console.error('log', err.message); }
}
function admin(ws, m) {
  const rank = RANK[myRole(ws.u)] || 0, cmd = String(m.cmd || ''), need = own(CMD_RANK, cmd);
  const out = (ok, msg, data) => { send(ws, { type:'admin_res', cmd, ok, msg, data }); if (cmd !== 'list' && cmd !== 'logs') alog(ws, cmd, m, ok ? 'ok: ' + msg : 'fail: ' + msg); };
  if (!need || rank < need) { alog(ws, cmd, m, 'denied'); return send(ws, { type:'admin_res', cmd, ok:false, msg:'Нет доступа' }); }
  const r = ws.room && rooms[ws.room];
  const tokT = byId[String(m.id || '').toLowerCase()], T = tokT && players[tokT];
  const tws = T && [...clients].find(c => c.u === T);
  const amt = Math.floor(+m.amount);
  const lim = rank >= 3 ? 1e9 : 50000;
  const needT = () => { if (T) return false; out(false, 'Игрок с таким ID не найден'); return true; };
  const refresh = () => { save(); if (tws) send(tws, { type:'me', me:pub(T) }); };
  switch (cmd) {
    case 'list': return send(ws, { type:'admin_res', cmd, ok:true, msg:'', data:{
      online:[...clients].filter(c => c.u).map(c => ({ id:c.u.id, name:c.u.name, level:lvl(c.u.xp), money:c.u.money, room:c.room || '', role:myRole(c.u) })),
      room:r ? { code:r.code, state:r.state, map:r.map, test:r.test, bots:r.botCount || 0, botDiff:r.botDiff || 'normal', time:Math.ceil(r.time || 0) } : null } });
    case 'logs': return send(ws, { type:'admin_res', cmd, ok:true, msg:'', data:{ logs:adminLogs.slice(-40) } });
    case 'give_money': case 'take_money': {
      if (needT()) return; if (!(amt > 0) || amt > lim) return out(false, 'Сумма 1..' + lim);
      if (cmd === 'give_money') credit(T, amt, 0, 'Выдано админом ' + ws.u.name);
      else { const t = Math.min(amt, T.money); if (t) { T.money -= t; log(T, -t, 'Изъято админом ' + ws.u.name); } }
      refresh(); return out(true, (cmd === 'give_money' ? 'Выдано ' : 'Забрано ') + amt + ' → ' + T.name + ' (баланс ' + T.money + ')'); }
    case 'give_xp': {
      if (needT()) return; if (!(amt > 0) || amt > lim) return out(false, 'Опыт 1..' + lim);
      T.xp += amt; refresh(); return out(true, '+' + amt + ' XP → ' + T.name + ' (ур. ' + lvl(T.xp) + ')'); }
    case 'set_level': {
      if (needT()) return; const L = Math.floor(+m.level); if (!(L >= 1 && L <= 100)) return out(false, 'Уровень 1..100');
      T.xp = xpFor(L); refresh(); return out(true, T.name + ': уровень ' + L); }
    case 'give_class': {
      if (needT()) return; const c = own(CLASSES, m.cls); if (!c) return out(false, 'Классы: ' + Object.keys(CLASSES).join(', '));
      if (!T.owned.includes(m.cls)) { T.owned.push(m.cls); log(T, 0, 'Класс от админа: ' + c.name); }
      refresh(); return out(true, T.name + ' получил класс ' + c.name); }
    case 'give_ability': {
      if (!r || r.state !== 'play') return out(false, 'Нужен активный матч в вашей комнате');
      const targetActor = (tws && r.players.get(tws)) || r.players.get(ws);
      if (!targetActor) return out(false, 'Цель не в матче');
      const abCls = own(CLASSES, m.cls) ? m.cls : targetActor.cls;
      const prevCls = targetActor.cls, prevCd = targetActor.cdUntil;
      targetActor.cls = abCls; targetActor.cdUntil = 0;
      useAbility(r, targetActor);
      targetActor.cls = prevCls; targetActor.cdUntil = prevCd;
      return out(true, 'Активирована способность ' + abCls + ' для ' + targetActor.name); }
    case 'bot_count': {
      if (!r) return out(false, 'Вы не в комнате');
      const cnt = Math.max(0, Math.min(6, Math.floor(+m.count || 0)));
      r.botCount = cnt; syncRoomBots(r); lobbyUpdate(r);
      return out(true, 'Ботов в комнате: ' + cnt); }
    case 'bot_diff': {
      if (!r) return out(false, 'Вы не в комнате');
      const df = String(m.diff || '').toLowerCase();
      if (!own(BOT_DIFF, df)) return out(false, 'Сложность: easy, normal, hard, expert');
      r.botDiff = df; lobbyUpdate(r);
      return out(true, 'Сложность ботов: ' + df); }
    case 'kick': {
      if (needT()) return; if (RANK[myRole(T)] >= rank && T !== ws.u) return out(false, 'Нельзя: роль не ниже вашей');
      if (!tws) return out(false, 'Игрок не в сети'); send(tws, { type:'kicked' }); tws.close(); return out(true, 'Кик: ' + T.name); }
    case 'ban': {
      if (needT()) return; if (RANK[myRole(T)] >= rank) return out(false, 'Нельзя: роль не ниже вашей');
      let min = Math.floor(+m.minutes); if (!(min > 0)) return out(false, 'Минуты > 0'); if (rank < 2) min = Math.min(min, 1440);
      T.ban = { until:Date.now() + min * 60000, reason:String(m.reason || '').slice(0, 80) }; save();
      if (tws) { send(tws, { type:'banned', until:T.ban.until, reason:T.ban.reason }); tws.close(); }
      return out(true, T.name + ' заблокирован на ' + min + ' мин'); }
    case 'unban': { if (needT()) return; T.ban = null; save(); return out(true, 'Разбан: ' + T.name); }
    case 'set_role': {
      if (needT()) return; const role = String(m.role || '').toUpperCase();
      if (role && role !== 'ADMIN' && role !== 'MODERATOR') return out(false, 'Роль: ADMIN, MODERATOR или пусто');
      if (T.id === OWNER_ID) return out(false, 'Владельца изменить нельзя');
      T.role = role; refresh(); return out(true, T.name + ': роль ' + (role || 'нет')); }
    case 'tp': {
      if (needT()) return; const tr = tws && tws.room && rooms[tws.room], tp = tr && tr.players.get(tws);
      if (!tr || tr.state !== 'play') return out(false, 'Игрок не в матче');
      const mp = MAPS[tr.map]; let x, y;
      if (m.to === 'base') [x, y] = [mp.base[0] + mp.base[2] / 2, mp.base[1] + mp.base[3] + 30];
      else if (m.to === 'jail') [x, y] = mp.jail;
      else if (m.to === 'me') { const ap = r && r.players.get(ws); if (!ap || r !== tr) return out(false, 'Вы не в этом матче'); [x, y] = [ap.x + 40, ap.y]; }
      else { x = +m.x; y = +m.y; if (!isFinite(x) || !isFinite(y)) return out(false, 'Нужны x,y или to: base/jail/me'); }
      tp.x = Math.max(30, Math.min(1570, x)); tp.y = Math.max(30, Math.min(970, y)); return out(true, T.name + ' телепортирован'); }
    case 'reset_cd': { const tr = T && tws && tws.room && rooms[tws.room]; const p = tr && tr.players.get(tws) || (r && r.players.get(ws));
      if (!p) return out(false, 'Нет цели в комнате'); p.cdUntil = 0; return out(true, 'Перезарядка сброшена'); }
    case 'start_round': {
      if (!r || r.state !== 'lobby') return out(false, 'Нужно лобби вашей комнаты');
      clearTimeout(r.countdown); startRound(r, true); return out(r.state === 'play', r.state === 'play' ? 'Раунд запущен' : 'Не удалось запустить'); }
    case 'end_round': {
      if (!r || r.state !== 'play') return out(false, 'Нет идущего раунда'); finish(r, 's', 'Раунд остановлен администратором'); return out(true, 'Раунд завершён без наград'); }
    case 'set_map': {
      if (!r || r.state !== 'lobby') return out(false, 'Только в лобби'); if (!own(MAPS, m.map)) return out(false, 'Карты: ' + Object.keys(MAPS).join(', '));
      r.map = m.map; lobbyUpdate(r); broadcast(r, { type:'room', code:r.code, priv:r.priv, map:r.map, host:false }); send(r.host, { type:'room', code:r.code, priv:r.priv, map:r.map, host:true });
      return out(true, 'Карта: ' + MAPS[r.map].name); }
    case 'set_time': {
      const s = Math.floor(+m.seconds); if (!(s >= 10 && s <= 900) || !r) return out(false, 'Секунды 10..900 и вы в комнате');
      r.roundTime = s; if (r.state === 'play') r.time = s; return out(true, 'Время раунда: ' + s + ' с'); }
    case 'set_mafia': {
      if (!r || r.state !== 'lobby') return out(false, 'Только в лобби'); if (needT()) return;
      if (!tws || tws.room !== r.code) return out(false, 'Игрок не в вашей комнате'); r.nextMafia = tws; return out(true, 'Мафия в следующем раунде: ' + T.name); }
    case 'test_mode': {
      if (!r) return out(false, 'Вы не в комнате'); r.test = !!m.v; return out(true, 'Тестовый режим: ' + (r.test ? 'вкл (1 игрок, без наград)' : 'выкл')); }
  }
}

function join(ws, r) {
  ws.room = r.code;
  r.players.set(ws, makeActor({ isBot:false, ws, id:ws.u.id, name:ws.u.name, ready:false }));
  send(ws, { type:'room', code:r.code, priv:r.priv, map:r.map, host:r.host === ws, bots:r.botCount || 0, botDiff:r.botDiff || 'normal' });
  lobbyUpdate(r);
}
function leave(ws) {
  const r = ws.room && rooms[ws.room]; if (!r) return;
  const p = r.players.get(ws); r.players.delete(ws); ws.room = null; send(ws, { type:'left' });
  if (!r.players.size) { clearInterval(r.timer); clearTimeout(r.countdown); delete rooms[r.code]; return; }
  if (r.host === ws) r.host = r.players.keys().next().value;
  if (r.state === 'play') {
    if (p && p.role === 'm' && !allActors(r).some(a => a.role === 'm')) return finish(r, 's', 'Мафия вышла — раунд отменён, награды не начисляются');
    endCheck(r);
  } else lobbyUpdate(r);
}
const broadcast = (r, o) => { for (const ws of r.players.keys()) send(ws, o); };
function lobbyUpdate(r) {
  syncRoomBots(r);
  const pl = [...r.players].map(([ws, p]) =>
    ({ name:ws.u.name, level:lvl(ws.u.xp), ready:p.ready, host:ws === r.host, cls:[ws.u.sel.s, ws.u.sel.m], bot:false }));
  const bl = (r.bots || []).map((b, i) =>
    ({ name:b.name, level:1, ready:true, host:false, cls:[b.cls, MAF_BOT_CLS[i % MAF_BOT_CLS.length]], bot:true }));
  broadcast(r, { type:'lobby', code:r.code, map:r.map, state:r.state, test:r.test, bots:r.botCount || 0, botDiff:r.botDiff || 'normal', players:[...pl, ...bl] });
}
function checkStart(r) {
  clearTimeout(r.countdown);
  const total = r.players.size + (r.botCount || 0);
  if (total >= 2 && [...r.players.values()].every(p => p.ready)) {
    broadcast(r, { type:'countdown', s:5 }); r.countdown = setTimeout(() => startRound(r), 5000);
  }
}

function startRound(r, force) {
  if (r.state !== 'lobby') return;
  syncRoomBots(r);
  const humanList = [...r.players.values()];
  const botList = r.bots || [];
  if (humanList.length + botList.length < (r.test || force ? 1 : 2)) return;

  const mp = MAPS[r.map];
  const mafiaHuman = (r.nextMafia && r.players.get(r.nextMafia)) || (!botList.length && humanList.length ? humanList[Math.floor(Math.random() * humanList.length)] : null);
  r.nextMafia = null;

  let mafiaActor = mafiaHuman;
  if (!mafiaActor && botList.length) mafiaActor = botList[botList.length - 1];
  if (!mafiaActor && humanList.length) mafiaActor = humanList[0];

  let spIdx = 0;
  humanList.forEach(p => {
    const m = p === mafiaActor;
    p.role = m ? 'm' : 's';
    p.cls = p.ws.u.sel[p.role];
    if (!p.ws.u.owned.includes(p.cls)) p.cls = m ? 'hunter' : 'basic';
    p.st = 'free'; p.t = {}; p.cdUntil = 0; p.rescue = 0; p.carry = null; p.ping = null; p.stat = { rescues:0, catches:0 };
    const sp = m ? [mp.base[0] + mp.base[2] / 2, mp.base[1] + mp.base[3] + 30] : mp.spawns[spIdx++ % mp.spawns.length];
    p.x = sp[0]; p.y = sp[1];
  });

  botList.forEach((b, i) => {
    const m = b === mafiaActor;
    b.role = m ? 'm' : 's';
    b.cls = m ? MAF_BOT_CLS[i % MAF_BOT_CLS.length] : SURV_BOT_CLS[i % SURV_BOT_CLS.length];
    b.st = 'free'; b.t = {}; b.cdUntil = 0; b.rescue = 0; b.carry = null; b.ping = null; b.stat = { rescues:0, catches:0 };
    b.ai = { targetWp:i % (mp.waypoints?.length || 1), stuckT:0, lx:0, ly:0, nextThink:0, mode:'roam', tx:0, ty:0 };
    const sp = m ? [mp.base[0] + mp.base[2] / 2, mp.base[1] + mp.base[3] + 30] : mp.spawns[spIdx++ % mp.spawns.length];
    b.x = sp[0] + (i - 1) * 18; b.y = sp[1] + (i % 2) * 18;
  });

  Object.assign(r, { state:'play', time:r.roundTime, secretUntil:0, tick:0 });
  broadcast(r, { type:'start', map:r.map, geom:{ walls:mp.walls, base:mp.base, jail:mp.jail, secret:mp.secret }, time:r.roundTime });
  r.timer = setInterval(() => step(r), 1000 / TICK);
}

function walls(r) { const mp = MAPS[r.map]; return Date.now() < r.secretUntil ? mp.walls.filter(w => w !== mp.secret) : mp.walls; }
function collide(p, W) {
  for (const [x, y, w, h] of W) {
    const cx = Math.max(x, Math.min(p.x, x + w)), cy = Math.max(y, Math.min(p.y, y + h)), dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
    if (d < R) { if (d > 0.001) { p.x += dx / d * (R - d); p.y += dy / d * (R - d); } else p.y -= R; }
  }
}

function updateBots(r, ps, mp, now, dt) {
  const cfg = own(BOT_DIFF, r.botDiff) || BOT_DIFF.normal;
  const wps = mp.waypoints && mp.waypoints.length ? mp.waypoints : [[400, 300], [1200, 700], [800, 500]];

  for (const b of ps) {
    if (!b.isBot || b.st !== 'free') { b.in = { dx:0, dy:0, run:false, e:false }; continue; }
    if ((b.t.stun || 0) > now) { b.in = { dx:0, dy:0, run:false, e:false }; continue; }

    if (now >= b.ai.nextThink) {
      b.ai.nextThink = now + cfg.react;
      if (b.role === 'm') {
        if (b.carry) {
          b.ai.tx = mp.base[0] + mp.base[2] / 2;
          b.ai.ty = mp.base[1] + mp.base[3] / 2;
          b.in.run = true;
        } else {
          let best = null, bestD = cfg.sight;
          for (const v of ps) {
            if (v.role !== 's' || v.st !== 'free' || (v.t.shield || 0) > now || (v.t.invis || 0) > now) continue;
            const d = Math.hypot(v.x - b.x, v.y - b.y);
            if (d < bestD) { bestD = d; best = v; }
          }
          if (best) {
            b.ai.tx = best.x; b.ai.ty = best.y; b.in.run = Math.random() < cfg.runProb;
            if (bestD < 150 && Math.random() < cfg.abilProb) useAbility(r, b);
          } else {
            const wp = wps[b.ai.targetWp % wps.length];
            b.ai.tx = wp[0]; b.ai.ty = wp[1]; b.in.run = false;
            if (Math.hypot(wp[0] - b.x, wp[1] - b.y) < 55) b.ai.targetWp = (b.ai.targetWp + 1) % wps.length;
          }
        }
      } else {
        const mafia = ps.find(p => p.role === 'm' && p.st === 'free' && (p.t.invis || 0) < now);
        const jailed = ps.find(v => v.st === 'jailed');
        const mDist = mafia ? Math.hypot(mafia.x - b.x, mafia.y - b.y) : 9999;

        if (mafia && mDist < cfg.sight * 0.85) {
          const awayX = b.x - mafia.x, awayY = b.y - mafia.y;
          const len = Math.hypot(awayX, awayY) || 1;
          b.ai.tx = Math.max(80, Math.min(1520, b.x + (awayX / len) * 260));
          b.ai.ty = Math.max(80, Math.min(920, b.y + (awayY / len) * 260));
          b.in.run = Math.random() < cfg.runProb;
          b.in.e = false;
          if (Math.random() < cfg.abilProb) useAbility(r, b);
        } else if (jailed && (!mafia || mDist > 260)) {
          b.ai.tx = jailed.x; b.ai.ty = jailed.y;
          b.in.run = false;
          b.in.e = Math.hypot(jailed.x - b.x, jailed.y - b.y) < 48;
          if (Math.hypot(jailed.x - b.x, jailed.y - b.y) < 85 && Math.random() < cfg.abilProb * 2) useAbility(r, b);
        } else {
          b.in.e = false;
          const wp = wps[b.ai.targetWp % wps.length];
          b.ai.tx = wp[0]; b.ai.ty = wp[1]; b.in.run = false;
          if (Math.hypot(wp[0] - b.x, wp[1] - b.y) < 55) b.ai.targetWp = (b.ai.targetWp + 1) % wps.length;
          if (Math.random() < cfg.abilProb * 0.5) useAbility(r, b);
        }
      }
    }

    if (Math.hypot(b.x - b.ai.lx, b.y - b.ai.ly) < 1.2) {
      b.ai.stuckT += dt;
      if (b.ai.stuckT > 0.7) {
        b.ai.targetWp = (b.ai.targetWp + 1) % wps.length;
        const wp = wps[b.ai.targetWp % wps.length];
        b.ai.tx = wp[0]; b.ai.ty = wp[1];
        b.ai.stuckT = 0;
      }
    } else b.ai.stuckT = 0;
    b.ai.lx = b.x; b.ai.ly = b.y;

    const dx = b.ai.tx - b.x, dy = b.ai.ty - b.y, dist = Math.hypot(dx, dy);
    if (dist > 6) {
      b.in.dx = (dx / dist) * cfg.speed;
      b.in.dy = (dy / dist) * cfg.speed;
    } else {
      b.in.dx = 0; b.in.dy = 0;
    }
  }
}

function step(r) {
  const dt = 1 / TICK, now = Date.now(), W = walls(r), mp = MAPS[r.map], ps = allActors(r);
  r.time -= dt; r.tick++;
  updateBots(r, ps, mp, now, dt);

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
        mafia.carry = null; broadcast(r, { type:'event', t:v.name + ' в плену!' }); endCheck(r);
      }
    } else if (!mafia.carry && mafia.st === 'free' && (mafia.t.stun || 0) < now) {
      for (const v of ps) if (v.role === 's' && v.st === 'free' && (v.t.shield || 0) < now && Math.hypot(v.x - mafia.x, v.y - mafia.y) < catchR + R) {
        v.st = 'carried'; mafia.carry = v; mafia.stat.catches++; broadcast(r, { type:'event', t:v.name + ' пойман!' }); break;
      }
    }
  }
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
  v.t.shield = Date.now() + 2500; broadcast(r, { type:'event', t:by.name + ' спас ' + v.name + '!' });
}
function snapshot(r, ps, mafia, now) {
  for (const ws of r.players.keys()) {
    const me = r.players.get(ws), out = [];
    for (const p of ps) {
      const inv = (p.t.invis || 0) > now && p !== me;
      if (inv && me.role !== p.role) continue;
      out.push({ n:p.name, x:Math.round(p.x), y:Math.round(p.y), f:p.face || 0, st:p.st, r:p.role, c:p.cls, bot:p.isBot ? 1 : 0,
        fx:((p.t.boost || 0) > now ? 1 : 0) | (inv ? 2 : 0) | ((p.t.shield || 0) > now ? 4 : 0) | ((p.t.stun || 0) > now ? 8 : 0), me:p === me ? 1 : 0 });
    }
    const left = ps.filter(p => p.role === 's' && p.st !== 'jailed').length;
    send(ws, { type:'snap', time:Math.ceil(r.time), left, cd:Math.max(0, Math.ceil((me.cdUntil - now) / 1000)), p:out,
      ping:me.ping && me.ping.until > now ? me.ping.list() : null, secret:now < r.secretUntil, rescue:+(me.rescue / 2).toFixed(2) });
  }
}
function useAbility(r, p) {
  if (!p) return;
  const now = Date.now(), c = CLASSES[p.cls], ps = allActors(r);
  if (!c || !c.cd || now < p.cdUntil || p.st !== 'free') return;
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
  broadcast(r, { type:'fx', who:p.name, cls:p.cls, x:Math.round(p.x), y:Math.round(p.y) });
}
function endCheck(r) {
  if (r.test) return;
  const ps = allActors(r), surv = ps.filter(p => p.role === 's'), mafia = ps.find(p => p.role === 'm');
  if (!mafia) return finish(r, 's', 'Мафия вышла — раунд отменён, награды не начисляются');
  if (!surv.length) return finish(r, 'm', 'Выжившие вышли — раунд отменён, награды не начисляются');
  if (surv.every(p => p.st === 'jailed')) finish(r, 'm');
}
function finish(r, winner, voided) {
  if (r.state !== 'play') return;
  clearInterval(r.timer); r.state = 'end';
  const dur = r.roundTime - r.time, now = Date.now();
  const hasRealOpponent = r.players.size >= 2;
  const noPay = voided || r.test || !hasRealOpponent || dur < MIN_PAID_ROUND_SEC;
  const why = voided || (r.test ? 'Тестовый режим — награды не начисляются'
    : !hasRealOpponent ? 'Тренировка с ботами (1 игрок) — награды не начисляются'
    : dur < MIN_PAID_ROUND_SEC ? 'Раунд слишком короткий — награды не начисляются' : '');
  const res = [];
  for (const [ws, p] of r.players) {
    const u = ws.u;
    if (noPay) { res.push({ ws, out:{ type:'end', winner:voided ? null : winner, win:false, none:true, money:0, xp:0, parts:[why], me:pub(u) } }); continue; }
    const win = p.role === winner;
    let money = PAY.part, xp = XPR.part; const parts = ['участие ' + PAY.part];
    if (win) { money += PAY.win; xp += XPR.win; parts.push('победа ' + PAY.win); }
    if (p.role === 's' && p.st !== 'jailed' && winner === 's') { money += PAY.survive; xp += XPR.survive; parts.push('выжил ' + PAY.survive); }
    const rs = Math.min(p.stat.rescues, RESCUE_PAID_MAX); if (rs) { money += rs * PAY.rescue; xp += rs * XPR.rescue; parts.push('спасения ' + rs * PAY.rescue); }
    const cs = Math.min(p.stat.catches, CATCH_PAID_MAX); if (cs) { money += cs * PAY.catch; xp += cs * XPR.catch; parts.push('захваты ' + cs * PAY.catch); }
    if (now - u.earn.t > 3600e3) u.earn = { t:now, m:0 };
    const room = Math.max(0, HOUR_CAP - u.earn.m);
    if (money > room) { parts.push('лимит в час −' + (money - room)); money = room; }
    u.earn.m += money;
    credit(u, money, xp, 'Раунд: ' + parts.join(', '));
    const s = u.stats; s.rounds++; win ? s.wins++ : s.losses++; s.rescues += p.stat.rescues; s.catches += p.stat.catches;
    questTick(u, 'rounds'); if (win) questTick(u, 'wins'); if (p.stat.rescues) questTick(u, 'rescues', p.stat.rescues);
    if (p.role === 'm') { s.mafiaRounds++; questTick(u, 'mafia'); }
    if (p.role === 's' && p.st !== 'jailed' && winner === 's') { s.survived++; questTick(u, 'survived'); }
    save();
    res.push({ ws, out:{ type:'end', winner, win, money, xp, parts, me:pub(u) } });
  }
  res.forEach(x => send(x.ws, x.out));
}
function toLobby(r) {
  r.state = 'lobby'; r.players.forEach(p => p.ready = false);
  broadcast(r, { type:'room', code:r.code, priv:r.priv, map:r.map, host:false, bots:r.botCount || 0, botDiff:r.botDiff || 'normal' });
  send(r.host, { type:'room', code:r.code, priv:r.priv, map:r.map, host:true, bots:r.botCount || 0, botDiff:r.botDiff || 'normal' });
  lobbyUpdate(r);
}
server.listen(PORT, () => console.log('Сервер запущен: http://localhost:' + PORT + (OWNER_ID ? ' (OWNER_ID задан)' : ' (OWNER_ID не задан — админов нет)')));
