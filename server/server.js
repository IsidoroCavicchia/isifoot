import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { RoomRegistry, send } from './rooms.js';
import {
  MAX_PER_TEAM, TEAMS, TICK_RATE, SNAPSHOT_RATE, BONUS_TYPES, MALADE_TYPES,
} from '../shared/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const SHARED_DIR = path.join(ROOT, 'shared');
const PORT = Number(process.env.PORT) || 3000;
// Hôtes (avec port éventuel) autorisés à ouvrir une connexion depuis une autre page, ex. "s381phpp1,s381phpp1.corp.local".
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// ---------- Serveur HTTP statique ----------

// Fichiers statiques gardés en mémoire (contenu, version gzip, ETag) : plus de lecture disque par requête.
const fileCache = new Map();

async function serveStatic(req, res) {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (pathname === '/') pathname = '/index.html';

    const isShared = pathname.startsWith('/shared/');
    const base = isShared ? SHARED_DIR : CLIENT_DIR;
    const rel = isShared ? pathname.slice('/shared/'.length) : pathname.slice(1);
    const file = path.resolve(base, rel);

    if (file !== base && !file.startsWith(base + path.sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    let entry = fileCache.get(file);
    if (!entry) {
      const data = await readFile(file);
      const ext = path.extname(file);
      const compressible = ext in MIME && ext !== '.png' && ext !== '.ico';
      entry = {
        data,
        gzip: compressible && data.length > 512 ? gzipSync(data) : null,
        etag: `"${createHash('sha1').update(data).digest('base64url')}"`,
        type: MIME[ext] ?? 'application/octet-stream',
      };
      fileCache.set(file, entry);
    }
    const headers = {
      'Content-Type': entry.type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
      ETag: entry.etag,
      Vary: 'Accept-Encoding',
    };
    if (req.headers['if-none-match'] === entry.etag) {
      res.writeHead(304, headers).end();
      return;
    }
    let body = entry.data;
    if (entry.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
      body = entry.gzip;
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405).end();
    return;
  }
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok');
    return;
  }
  serveStatic(req, res);
});

// ---------- WebSocket ----------

const registry = new RoomRegistry();
const MAX_CONNECTIONS = 500;
let nextId = 1;
let connections = 0;

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 1024,
  verifyClient: ({ origin, req }) => {
    if (!origin) return true;
    try {
      const host = new URL(origin).host.toLowerCase();
      return host === req.headers.host || ALLOWED_ORIGINS.includes(host);
    } catch {
      return false;
    }
  },
});

function cleanNick(value) {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const nick = value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16);
  return nick.length >= 1 ? nick : null;
}

function error(client, message) {
  send(client, { t: 'error', message });
}

function joinRoom(client, room) {
  const team = room.pickTeam();
  if (!team) return error(client, 'Salle pleine (22/22).');
  room.add(client, team);
  send(client, { t: 'joined', room: room.info() });
  room.broadcastInfo();
  room.broadcast({ t: 'event', msg: `${client.nick} a rejoint l'équipe ${team === 'red' ? 'Rouge' : 'Bleue'}.` });
  if (room.match.state !== 'waiting') room.broadcastState();
}

function leaveRoom(client) {
  const room = client.room;
  if (!room) return;
  room.remove(client);
  if (room.size === 0) {
    registry.delete(room.code);
    return;
  }
  room.broadcast({ t: 'event', msg: `${client.nick} a quitté la salle.` });
  room.broadcastInfo();
}

const pickKinds = (list, all) => (Array.isArray(list)
  ? list.filter((k) => typeof k === 'string' && Object.hasOwn(all, k))
  : Object.keys(all));

