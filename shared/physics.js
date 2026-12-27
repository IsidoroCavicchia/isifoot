import {
  FIELD, PLAYER_R, BALL_R, POST_R, PHYS, SNOW_DAMP,
} from './constants.js';

const { W, H, GOAL_DEPTH, CORNER_R } = FIELD;

function createPost() {
  return { x: 0, y: 0, vx: 0, vy: 0, r: POST_R, invMass: 0 };
}

/** Cages gauche (rouge) et droite (bleu) ; leur largeur peut changer en cours de match. */
export function createGoals() {
  const goals = {
    left: { top: 0, bottom: 0, locked: false },
    right: { top: 0, bottom: 0, locked: false },
    posts: [createPost(), createPost(), createPost(), createPost()],
  };
  setGoalWidth(goals, 'left', FIELD.GOAL_W);
  setGoalWidth(goals, 'right', FIELD.GOAL_W);
  return goals;
}

export function setGoalWidth(goals, side, width) {
  const g = goals[side];
  g.top = (H - width) / 2;
  g.bottom = g.top + width;
  const i = side === 'left' ? 0 : 2;
  const x = side === 'left' ? 0 : W;
  Object.assign(goals.posts[i], { x, y: g.top });
  Object.assign(goals.posts[i + 1], { x, y: g.bottom });
}

export function createPlayerBody(id, x = 0, y = 0) {
  return {
    id, x, y, vx: 0, vy: 0, r: PLAYER_R, invMass: PHYS.PLAYER_INV_MASS,
    dx: 0, dy: 0, run: false, kick: false, kickCd: 0, accMul: 1, kickMul: 1,
    angle: 0, charge: 0, shot: null, frozen: false, knock: false, noBall: 0,
  };
}

export function createBall() {
  return { x: W / 2, y: H / 2, vx: 0, vy: 0, r: BALL_R, invMass: PHYS.BALL_INV_MASS };
}

function collideCircles(a, b, e) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const min = a.r + b.r;
  const d2 = dx * dx + dy * dy;
  if (d2 >= min * min) return false;

  const d = Math.sqrt(d2);
  const nx = d === 0 ? 1 : dx / d;
  const ny = d === 0 ? 0 : dy / d;
  const inv = a.invMass + b.invMass;
  if (inv === 0) return true;

  const pen = min - d;
  a.x -= nx * pen * (a.invMass / inv);
  a.y -= ny * pen * (a.invMass / inv);
  b.x += nx * pen * (b.invMass / inv);
  b.y += ny * pen * (b.invMass / inv);

  const rvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rvn < 0) {
    const j = (-(1 + e) * rvn) / inv;
    a.vx -= j * a.invMass * nx;
    a.vy -= j * a.invMass * ny;
    b.vx += j * b.invMass * nx;
    b.vy += j * b.invMass * ny;
  }
  return true;
}

function roundCorners(b, e) {
  const cx = b.x < CORNER_R ? CORNER_R : b.x > W - CORNER_R ? W - CORNER_R : null;
  const cy = b.y < CORNER_R ? CORNER_R : b.y > H - CORNER_R ? H - CORNER_R : null;
  if (cx === null || cy === null) return;

  const dx = b.x - cx;
  const dy = b.y - cy;
  const d = Math.hypot(dx, dy);
  const max = CORNER_R - b.r;
  if (d <= max || d === 0) return;

  const nx = dx / d;
  const ny = dy / d;
  b.x = cx + nx * max;
  b.y = cy + ny * max;
  const vn = b.vx * nx + b.vy * ny;
  if (vn > 0) {
    b.vx -= (1 + e) * vn * nx;
    b.vy -= (1 + e) * vn * ny;
  }
}

function playerWalls(p) {
  const r = p.r;
  if (p.x < r) { p.x = r; p.vx = 0; }
  if (p.x > W - r) { p.x = W - r; p.vx = 0; }
  if (p.y < r) { p.y = r; p.vy = 0; }
  if (p.y > H - r) { p.y = H - r; p.vy = 0; }
  roundCorners(p, 0);
}

