// Tampon de snapshots serveur + interpolation (rendu légèrement dans le passé).
const INTERP_DELAY_MS = 60;
const MAX_BUFFER = 24;

export class GameView {
  constructor() {
    this.buffer = [];
    this.latest = null;
  }

  reset() {
    this.buffer = [];
    this.latest = null;
  }

  push(snap) {
    this.latest = snap;
    this.buffer.push({ at: performance.now(), snap });
    if (this.buffer.length > MAX_BUFFER) this.buffer.shift();
  }

  /** Retourne { ball: [x, y], players: [{ id, x, y, k }] } ou null. */
  sample() {
    const buf = this.buffer;
    if (buf.length === 0) return null;

    const target = performance.now() - INTERP_DELAY_MS;
    if (target <= buf[0].at) return this.frame(buf[0].snap);
    if (target >= buf[buf.length - 1].at) return this.frame(buf[buf.length - 1].snap);

    let i = 0;
    while (buf[i + 1].at < target) i++;
    const a = buf[i];
    const b = buf[i + 1];
    const t = (target - a.at) / (b.at - a.at);

    const prev = new Map(a.snap.p.map((p) => [p[0], p]));
    return {
      ball: [lerp(a.snap.b[0], b.snap.b[0], t), lerp(a.snap.b[1], b.snap.b[1], t)],
      sn: b.snap.sn,
      bonuses: b.snap.bo,
      gw: b.snap.gw,
      fb: b.snap.fb,
      gl: b.snap.gl,
      pa: b.snap.pa,
      lk: b.snap.lk,
      ko: b.snap.ko,
      players: b.snap.p.map(([id, x, y, k, fx, ang, goals, ownGoals]) => {
        const o = prev.get(id);
        if (!o) return { id, x, y, k, fx, a: ang, goals, ownGoals };
        return {
          id, x: lerp(o[1], x, t), y: lerp(o[2], y, t), k, fx,
          a: lerpAngle(o[5], ang, t), goals, ownGoals,
        };
      }),
    };
  }

  /** Vitesse du ballon (px par snapshot) estimée sur les deux derniers snapshots, ou null. */
  ballVelocity() {
    const n = this.buffer.length;
    if (n < 2) return null;
    const a = this.buffer[n - 2].snap.b;
    const b = this.buffer[n - 1].snap.b;
    return { vx: b[0] - a[0], vy: b[1] - a[1] };
  }

  frame(snap) {
    return {
      ball: snap.b,
      sn: snap.sn,
      bonuses: snap.bo,
      gw: snap.gw,
      fb: snap.fb,
      gl: snap.gl,
      pa: snap.pa,
      lk: snap.lk,
      ko: snap.ko,
      players: snap.p.map(([id, x, y, k, fx, a, goals, ownGoals]) => ({ id, x, y, k, fx, a, goals, ownGoals })),
    };
  }
}

function lerpAngle(a, b, t) {
  const diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * t;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}
