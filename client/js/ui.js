// Fonctions d'affichage DOM. Tout texte utilisateur passe par textContent (pas d'innerHTML).
import { BONUS_TYPES, MALADE_TYPES, PASS_LOCK } from '../shared/constants.js';

export const $ = (id) => document.getElementById(id);

const VIEWS = ['home', 'lobby', 'game'];
const TEAM_LABEL = { red: 'ROUGE', blue: 'BLEU' };
const STATUS_LABEL = {
  waiting: 'En attente',
  starting: 'Démarrage',
  playing: 'En cours',
  goal: 'En cours',
  finished: 'Terminée',
};

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function showView(name) {
  for (const v of VIEWS) $(`view-${v}`).classList.toggle('hidden', v !== name);
}

export function setBanner(text) {
  const b = $('banner');
  b.textContent = text ?? '';
  b.classList.toggle('hidden', !text);
}

export function toast(msg, isError = false) {
  const t = el('div', msg, isError ? 'toast error' : 'toast');
  $('toasts').append(t);
  setTimeout(() => t.remove(), 4000);
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function renderRooms(rooms, onJoin) {
  const list = $('room-list');
  list.replaceChildren();
  if (rooms.length === 0) {
    list.append(el('li', 'Aucune salle ouverte', 'empty'));
    return;
  }
  for (const r of rooms) {
    const li = el('li');
    const info = el('div');
    info.append(el('div', r.name), el('div', `${r.code} · ${STATUS_LABEL[r.status]} · ${r.red}R / ${r.blue}B`, 'meta'));
    const btn = el('button', 'Rejoindre', 'btn small');
    btn.addEventListener('click', () => onJoin(r.code));
    li.append(info, btn);
    list.append(li);
  }
}

function fillTeam(listEl, members, hostId, myId) {
  listEl.replaceChildren();
  for (const m of members) {
    const li = el('li', m.nick);
    if (m.id === myId) li.classList.add('me');
    if (m.id === hostId) li.append(el('span', 'hôte', 'tag'));
    listEl.append(li);
  }
}

export function myTeam(room, myId) {
  for (const t of ['red', 'blue']) if (room.teams[t].some((m) => m.id === myId)) return t;
  return null;
}

export function renderLobby(room, myId, onConfig) {
  const team = myTeam(room, myId);
  const isHost = room.hostId === myId;

  $('lobby-name').textContent = room.name;
  $('lobby-code').textContent = room.code;
  $('lobby-duration').textContent = `${room.config.durationS / 60} min`;

  $('rules-hint').textContent = isHost ? '(tu peux les modifier)' : '(lecture seule)';
  renderPicker($('lobby-bonus-picker'), BONUS_TYPES, room.config.bonuses, {
    title: 'Bonus actifs',
    disabled: !isHost,
    onChange: (bonuses) => onConfig({ bonuses, malade: room.config.malade, mustPass: room.config.mustPass }),
  });
  renderPicker($('lobby-malade-picker'), MALADE_TYPES, room.config.malade, {
    title: 'Bonus de malade (1 toutes les 30 à 40 s)',
    disabled: !isHost,
    onChange: (malade) => onConfig({ bonuses: room.config.bonuses, malade, mustPass: room.config.mustPass }),
  });
  const passBox = $('lobby-pass');
  passBox.checked = room.config.mustPass === true;
  passBox.disabled = !isHost;
  passBox.onchange = () => onConfig({
    bonuses: room.config.bonuses, malade: room.config.malade, mustPass: passBox.checked,
  });
  const chainBox = $('lobby-passbonus');
  chainBox.checked = room.config.passBonus === true;
  chainBox.disabled = !isHost;
  chainBox.onchange = () => onConfig({
    bonuses: room.config.bonuses, malade: room.config.malade, passBonus: chainBox.checked,
  });

  for (const t of ['red', 'blue']) {
    fillTeam($(`list-${t}`), room.teams[t], room.hostId, myId);
    $(`count-${t}`).textContent = `${room.teams[t].length}/${room.max}`;
    const btn = $(`join-${t}`);
    btn.disabled = team === t || room.teams[t].length >= room.max;
    btn.classList.toggle('selected', team === t);
    if (team === t) btn.textContent = 'Ton équipe';
    else if (room.teams[t].length >= room.max) btn.textContent = 'Équipe complète';
    else btn.textContent = t === 'red' ? 'Rejoindre Rouge' : 'Rejoindre Bleu';
  }

  $('btn-start').classList.toggle('hidden', !isHost);
  $('lobby-info').textContent = isHost
    ? 'Tu es l\'hôte : lance le match quand tout le monde est prêt.'
    : 'En attente du lancement par l\'hôte…';
}

/**
 * Cases à cocher pour choisir les bonus. onChange reçoit la nouvelle liste de clés.
 * types = BONUS_TYPES ou MALADE_TYPES ; selected = clés actives.
 */
export function renderPicker(container, types, selected, { title, disabled, onChange }) {
  container.replaceChildren();
  container.append(el('div', title, 'picker-title'));
  const grid = el('div', undefined, 'picker-grid');
  for (const [key, def] of Object.entries(types)) {
    const label = el('label', undefined, 'check picker-item');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = selected.includes(key);
    cb.disabled = Boolean(disabled);
    cb.addEventListener('change', () => {
      onChange(Object.keys(types).filter((k) => (k === key ? cb.checked : selected.includes(k))));
    });
    label.append(cb, el('span', `${def.icon} ${def.name}`));
    grid.append(label);
  }
  container.append(grid);
}

/** entries = [{ id, goals, ownGoals }] ; roster = Map id → { nick, team }. */
export function renderScoreboard(entries, roster) {
  const box = $('scoreboard');
  const teams = { red: [], blue: [] };
  for (const e of entries) {
    const r = roster.get(e.id);
    if (r) teams[r.team].push({ nick: r.nick, goals: e.goals, own: e.ownGoals });
  }
  for (const t of Object.values(teams)) t.sort((a, b) => (b.goals - b.own) - (a.goals - a.own) || a.nick.localeCompare(b.nick));

  const key = JSON.stringify(teams);
  if (box.dataset.key === key) return;
  box.dataset.key = key;

  box.replaceChildren();
  for (const team of ['red', 'blue']) {
    const col = el('div', undefined, `score-col ${team}`);
    col.append(el('div', TEAM_LABEL[team], 'score-title'));
    for (const p of teams[team]) {
      const row = el('div', undefined, 'score-row');
      row.append(el('span', p.nick, 'score-nick'));
      row.append(el('span', `+${p.goals}`, p.goals > 0 ? 'score-goals' : 'score-goals zero'));
      if (p.own > 0) row.append(el('span', `-${p.own}`, 'score-own'));
      col.append(row);
    }
    box.append(col);
  }
}

/** pa = [rouge, bleu] passes en cours (null si l'option est désactivée) ; pc = passes cumulées [rouge, bleu] (ou null). */
export function renderPassCounter(pa, mustPass, pc = null) {
  const box = $('pass-counter');
  const parts = [];
  if (mustPass && pa) {
    const max = PASS_LOCK.PASSES;
    parts.push(`Passes : ROUGE ${Math.min(pa[0], max)}/${max} · BLEU ${Math.min(pa[1], max)}/${max}`);
  }
  if (pc) parts.push(`Cumul : ROUGE +${pc[0]} · BLEU +${pc[1]}`);
  box.classList.toggle('hidden', parts.length === 0);
  const text = parts.join(' — ');
  if (box.textContent !== text) box.textContent = text;
}

/** Bannière d'événement de malade (texte ou null pour masquer). */
export function showMalade(text) {
  const b = $('malade-banner');
  if (!text) {
    b.classList.add('hidden');
    return;
  }
  if (b.textContent !== text) b.textContent = text;
  b.classList.remove('hidden');
}

/** Flash plein écran court, déclenché à l'impact ou au lancement d'un événement. */
export function flashScreen() {
  const f = $('malade-flash');
  f.classList.remove('hidden', 'play');
  void f.offsetWidth;
  f.classList.add('play');
  setTimeout(() => f.classList.add('hidden'), 900);
}

export function renderHud(room, myId, snap) {
  const team = myTeam(room, myId);
  $('hud-code').textContent = room.code;
  $('hud-red-count').textContent = `${room.teams.red.length}/${room.max}`;
  $('hud-blue-count').textContent = `${room.teams.blue.length}/${room.max}`;

  const canSwitch = room.config.switchInMatch && room.status !== 'finished';
  $('hud-join-red').classList.toggle('hidden', !canSwitch || team === 'red');
  $('hud-join-blue').classList.toggle('hidden', !canSwitch || team === 'blue');

  if (snap) {
    $('hud-red').textContent = snap.sc[0];
    $('hud-blue').textContent = snap.sc[1];
    $('hud-time').textContent = formatTime(snap.tl);
  }
}

/** items = [{ icon, label, secs }] */
export function renderFx(items) {
  const box = $('hud-fx');
  box.replaceChildren(...items.map((i) => el('span', `${i.icon} ${i.label} ${i.secs}s`, 'chip')));
}

/** charge : 0 à 1 */
export function renderPower(charge) {
  const fill = $('power-fill');
  fill.style.width = `${Math.round(charge * 100)}%`;
  fill.style.background = `hsl(${120 - 120 * charge}, 90%, 50%)`;
}

export function setPing(rtt) {
  $('hud-ping').textContent = rtt === null ? '-- ms' : `${rtt} ms`;
}

/** overlay = { title, sub, color, dim, actions } ou null. */
export function renderOverlay(overlay) {
  const o = $('overlay');
  o.classList.toggle('hidden', !overlay);
  if (!overlay) return;
  o.classList.toggle('dim', Boolean(overlay.dim));
  o.classList.toggle('goal', Boolean(overlay.goal));
  o.style.setProperty('--goal-color', overlay.color ?? '#fff');
  $('overlay-title').textContent = overlay.title;
  $('overlay-title').style.color = overlay.color ?? '#fff';
  $('overlay-sub').textContent = overlay.sub ?? '';
  $('overlay-actions').classList.toggle('hidden', !overlay.actions);
}

export function resultOverlay(room, myId, snap) {
  const [r, b] = snap.sc;
  const team = myTeam(room, myId);
  const winner = r === b ? null : r > b ? 'red' : 'blue';
  let title = 'ÉGALITÉ';
  if (winner) title = team === winner ? 'VICTOIRE !' : team ? 'DÉFAITE' : `VICTOIRE ${TEAM_LABEL[winner]}`;
  return {
    title,
    sub: `ROUGE ${r} — ${b} BLEU`,
    color: winner ? (winner === 'red' ? '#e74c3c' : '#3498db') : '#fff',
    dim: true,
    actions: room.hostId === myId,
  };
}