function ballWalls(b, goals) {
  const r = b.r;
  const e = PHYS.BALL_WALL_E;

  // Une cage verrouillée est fermée même si le ballon l'a franchie en un seul pas.
  if ((b.x < 0 && !goals.left.locked) || (b.x > W && !goals.right.locked)) {
    // Le centre du ballon est dans la cage : couloir fermé par les montants et le fond.
    const g = b.x < 0 ? goals.left : goals.right;
    const top = g.top + r;
    const bottom = g.bottom - r;
    if (b.y < top) { b.y = top; if (b.vy < 0) b.vy = -b.vy * e; }
    if (b.y > bottom) { b.y = bottom; if (b.vy > 0) b.vy = -b.vy * e; }
    const minX = -GOAL_DEPTH + r;
    const maxX = W + GOAL_DEPTH - r;
    if (b.x < minX) { b.x = minX; if (b.vx < 0) b.vx = -b.vx * e; }
    if (b.x > maxX) { b.x = maxX; if (b.vx > 0) b.vx = -b.vx * e; }
    return;
  }

  if (b.y < r) { b.y = r; if (b.vy < 0) b.vy = -b.vy * e; }
  if (b.y > H - r) { b.y = H - r; if (b.vy > 0) b.vy = -b.vy * e; }

  // Une cage verrouillée (passe obligatoire) a son ouverture fermée par un mur.
  const inLeftMouth = !goals.left.locked && b.y > goals.left.top && b.y < goals.left.bottom;
  const inRightMouth = !goals.right.locked && b.y > goals.right.top && b.y < goals.right.bottom;
  if (!inLeftMouth && b.x < r) { b.x = r; if (b.vx < 0) b.vx = -b.vx * e; }
  if (!inRightMouth && b.x > W - r) { b.x = W - r; if (b.vx > 0) b.vx = -b.vx * e; }
  roundCorners(b, e);
}

function knock(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  to.vx += (dx / d) * PHYS.KNOCK_SPEED;
  to.vy += (dy / d) * PHYS.KNOCK_SPEED;
}

function movePlayer(p, dt, pDamp, carryMul) {
  let ix = p.dx;
  let iy = p.dy;
  const len = Math.hypot(ix, iy);
  if (len > 1) { ix /= len; iy /= len; }
  const acc = PHYS.PLAYER_ACC * (p.run ? 1 : PHYS.WALK_MUL) * p.accMul * carryMul * dt;
  const damp = len === 0 ? Math.min(pDamp, Math.pow(PHYS.PLAYER_STOP_DAMP, dt * 60)) : pDamp;
  p.vx = (p.vx + ix * acc) * damp;
  p.vy = (p.vy + iy * acc) * damp;
}

/** Vrai si le ballon est au contact du joueur (conduite de balle). */
function isCarrying(p, ball) {
  return !p.frozen && p.noBall <= 0 && Math.hypot(ball.x - p.x, ball.y - p.y) <= p.r + ball.r + PHYS.DRIBBLE_RANGE;
}

/** Vrai si la balle est à portée de tir, devant le joueur (sans tenir compte du cooldown). */
export function canKick(p, ball) {
  const dx = ball.x - p.x;
  const dy = ball.y - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist > p.r + ball.r + PHYS.KICK_RANGE) return false;

  const fx = Math.cos(p.angle);
  const fy = Math.sin(p.angle);
  return !(dist > 0 && (dx * fx + dy * fy) / dist < 0);
}

/** Tir déclenché au relâchement : dans la direction du joueur, puissance selon la charge. */
function tryKick(p, ball) {
  const power = p.shot;
  p.shot = null;
  if (power === null || p.noBall > 0 || p.kickCd > 0 || !canKick(p, ball)) return false;

  const fx = Math.cos(p.angle);
  const fy = Math.sin(p.angle);
  const speed = (PHYS.KICK_MIN + (PHYS.KICK_MAX - PHYS.KICK_MIN) * power) * p.kickMul;
  ball.vx += fx * speed;
  ball.vy += fy * speed;
  p.kickCd = PHYS.KICK_COOLDOWN;
  return true;
}

