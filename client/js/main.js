import { Network } from './network.js';
import { GameView } from './game.js';
import { Prediction } from './prediction.js';
import { Renderer } from './canvas-renderer.js';
import { createInput } from './input.js';
import * as ui from './ui.js';
import { FX_KINDS, BONUS_TYPES, MALADE_TYPES, PHYS, PLAYER_R, BALL_R, TICK_RATE } from '../shared/constants.js';

const { $ } = ui;

const net = new Network();
const view = new GameView();
const prediction = new Prediction();
const renderer = new Renderer($('canvas'));
const input = createInput({
  canvas: $('canvas'),
  toWorld: (x, y) => renderer.toWorld(x, y),
  onChange: (s) => net.send({ t: 'input', ...s }),
});

const state = {
  id: null,
  room: null,
  roster: new Map(),
  screen: 'home',
  goalOverlay: null,
  aimReady: false,
  fx: new Map(),
  malade: null,
  createSel: { bonuses: Object.keys(BONUS_TYPES), malade: Object.keys(MALADE_TYPES) },
};

function setScreen(name) {
  if (state.screen === name) return;
  state.screen = name;
  ui.showView(name);
  input.setEnabled(name === 'game');
  view.reset();
  prediction.reset();
  state.goalOverlay = null;
  state.aimReady = false;
  state.fx.clear();
  state.malade = null;
  ui.showMalade(null);
  renderMyFx();
  ui.renderOverlay(null);
  if (name === 'game') renderer.resize();
  else ui.renderPassCounter(null, false);
}

function renderMyFx() {
  const now = performance.now();
  const mine = view.latest?.p.find((p) => p[0] === state.id);
  const items = [];
  for (const [kind, { until, at }] of state.fx) {
    const def = FX_KINDS[kind];
    // Le masque du snapshot fait foi une fois qu'il a eu le temps de refléter l'effet.
    const gone = mine && now - at > 500 && !(mine[4] & def.bit);
    if (until <= now || gone) { state.fx.delete(kind); continue; }
    items.push({ icon: def.icon, label: def.label, secs: Math.ceil((until - now) / 1000) });
  }
  ui.renderFx(items);
}

const sendConfig = (cfg) => net.send({ t: 'config', ...cfg });

function applyRoom(room) {
  state.room = room;
  state.roster = new Map();
  for (const team of ['red', 'blue']) {
    for (const m of room.teams[team]) state.roster.set(m.id, { nick: m.nick, team });
  }

  if (room.status === 'waiting') {
    setScreen('lobby');
    ui.renderLobby(room, state.id, sendConfig);
  } else {
    setScreen('game');
    ui.renderHud(room, state.id, view.latest);
    updateOverlay();
  }
}

function updateOverlay() {
  const snap = view.latest;
  if (!snap || !state.room || state.screen !== 'game') return;

  // Le message 'goal' précède le premier snapshot en état 'goal' : on n'efface l'overlay qu'une fois cet état vu.
  if (snap.st === 'goal' && state.goalOverlay) state.goalOverlay.seen = true;
  if (snap.st === 'playing' && state.goalOverlay?.seen) state.goalOverlay = null;

  if (snap.st === 'starting') {
    ui.renderOverlay({ title: String(Math.max(1, Math.ceil(snap.ct))), sub: 'Prépare-toi !' });
  } else if (snap.st === 'goal' && state.goalOverlay) {
    ui.renderOverlay(state.goalOverlay);
  } else if (snap.st === 'finished') {
    const o = ui.resultOverlay(state.room, state.id, snap);
    if (!o.actions) o.sub += " — en attente de l'hôte";
    ui.renderOverlay(o);
  } else {
    ui.renderOverlay(null);
  }
}

// ---------- Réseau ----------

net.on('hello', (m) => {
  state.id = m.id;
  ui.setBanner(null);
  net.send({ t: 'listRooms' });
});

net.on('ping', (rtt) => ui.setPing(rtt));
net.on('rooms', (m) => ui.renderRooms(m.rooms, joinRoom));
net.on('joined', (m) => { $('home-error').textContent = ''; applyRoom(m.room); });
net.on('room', (m) => applyRoom(m.room));
net.on('left', () => { state.room = null; setScreen('home'); net.send({ t: 'listRooms' }); });
net.on('event', (m) => ui.toast(m.msg));

net.on('error', (m) => {
  ui.toast(m.message, true);
  if (state.screen === 'home') $('home-error').textContent = m.message;
});

net.on('state', (m) => {
  view.push(m.s);
  prediction.onSnapshot(m.s, state.id, net.rtt, performance.now());
  if (state.room) ui.renderHud(state.room, state.id, m.s);
  ui.renderScoreboard(
    m.s.p.map(([id, , , , , , goals, ownGoals]) => ({ id, goals, ownGoals })),
    state.roster,
  );
  ui.renderPassCounter(m.s.pa, state.room?.config.mustPass === true, m.s.pc);
  updateOverlay();
});

net.on('fx', (m) => {
  if (m.id !== state.id) return;
  if (m.dur > 0) state.fx.set(m.kind, { until: performance.now() + m.dur * 1000, at: performance.now() });
  else state.fx.delete(m.kind);
  renderMyFx();
});

net.on('goal', (m) => {
  const name = m.team === 'red' ? 'ROUGE' : 'BLEU';
  const who = m.scorer ? (m.own ? `Contre son camp (${m.scorer})` : m.scorer) : '';
  const sub = m.bonus > 0 ? `${who ? `${who} · ` : ''}+${m.bonus} pour les passes` : who;
  state.goalOverlay = { title: `BUT ${name} !`, sub, color: m.team === 'red' ? '#e74c3c' : '#3498db', goal: true };
  updateOverlay();
});