const handlers = {
  ping(client, m) {
    send(client, { t: 'pong', c: typeof m.c === 'number' ? m.c : 0 });
  },

  listRooms(client) {
    send(client, { t: 'rooms', rooms: registry.list() });
  },

  create(client, m) {
    if (client.room) return error(client, 'Déjà dans une salle.');
    const nick = cleanNick(m.nick);
    if (!nick) return error(client, 'Pseudo invalide (1 à 16 caractères).');
    client.nick = nick;

    const minutes = Number(m.duration);
    const durationS = Number.isInteger(minutes) && minutes >= 1 && minutes <= 10 ? minutes * 60 : 300;
    const name = cleanNick(m.name)?.slice(0, 24) ?? `Salle de ${nick}`;
    const bonuses = pickKinds(m.bonuses, BONUS_TYPES);
    const malade = pickKinds(m.malade, MALADE_TYPES);
    const room = registry.create(name, {
      durationS, switchInMatch: m.switchInMatch === true, mustPass: m.mustPass === true, passBonus: m.passBonus === true, bonuses, malade,
    });
    if (!room) return error(client, 'Trop de salles ouvertes, réessaie plus tard.');
    joinRoom(client, room);
  },

  join(client, m) {
    if (client.room) return error(client, 'Déjà dans une salle.');
    const nick = cleanNick(m.nick);
    if (!nick) return error(client, 'Pseudo invalide (1 à 16 caractères).');
    const code = typeof m.code === 'string' ? m.code.trim().toUpperCase() : '';
    const room = /^[A-Z0-9]{5}$/.test(code) ? registry.get(code) : null;
    if (!room) return error(client, 'Salle introuvable.');
    client.nick = nick;
    joinRoom(client, room);
  },

  leave(client) {
    leaveRoom(client);
    send(client, { t: 'left' });
  },

  team(client, m) {
    const room = client.room;
    if (!room) return;
    if (!TEAMS.includes(m.team)) return error(client, 'Équipe invalide.');
    if (m.team === client.team) return;

    const state = room.match.state;
    const allowed = state === 'waiting' || (room.config.switchInMatch && state !== 'finished');
    if (!allowed) return error(client, "Changement d'équipe impossible pendant le match.");
    if (room.teamCount(m.team) >= MAX_PER_TEAM) {
      return error(client, `L'équipe ${m.team === 'red' ? 'Rouge' : 'Bleue'} est complète (${MAX_PER_TEAM}/${MAX_PER_TEAM}).`);
    }

    client.team = m.team;
    room.match.setTeam(client.id, m.team);
    room.broadcastInfo();
  },

  start(client) {
    const room = client.room;
    if (!room || room.hostId !== client.id) return error(client, "Seul l'hôte peut démarrer.");
    if (room.match.state !== 'waiting') return;
    room.match.start();
    room.broadcastInfo();
  },

  replay(client) {
    const room = client.room;
    if (!room || room.hostId !== client.id) return error(client, "Seul l'hôte peut relancer.");
    if (room.match.state !== 'finished') return;
    room.match.start();
    room.broadcastInfo();
  },

  lobby(client) {
    const room = client.room;
    if (!room || room.hostId !== client.id) return error(client, "Seul l'hôte peut retourner au lobby.");
    if (room.match.state !== 'finished') return;
    room.match.toLobby();
    room.broadcastInfo();
  },

  config(client, m) {
    const room = client.room;
    if (!room || room.hostId !== client.id) return error(client, "Seul l'hôte peut modifier la configuration.");
    if (room.match.state !== 'waiting') return error(client, 'Configuration verrouillée pendant le match.');
    room.config.bonuses = pickKinds(m.bonuses, BONUS_TYPES);
    room.config.malade = pickKinds(m.malade, MALADE_TYPES);
    if (typeof m.mustPass === 'boolean') room.config.mustPass = m.mustPass;
    if (typeof m.passBonus === 'boolean') room.config.passBonus = m.passBonus;
    room.broadcastInfo();
  },

  input(client, m) {
    const room = client.room;
    if (!room) return;
    const clamp = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
    const angle = typeof m.a === 'number' && Number.isFinite(m.a) ? Math.atan2(Math.sin(m.a), Math.cos(m.a)) : null;
    room.match.setInput(client.id, clamp(m.dx), clamp(m.dy), m.kick === true, angle, m.run === true);
  },
};

wss.on('connection', (ws) => {
  if (connections >= MAX_CONNECTIONS) {
    ws.close(1013, 'Serveur plein');
    return;
  }
  connections++;

  const client = {
    id: nextId++, ws, nick: '', room: null, team: null,
    tokens: 60, lastRefill: Date.now(), drops: 0,
  };
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  send(client, { t: 'hello', id: client.id });

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;

    // Seau de jetons : 60 msg/s en moyenne, rafales de 60.
    const now = Date.now();
    client.tokens = Math.min(60, client.tokens + ((now - client.lastRefill) / 1000) * 60);
    client.lastRefill = now;
    if (client.tokens < 1) {
      if (++client.drops > 300) ws.terminate();
      return;
    }
    client.tokens -= 1;

    let msg;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
    if (!Object.hasOwn(handlers, msg.t)) return;
    handlers[msg.t](client, msg);
  });

  ws.on('close', () => {
    connections--;
    leaveRoom(client);
  });
  ws.on('error', () => ws.terminate());
});

// Détection des connexions mortes.
setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 15000);

// ---------- Boucle de jeu à pas fixe ----------

const STEP_MS = 1000 / TICK_RATE;
const SNAPSHOT_EVERY = Math.round(TICK_RATE / SNAPSHOT_RATE);
let last = performance.now();
let acc = 0;
let tick = 0;

setInterval(() => {
  const now = performance.now();
  acc += Math.min(now - last, 250);
  last = now;

  while (acc >= STEP_MS) {
    acc -= STEP_MS;
    tick++;
    for (const room of registry.rooms.values()) {
      const state = room.match.state;
      if (state === 'waiting' || state === 'finished') continue;
      room.update(STEP_MS / 1000);
      if (tick % SNAPSHOT_EVERY === 0) room.broadcastState();
    }
  }
}, 8);

server.listen(PORT, () => {
  console.log(`Izi Foot : http://localhost:${PORT}`);
});

// Railway envoie SIGTERM à chaque redéploiement.
process.on('SIGTERM', () => {
  for (const ws of wss.clients) ws.close(1001, 'Redémarrage');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});
