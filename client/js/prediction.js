// Prédiction locale du joueur : il est simulé immédiatement avec la même physique que le serveur,
// puis recalé à chaque snapshot en rejouant les inputs que le serveur n'a pas encore pris en compte.
import { PHYS, PLAYER_R, BALL_R, BONUS, FX_KINDS, TICK_RATE } from '../shared/constants.js';
import { createPlayerBody, stepPlayerSolo } from '../shared/physics.js';

const STEP = 1 / TICK_RATE;
const SNAP_DIST = 80; // au-delà : téléportation (remise en place, gros choc)
const BLEND = 0.35; // part de l'erreur corrigée à chaque snapshot
const MAX_INPUTS = 120;
const MAX_REPLAY_S = 1.5;

export class Prediction {
  constructor() {
    this.seq = 0;
    this.reset();
  }

  reset() {
    this.body = null;
    this.inputs = [];
    this.cur = { dx: 0, dy: 0, run: false };
    this.acc = 0;
    this.lastAt = 0;
    this.px = 0;
    this.py = 0;
    this.ball = null;
    this.others = [];
    this.icy = false;
  }

  /** Enregistre un input envoyé au serveur et retourne son numéro. */
  input(dx, dy, run, now = performance.now()) {
    const seq = ++this.seq;
    this.cur = { dx, dy, run };
    this.inputs.push({ seq, t: now, dx, dy, run });
    if (this.inputs.length > MAX_INPUTS) this.inputs.shift();
    if (this.body) Object.assign(this.body, this.cur);
    return seq;
  }

  onSnapshot(snap, myId, now) {
    this.ball = snap.b;
    this.icy = snap.sn > 0;
    this.others = snap.p.filter((p) => p[0] !== myId);

    const mine = snap.p.find((p) => p[0] === myId);
    if (!mine || snap.st !== 'playing') {
      this.body = null;
      return;
    }
    const [, x, y, , fx, , , , vx, vy, ack, held] = mine;

    const fresh = !this.body;
    if (fresh) {
      this.body = createPlayerBody(myId, x, y);
      Object.assign(this.body, this.cur);
      this.acc = 0;
      this.lastAt = now;
    }
    const body = this.body;
    this.applyFx(body, fx);
    if (fresh) {
      Object.assign(body, { vx, vy });
      this.px = x;
      this.py = y;
      return;
    }

    const target = this.replay({ x, y, vx, vy, fx }, ack, held, now);
    if (!target) return;
    const ex = target.x - body.x;
    const ey = target.y - body.y;
    if (Math.hypot(ex, ey) > SNAP_DIST) {
      body.x = target.x;
      body.y = target.y;
      this.px = target.x;
      this.py = target.y;
    } else {
      body.x += ex * BLEND;
      body.y += ey * BLEND;
      this.px += ex * BLEND;
      this.py += ey * BLEND;
    }
    body.vx = target.vx;
    body.vy = target.vy;
  }

  applyFx(body, mask) {
    const grown = (mask & FX_KINDS.grow.bit) !== 0;
    body.accMul = ((mask & FX_KINDS.speed.bit) ? BONUS.SPEED_MUL : 1) * ((mask & FX_KINDS.slow.bit) ? BONUS.SLOW_MUL : 1);
    body.r = PLAYER_R * (grown ? BONUS.GROW_MUL : 1);
    body.frozen = (mask & FX_KINDS.freeze.bit) !== 0;
  }

  // État serveur + inputs encore en vol = où sera le joueur quand l'input envoyé maintenant arrivera.
  replay(server, ack, held, now) {
    const i = this.inputs.findIndex((e) => e.seq === ack);
    if (i < 0) return this.inputs.length === 0 ? server : null;
    this.inputs = this.inputs.slice(i);

    const sim = createPlayerBody(0, server.x, server.y);
    Object.assign(sim, { vx: server.vx, vy: server.vy });
    this.applyFx(sim, server.fx);

    let budget = MAX_REPLAY_S;
    for (let k = 0; k < this.inputs.length && budget > 0; k++) {
      const e = this.inputs[k];
      const end = k + 1 < this.inputs.length ? this.inputs[k + 1].t : now;
      // L'input acquitté est déjà appliqué côté serveur pendant `held` ms.
      const dur = Math.min((end - e.t - (k === 0 ? held : 0)) / 1000, budget);
      if (dur <= 0) continue;
      budget -= dur;
      sim.dx = e.dx; sim.dy = e.dy; sim.run = e.run;
      for (let left = dur; left > 0; left -= STEP) this.stepBody(sim, Math.min(STEP, left));
    }
    return sim;
  }

  stepBody(body, dt) {
    const ball = this.ball;
    const carrying = ball && !body.frozen
      && Math.hypot(ball[0] - body.x, ball[1] - body.y) <= body.r + BALL_R + PHYS.DRIBBLE_RANGE;
    stepPlayerSolo(body, dt * PHYS.TIME_SCALE, this.icy, carrying);

    // Contact avec les autres joueurs : chacun cède la moitié du chevauchement, comme le serveur.
    for (const o of this.others) {
      const or = (o[4] & FX_KINDS.grow.bit) ? PLAYER_R * BONUS.GROW_MUL : PLAYER_R;
      const dx = body.x - o[1];
      const dy = body.y - o[2];
      const d = Math.hypot(dx, dy);
      const min = body.r + or;
      if (d === 0 || d >= min) continue;
      const push = (min - d) / 2 / d;
      body.x += dx * push;
      body.y += dy * push;
    }
  }

  /** À appeler à chaque frame d'affichage. */
  step(now) {
    const body = this.body;
    if (!body) return;
    this.acc += Math.min(0.1, (now - this.lastAt) / 1000);
    this.lastAt = now;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.px = body.x;
      this.py = body.y;
      this.stepBody(body, STEP);
    }
  }

  /** Position à afficher (interpolée entre deux pas), ou null si la prédiction est inactive. */
  position() {
    const body = this.body;
    if (!body) return null;
    const k = this.acc / STEP;
    return { x: this.px + (body.x - this.px) * k, y: this.py + (body.y - this.py) * k };
  }
}
