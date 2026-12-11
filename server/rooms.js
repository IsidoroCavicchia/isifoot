import { randomInt } from 'node:crypto';
import { Match } from './game-state.js';
import {
  MAX_PER_TEAM, TEAMS, BONUS_TYPES, MALADE_TYPES,
} from '../shared/constants.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_BUFFERED = 64 * 1024;

const MALADE_MESSAGES = {
  'fireball:start': '🔥 Pluie de boules de feu sur le terrain !',
  'snow:start': '❄️ Tempête de neige sur le terrain !',
};

export function send(client, msg) {
  if (client.ws.readyState === 1) client.ws.send(JSON.stringify(msg));
}

export class Room {
  constructor(code, name, config) {
    this.code = code;
    this.name = name;
    this.config = config;
    this.members = new Map();
    this.hostId = null;
    this.match = new Match(config);
  }

  get size() {
    return this.members.size;
  }

  teamCount(team) {
    return this.match.teamCount(team);
  }

  /** Équipe la moins remplie qui a encore de la place, sinon null. */
  pickTeam() {
    const open = TEAMS.filter((t) => this.teamCount(t) < MAX_PER_TEAM);
    if (open.length === 0) return null;
    return open.reduce((a, b) => (this.teamCount(a) <= this.teamCount(b) ? a : b));
  }

  add(client, team) {
    client.room = this;
    client.team = team;
    client.input = null;
    this.members.set(client.id, client);
    this.match.addPlayer(client.id, team);
    if (this.hostId === null) this.hostId = client.id;
  }

  remove(client) {
    this.members.delete(client.id);
    this.match.removePlayer(client.id);
    client.room = null;
    client.team = null;
    if (this.hostId === client.id) {
      this.hostId = this.members.keys().next().value ?? null;
    }
  }

  info() {
    const teams = { red: [], blue: [] };
    for (const m of this.members.values()) teams[m.team].push({ id: m.id, nick: m.nick });
    return {
      code: this.code,
      name: this.name,
      status: this.match.state,
      hostId: this.hostId,
      config: {
        durationS: this.config.durationS,
        switchInMatch: this.config.switchInMatch,
        mustPass: this.config.mustPass,
        passBonus: this.config.passBonus,
        bonuses: this.config.bonuses,
        malade: this.config.malade,
      },
      max: MAX_PER_TEAM,
      teams,
      score: [this.match.score.red, this.match.score.blue],
    };
  }

  broadcast(msg) {
    const data = JSON.stringify(msg);
    for (const m of this.members.values()) {
      if (m.ws.readyState === 1) m.ws.send(data);
    }
  }

  broadcastInfo() {
    this.broadcast({ t: 'room', room: this.info() });
  }

  broadcastState() {
    // Snapshots distincts par équipe seulement quand un fantôme est actif.
    const split = this.match.hasHidden();
    const cache = new Map();
    for (const m of this.members.values()) {
      if (m.ws.readyState !== 1 || m.ws.bufferedAmount >= MAX_BUFFERED) continue;
      const key = split ? m.team : 'all';
      if (!cache.has(key)) {
        cache.set(key, JSON.stringify({ t: 'state', s: this.match.snapshot(split ? m.team : null) }));
      }
      m.ws.send(cache.get(key));
    }
  }

  update(dt) {
    const prev = this.match.state;
    const events = this.match.update(dt);

    for (const ev of events) {
      if (ev.type === 'goal') {
        const scorer = this.members.get(ev.scorerId);
        this.broadcast({
          t: 'goal',
          team: ev.team,
          scorer: scorer ? scorer.nick : null,
          own: ev.own,
          bonus: ev.bonus,
        });
      } else if (ev.type === 'malade') {
        this.broadcast({ t: 'malade', ...ev });
        const msg = MALADE_MESSAGES[`${ev.kind}:${ev.phase}`];
        if (msg) this.broadcast({ t: 'event', msg });
      } else if (ev.type === 'bonus') {
        const taker = this.members.get(ev.playerId);
        if (!taker) continue;
        const name = BONUS_TYPES[ev.bonus].name;
        this.broadcast({ t: 'event', msg: `${taker.nick} récupère : ${name}` });
        if (ev.fx) this.broadcast({ t: 'fx', id: ev.playerId, kind: ev.fx, dur: ev.dur });
      } else if (ev.type === 'transfer') {
        const from = this.members.get(ev.fromId);
        const to = this.members.get(ev.toId);
        this.broadcast({ t: 'fx', id: ev.fromId, kind: 'slow', dur: 0 });
        this.broadcast({ t: 'fx', id: ev.toId, kind: 'slow', dur: ev.dur });
        if (from && to) this.broadcast({ t: 'event', msg: `${from.nick} refile le poids à ${to.nick} !` });
      } else if (ev.type === 'freeze') {
        const from = this.members.get(ev.fromId);
        const to = this.members.get(ev.toId);
        this.broadcast({ t: 'fx', id: ev.fromId, kind: 'ice', dur: 0 });
        this.broadcast({ t: 'fx', id: ev.toId, kind: 'freeze', dur: ev.dur });
        if (from && to) this.broadcast({ t: 'event', msg: `${from.nick} gèle ${to.nick} !` });
      } else if (ev.type === 'shrink') {
        const from = this.members.get(ev.fromId);
        const to = this.members.get(ev.toId);
        this.broadcast({ t: 'fx', id: ev.fromId, kind: 'shrinker', dur: 0 });
        this.broadcast({ t: 'fx', id: ev.toId, kind: 'tiny', dur: ev.dur });
        if (from && to) this.broadcast({ t: 'event', msg: `${from.nick} miniaturise ${to.nick} !` });
      } else if (ev.type === 'eject') {
        const who = this.members.get(ev.playerId);
        const owner = ev.glove ? this.members.get(ev.otherId) : null;
        if (who && owner) this.broadcast({ t: 'event', msg: `${owner.nick} éjecte ${who.nick} d'un coup de gant !` });
        else if (who) this.broadcast({ t: 'event', msg: `${who.nick} est éjecté !` });
      } else if (ev.type === 'glove') {
        this.broadcast({ t: 'fx', id: ev.playerId, kind: 'glove', dur: 0 });
      }
    }

    if (this.match.state !== prev) {
      this.broadcastInfo();
      if (this.match.state === 'finished') this.broadcastState();
    }
  }
}

export class RoomRegistry {
  constructor(maxRooms = 100) {
    this.rooms = new Map();
    this.maxRooms = maxRooms;
  }

  create(name, config) {
    if (this.rooms.size >= this.maxRooms) return null;
    let code;
    do {
      code = Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, name, config);
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    return this.rooms.get(code);
  }

  delete(code) {
    this.rooms.delete(code);
  }

  list() {
    return [...this.rooms.values()].map((r) => ({
      code: r.code,
      name: r.name,
      status: r.match.state,
      players: r.size,
      red: r.teamCount('red'),
      blue: r.teamCount('blue'),
    }));
  }
}