net.on('malade', (m) => {
  const now = performance.now();
  if (m.kind === 'fireball' && m.phase === 'start') {
    state.malade = { text: '🔥 Pluie de boules de feu !', until: now + 3000, count: false };
    ui.flashScreen();
  } else if (m.kind === 'snow' && m.phase === 'start') {
    state.malade = { text: '❄️ Tempête de neige : physique modifiée', until: now + m.dur * 1000, count: true };
    ui.flashScreen();
  }
});

net.on('close', () => {
  state.room = null;
  setScreen('home');
  ui.setBanner('Connexion perdue — reconnexion…');
  setTimeout(() => net.connect(), 2000);
});

// ---------- Actions de l'interface ----------

function getNick() {
  const nick = $('nick').value.trim();
  if (!nick) {
    $('home-error').textContent = 'Choisis un pseudo.';
    $('nick').focus();
    return null;
  }
  localStorage.setItem('izifoot.nick', nick);
  $('home-error').textContent = '';
  return nick;
}

function joinRoom(code) {
  const nick = getNick();
  if (nick) net.send({ t: 'join', code, nick });
}

function renderCreatePickers() {
  const sel = state.createSel;
  ui.renderPicker($('create-bonus-picker'), BONUS_TYPES, sel.bonuses, {
    title: 'Bonus actifs',
    onChange: (bonuses) => { sel.bonuses = bonuses; renderCreatePickers(); },
  });
  ui.renderPicker($('create-malade-picker'), MALADE_TYPES, sel.malade, {
    title: 'Bonus de malade (1 toutes les 30 à 40 s)',
    onChange: (malade) => { sel.malade = malade; renderCreatePickers(); },
  });
}
renderCreatePickers();

$('nick').value = localStorage.getItem('izifoot.nick') ?? '';

$('btn-create').addEventListener('click', () => {
  const nick = getNick();
  if (!nick) return;
  net.send({
    t: 'create',
    nick,
    name: $('room-name').value,
    duration: Number($('room-duration').value),
    switchInMatch: $('room-switch').checked,
    bonuses: state.createSel.bonuses,
    malade: state.createSel.malade,
    mustPass: $('room-pass').checked,
    passBonus: $('room-passbonus').checked,
  });
});

$('btn-join').addEventListener('click', () => joinRoom($('join-code').value));
$('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinRoom($('join-code').value); });
$('btn-refresh').addEventListener('click', () => net.send({ t: 'listRooms' }));

const leave = () => net.send({ t: 'leave' });
$('btn-leave-lobby').addEventListener('click', leave);
$('btn-leave-game').addEventListener('click', leave);

for (const team of ['red', 'blue']) {
  const pick = () => net.send({ t: 'team', team });
  $(`join-${team}`).addEventListener('click', pick);
  $(`hud-join-${team}`).addEventListener('click', pick);
}

$('btn-start').addEventListener('click', () => net.send({ t: 'start' }));
$('btn-replay').addEventListener('click', () => net.send({ t: 'replay' }));
$('btn-lobby').addEventListener('click', () => net.send({ t: 'lobby' }));

setInterval(() => {
  if (state.screen === 'game') renderMyFx();
}, 250);

setInterval(() => {
  if (state.screen === 'home' && net.connected) net.send({ t: 'listRooms' });
}, 3000);

// Le joueur local est affiché « dans le futur » alors que le ballon vient du passé :
// on avance le ballon de ~RTT/2 puis on le sort du joueur pour éviter qu'il ne le traverse.
function alignBall(sample, me, r, served) {
  const v = view.ballVelocity();
  const ahead = Math.min(100, (net.rtt ?? 0) / 2) + 60;
  let [bx, by] = sample.ball;
  const carried = Math.hypot(bx - served.x, by - served.y) <= r + BALL_R + PHYS.DRIBBLE_RANGE + 8;
  if (carried) {
    // En conduite, la balle garde sa position relative au joueur (extrapoler la ferait s'éloigner).
    bx = me.x + (bx - served.x);
    by = me.y + (by - served.y);
  } else if (v) {
    const ticks = (ahead / 1000) * TICK_RATE;
    bx += v.vx * ticks;
    by += v.vy * ticks;
  }
  const min = r + BALL_R;
  const dx = bx - me.x;
  const dy = by - me.y;
  const d = Math.hypot(dx, dy);
  if (d < min) {
    const nx = d > 0.001 ? dx / d : 1;
    const ny = d > 0.001 ? dy / d : 0;
    bx = me.x + nx * min;
    by = me.y + ny * min;
  }
  sample.ball = [bx, by];
}

function frame() {
  requestAnimationFrame(frame);
  if (state.screen !== 'game') return;

  const now = performance.now();
  const sample = view.sample();
  const me = sample?.players.find((p) => p.id === state.id);
  const predicted = prediction.update(now, view.latest, input.move, me);
  if (me && predicted) {
    const served = { x: me.x, y: me.y };
    me.x = predicted.x; me.y = predicted.y;
    alignBall(sample, predicted, prediction.body?.r ?? PLAYER_R, served);
  }
  if (me && !state.aimReady) {
    input.setAngle(me.a ?? 0);
    state.aimReady = true;
  }
  input.tick(now, me);

  const charge = input.charge(now);
  ui.renderPower(charge);

  const m = state.malade;
  if (m && now < m.until) {
    ui.showMalade(m.count ? `${m.text} · ${Math.ceil((m.until - now) / 1000)} s` : m.text);
  } else {
    state.malade = null;
    ui.showMalade(null);
  }

  renderer.draw(sample, state.roster, state.id, { angle: input.angle, charge }, {
    snowing: (view.latest?.sn ?? 0) > 0,
  });
}
requestAnimationFrame(frame);

net.connect();
