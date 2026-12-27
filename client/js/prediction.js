// Prédiction locale du joueur : le mouvement est simulé avec la physique partagée,
// puis recalé en douceur sur l'état autoritaire du serveur (réconciliation).
import { createPlayerBody, stepPlayerAlone } from '../shared/physics.js';
import { FX_KINDS, BONUS, PHYS, PLAYER_R, BALL_R, TICK_RATE } from '../shared/constants.js';

const STEP = 1 / TICK_RATE;
const MAX_FRAME = 0.1;
const SNAP_DIST = 80; // px : au-delà, on se recale d'un coup
const CORRECTION_RATE = 12; // 1/s : vitesse de résorption de l'écart
const HISTORY_MS = 1500;

export class Prediction {
  constructor() {
    this.reset();
  }

  reset() {
    this.body = null;
    this.history = [];
    this.err = { x: 0, y: 0 };
    this.acc = 0;
    this.last = null;
    this.ball = null;
    this.icy = false;
    this.playing = false;
  }

  /** Recale la simulation sur le snapshot serveur en comparant à la position prédite d'il y a ~1 RTT. */
  onSnapshot(snap, myId, rtt, now) {
    this.ball = { x: snap.b[0], y: snap.b[1], r: BALL_R, vx: 0, vy: 0 };
    this.icy = snap.sn > 0;
    this.playing = snap.st === 'playing';
    const mine = snap.p.find((p) => p[0] === myId);
    if (!mine) { this.body = null; return; }

    const [, sx, sy, , fx] = mine;
    if (!this.body) this.body = createPlayerBody(myId, sx, sy);
    this.applyFx(fx);

    if (!this.playing || this.body.frozen) {
      this.snapTo(sx, sy, now);
      return;
    }

    const past = this.positionAt(now - (rtt ?? 0));
    if (!past) { this.snapTo(sx, sy, now); return; }
    const ex = sx - past.x;
    const ey = sy - past.y;
    if (Math.hypot(ex, ey) > SNAP_DIST) this.snapTo(sx, sy, now);
    else this.err = { x: ex, y: ey };
  }

  /** Avance la prédiction ; retourne { x, y } à afficher pour le joueur local, ou null. */
  update(now, snap, move, fallback) {
    const b = this.body;
    if (!b) return null;
    if (this.last === null) this.last = now;
    const dt = Math.min(MAX_FRAME, (now - this.last) / 1000);
    this.last = now;

    if (!this.playing || b.frozen) {
      if (fallback) { b.x = fallback.x; b.y = fallback.y; }
      return { x: b.x, y: b.y };
    }

    b.dx = move.dx; b.dy = move.dy; b.run = move.run;
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      stepPlayerAlone(b, this.ball, STEP * PHYS.TIME_SCALE, this.icy);
      this.record(now);
    }

    const k = 1 - Math.exp(-dt * CORRECTION_RATE);
    const cx = this.err.x * k;
    const cy = this.err.y * k;
    this.err.x -= cx;
    this.err.y -= cy;
    this.shift(cx, cy);
    return { x: b.x, y: b.y };
  }

  applyFx(mask) {
    const b = this.body;
    const has = (kind) => (mask & FX_KINDS[kind].bit) !== 0;
    const scale = (has('grow') ? BONUS.GROW_MUL : 1) * (has('tiny') ? BONUS.TINY_MUL : 1);
    b.accMul = (has('speed') ? BONUS.SPEED_MUL : 1) * (has('slow') ? BONUS.SLOW_MUL : 1);
    b.r = PLAYER_R * scale;
    b.frozen = has('freeze');
  }

  snapTo(x, y, now) {
    const b = this.body;
    b.x = x; b.y = y;
    this.err = { x: 0, y: 0 };
    this.history = [{ t: now, x, y }];
  }

  record(now) {
    this.history.push({ t: now, x: this.body.x, y: this.body.y });
    while (this.history.length > 2 && now - this.history[0].t > HISTORY_MS) this.history.shift();
  }

  // La correction est répercutée dans l'historique pour ne pas être comptée deux fois.
  shift(dx, dy) {
    this.body.x += dx;
    this.body.y += dy;
    for (const h of this.history) { h.x += dx; h.y += dy; }
  }

  positionAt(t) {
    const h = this.history;
    if (h.length === 0) return null;
    if (t <= h[0].t) return h[0];
    if (t >= h[h.length - 1].t) return h[h.length - 1];
    let i = 0;
    while (h[i + 1].t < t) i++;
    const f = (t - h[i].t) / (h[i + 1].t - h[i].t);
    return { x: h[i].x + (h[i + 1].x - h[i].x) * f, y: h[i].y + (h[i + 1].y - h[i].y) * f };
  }
}