// Le ballon reste collé devant le joueur, dans le sens de sa course (ou de sa direction s'il est arrêté).
// Si le ballon est derrière lui, il est contourné sur le côté pour repasser devant.
function dribble(p, ball, dt) {
  if (p.frozen || p.noBall > 0 || p.kickCd > 0.1) return;
  const dx = ball.x - p.x;
  const dy = ball.y - p.y;
  const touch = p.r + ball.r;
  const dist = Math.hypot(dx, dy);
  if (dist > touch + PHYS.DRIBBLE_RANGE || dist === 0) return;

  let fx = Math.cos(p.angle);
  let fy = Math.sin(p.angle);
  const run = Math.hypot(p.vx, p.vy);
  if (run > PHYS.RUN_DIR_MIN_SPEED) {
    fx = p.vx / run;
    fy = p.vy / run;
  }
  let ax = (p.vx - ball.vx) * PHYS.DRIBBLE_DAMP;
  let ay = (p.vy - ball.vy) * PHYS.DRIBBLE_DAMP;
  if ((dx * fx + dy * fy) / dist > -0.2) {
    ax += (p.x + fx * touch - ball.x) * PHYS.DRIBBLE_STIFF;
    ay += (p.y + fy * touch - ball.y) * PHYS.DRIBBLE_STIFF;
  } else {
    const px = -fy;
    const py = fx;
    const side = (dx * px + dy * py) >= 0 ? 1 : -1;
    const nx = dx / dist;
    const ny = dy / dist;
    ax += side * px * PHYS.DRIBBLE_ORBIT + (p.x + nx * touch - ball.x) * PHYS.DRIBBLE_STIFF;
    ay += side * py * PHYS.DRIBBLE_ORBIT + (p.y + ny * touch - ball.y) * PHYS.DRIBBLE_STIFF;
  }
  ball.vx += ax * dt;
  ball.vy += ay * dt;
}

/** Mouvement d'un seul joueur (sans collisions avec les autres) : sert à la prédiction côté client. */
export function stepPlayerAlone(p, ball, dt, icy = false) {
  if (p.frozen) { p.vx = 0; p.vy = 0; return; }
  const pDamp = Math.pow(icy ? SNOW_DAMP.player : PHYS.PLAYER_DAMP, dt * 60);
  const carryMul = isCarrying(p, ball) ? PHYS.CARRIER_SPEED_MUL : 1;
  movePlayer(p, dt, pDamp, carryMul);
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  playerWalls(p);
}

/**
 * Avance la simulation de `dt` secondes.
 * `icy` : terrain enneigé (frottements réduits). Retourne le dernier joueur ayant touché le ballon pendant ce pas (ou null).
 */
export function stepWorld(players, ball, dt, goals, icy = false) {
  const pDamp = Math.pow(icy ? SNOW_DAMP.player : PHYS.PLAYER_DAMP, dt * 60);
  const bDamp = Math.pow(icy ? SNOW_DAMP.ball : PHYS.BALL_DAMP, dt * 60);
  let touched = null;

  for (const p of players) {
    p.kickCd = Math.max(0, p.kickCd - dt);
    p.noBall = Math.max(0, p.noBall - dt);
    if (p.frozen) {
      p.vx = 0; p.vy = 0; p.shot = null; p.charge = 0;
      continue;
    }
    if (p.kick) p.charge = Math.min(1, p.charge + dt / PHYS.CHARGE_TIME);
    const carryMul = isCarrying(p, ball) ? PHYS.CARRIER_SPEED_MUL : 1;
    movePlayer(p, dt, pDamp, carryMul);
    if (tryKick(p, ball)) touched = p;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }

  ball.vx *= bDamp;
  ball.vy *= bDamp;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      if (!collideCircles(a, b, PHYS.PLAYER_PLAYER_E)) continue;
      if (a.knock) knock(a, b);
      if (b.knock) knock(b, a);
    }
  }
  for (const p of players) playerWalls(p);

  for (const p of players) {
    if (collideCircles(p, ball, PHYS.PLAYER_BALL_E) && p.noBall <= 0) touched = p;
  }
  for (const p of players) dribble(p, ball, dt);
  for (const post of goals.posts) collideCircles(post, ball, PHYS.POST_E);

  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed > PHYS.BALL_MAX_SPEED) {
    const k = PHYS.BALL_MAX_SPEED / speed;
    ball.vx *= k;
    ball.vy *= k;
  }
  ballWalls(ball, goals);

  return touched;
}
