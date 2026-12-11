import {
  FIELD, PLAYER_R, BALL_R, POST_R, BONUS, BONUS_TYPES, FX_KINDS, KICKOFF, GLOVE,
} from '../shared/constants.js';

const COLORS = { red: '#e74c3c', blue: '#3498db' };
const MARGIN = 30;
const BOARD_COL = 215;
const { W, H, GOAL_DEPTH, CORNER_R } = FIELD;
const DECOR = { x0: -450, y0: -200, w: W + 900, h: H + 400 };
const CROWD = ['#e74c3c', '#3498db', '#f1c40f', '#ecf0f1', '#e67e22', '#9b59b6', '#2ecc71', '#ff9ff3', '#7f8c8d'];
const SNOW_FLAKES = 140;

/** Tribunes, spectateurs et projecteurs autour du terrain, dessinés une seule fois hors écran. */
function buildDecor() {
  const canvas = document.createElement('canvas');
  canvas.width = DECOR.w;
  canvas.height = DECOR.h;
  const g = canvas.getContext('2d');
  g.translate(-DECOR.x0, -DECOR.y0);

  g.fillStyle = '#0b1119';
  g.fillRect(DECOR.x0, DECOR.y0, DECOR.w, DECOR.h);
  g.fillStyle = '#143d27';
  g.fillRect(-GOAL_DEPTH - 30, -30, W + 2 * (GOAL_DEPTH + 30), H + 60);

  for (let i = 0; i < 5; i++) drawTier(g, -40, -30 - (i + 1) * 18, W + 80, 18, i, true);
  for (let i = 0; i < 5; i++) drawTier(g, -40, H + 30 + i * 18, W + 80, 18, i, true);
  for (let i = 0; i < 4; i++) drawTier(g, -GOAL_DEPTH - 40 - (i + 1) * 18, -40, 18, H + 80, i, false);
  for (let i = 0; i < 4; i++) drawTier(g, W + GOAL_DEPTH + 40 + i * 18, -40, 18, H + 80, i, false);

  for (const [x, y] of [[-180, -170], [W + 180, -170], [-180, H + 170], [W + 180, H + 170]]) {
    g.fillStyle = '#2b3442';
    g.fillRect(x - 6, y - 10, 12, 20);
    const glow = g.createRadialGradient(x, y, 0, x, y, 140);
    glow.addColorStop(0, 'rgba(255,250,220,0.35)');
    glow.addColorStop(1, 'rgba(255,250,220,0)');
    g.fillStyle = glow;
    g.fillRect(x - 140, y - 140, 280, 280);
  }
  return canvas;
}

function drawTier(g, x, y, w, h, row, horizontal) {
  g.fillStyle = row % 2 ? '#2a3a52' : '#334661';
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  if (horizontal) g.fillRect(x, y + h - 2, w, 2);
  else g.fillRect(x + w - 2, y, 2, h);

  const len = horizontal ? w : h;
  for (let s = 4; s < len; s += 9) {
    if (Math.random() < 0.2) continue;
    g.fillStyle = CROWD[Math.floor(Math.random() * CROWD.length)];
    const jitter = Math.random() * 3;
    const cx = horizontal ? x + s + jitter : x + w * 0.45 + Math.random() * 3;
    const cy = horizontal ? y + h * 0.45 + Math.random() * 2 : y + s + jitter;
    g.beginPath();
    g.arc(cx, cy, 3.2, 0, Math.PI * 2);
    g.fill();
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.scale = 1;
    this.offX = 0;
    this.offY = 0;
    this.dpr = 1;
    this.walk = new Map();
    this.decor = buildDecor();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  toWorld(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.offX) / this.scale,
      y: (clientY - rect.top - this.offY) / this.scale,
    };
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    this.dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    // Colonne réservée à gauche pour le tableau des scores : le terrain n'y empiète pas.
    // Sur écran tactile le tableau est masqué : on récupère toute la largeur.
    const boardCol = window.matchMedia('(pointer: coarse)').matches ? 0 : BOARD_COL;
    const area = w - boardCol;
    this.scale = Math.min(area / (W + 2 * (GOAL_DEPTH + MARGIN)), h / (H + 2 * MARGIN));
    this.offX = boardCol + (area - W * this.scale) / 2;
    this.offY = (h - H * this.scale) / 2;
  }

  /**
   * aim : { angle, charge } du joueur local (visée immédiate, sans attendre le serveur).
   * fx : { snowing } pour l'effet neige.
   */
  draw(frame, roster, myId, aim, fx) {
    const { ctx, dpr } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b1119';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * this.scale, 0, 0, dpr * this.scale, dpr * this.offX, dpr * this.offY);

    ctx.drawImage(this.decor, DECOR.x0, DECOR.y0);
    this.drawField(frame?.gw ?? [FIELD.GOAL_W, FIELD.GOAL_W]);
    if (!frame) return;

    for (const bonus of frame.bonuses ?? []) this.drawBonus(bonus);
    for (const p of frame.players) {
      const info = roster.get(p.id);
      if (info) this.drawPlayer(p, info, p.id === myId ? aim : null);
    }
    this.drawBall(frame.ball);
    for (const fireball of frame.fb ?? []) this.drawFireball(fireball);
    for (const glove of frame.gl ?? []) this.drawGlove(glove[1], glove[2], glove[3]);
    if (frame.lk) this.drawLocks(frame.lk, frame.gw ?? [FIELD.GOAL_W, FIELD.GOAL_W]);
    if (frame.ko) this.drawKickoff(frame.ko, frame.pa != null);

    if (fx.snowing) this.drawSnow(performance.now());
  }

  drawGlove(x, y, angle) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#c0392b';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, GLOVE.R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fillRect(-GLOVE.R - 4, -GLOVE.R * 0.5, 6, GLOVE.R);
    ctx.restore();
  }

  drawFireball([, x, y, r]) {
    const { ctx } = this;
    const pulse = 1 + Math.sin(performance.now() / 90) * 0.1;
    const radius = r * pulse;
    const glow = ctx.createRadialGradient(x, y, 0, x, y, radius * 2.2);
    glow.addColorStop(0, 'rgba(255,200,80,0.8)');
    glow.addColorStop(0.5, 'rgba(255,90,0,0.35)');
    glow.addColorStop(1, 'rgba(255,60,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, radius * 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ff6a00';
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  /** Rond central du coup d'envoi (couleur de l'équipe qui le donne) et consigne de passe. */
  drawKickoff(team, mustPass) {
    const { ctx } = this;
    const color = COLORS[team];
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, KICKOFF.CIRCLE_R, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    const label = `COUP D'ENVOI ${team === 'red' ? 'ROUGE' : 'BLEU'}`;
    ctx.fillText(mustPass ? `${label} : passe obligatoire` : label, W / 2, H / 2 - KICKOFF.CIRCLE_R - 14);
    ctx.restore();
  }

  /** Mur de verrouillage devant chaque cage tant que la passe obligatoire n'est pas remplie. */
  drawLocks([leftLocked, rightLocked], gw) {
    const { ctx } = this;
    const lines = [[0, gw[0], leftLocked], [W, gw[1], rightLocked]];
    for (const [x, width, locked] of lines) {
      if (!locked) continue;
      const top = (H - width) / 2;
      ctx.fillStyle = '#c9d1d9';
      ctx.fillRect(x - 4, top - 4, 8, width + 8);
      ctx.fillStyle = '#4b5563';
      for (let y = top; y < top + width; y += 14) ctx.fillRect(x - 4, y, 8, 6);
    }
  }
  drawSnow(now) {
    const { ctx } = this;
    ctx.fillStyle = 'rgba(220,240,255,0.12)';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    for (let i = 0; i < SNOW_FLAKES; i++) {
      const x = ((i * 73.13 + now * 0.02 * (0.5 + (i % 3) * 0.4)) % (W + 40)) - 20;
      const y = ((i * 41.7 + now * (0.04 + (i % 5) * 0.012)) % (H + 20)) - 10;
      const r = 1.5 + (i % 3) * 0.8;
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  drawBonus([, type, x, y]) {
    const { ctx } = this;
    const def = BONUS_TYPES[type];
    if (!def) return;
    const pulse = 1 + Math.sin(performance.now() / 200) * 0.08;
    const r = BONUS.RADIUS * pulse;

    ctx.fillStyle = def.color;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.font = '18px system-ui, "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    ctx.fillText(def.icon, x, y + 1);
  }

  drawField(gw) {
    const { ctx } = this;
    const border = new Path2D();
    border.moveTo(CORNER_R, 0);
    border.arcTo(W, 0, W, H, CORNER_R);
    border.arcTo(W, H, 0, H, CORNER_R);
    border.arcTo(0, H, 0, 0, CORNER_R);
    border.arcTo(0, 0, W, 0, CORNER_R);
    border.closePath();

    ctx.save();
    ctx.clip(border);
    const stripes = 12;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 ? '#1f7a45' : '#228848';
      ctx.fillRect((W / stripes) * i, 0, W / stripes + 0.5, H);
    }
    ctx.restore();

    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.stroke(border);

    ctx.beginPath();
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 80, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 4, 0, Math.PI * 2);
    ctx.fill();

    const boxH = 300;
    const smallH = FIELD.GOAL_W + 40;
    ctx.strokeRect(0, (H - boxH) / 2, 160, boxH);
    ctx.strokeRect(W - 160, (H - boxH) / 2, 160, boxH);
    ctx.strokeRect(0, (H - smallH) / 2, 60, smallH);
    ctx.strokeRect(W - 60, (H - smallH) / 2, 60, smallH);

    this.drawGoal(-GOAL_DEPTH, COLORS.red, gw[0]);
    this.drawGoal(W, COLORS.blue, gw[1]);

    ctx.lineWidth = 2;
    for (const [x, width, c] of [[0, gw[0], COLORS.red], [W, gw[1], COLORS.blue]]) {
      const top = (H - width) / 2;
      for (const y of [top, top + width]) {
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = c;
        ctx.beginPath();
        ctx.arc(x, y, POST_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  drawGoal(x, color, width) {
    const { ctx } = this;
    const top = (H - width) / 2;
    const bottom = top + width;
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(x, top, GOAL_DEPTH, width);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath();
    for (let gx = x; gx <= x + GOAL_DEPTH; gx += 10) { ctx.moveTo(gx, top); ctx.lineTo(gx, bottom); }
    for (let gy = top; gy <= bottom; gy += 10) { ctx.moveTo(x, gy); ctx.lineTo(x + GOAL_DEPTH, gy); }
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.strokeRect(x, top, GOAL_DEPTH, width);
  }

  /** `aim` n'est fourni que pour le joueur local. */
  drawPlayer(p, info, aim) {
    const { ctx } = this;
    const r = PLAYER_R * (p.fx & FX_KINDS.grow.bit ? BONUS.GROW_MUL : 1) * (p.fx & FX_KINDS.tiny.bit ? BONUS.TINY_MUL : 1);
    const frozen = p.fx & FX_KINDS.freeze.bit;
    const angle = aim ? aim.angle : p.a ?? 0;

    const walk = this.walk.get(p.id) ?? { x: p.x, y: p.y, phase: 0 };
    walk.phase += Math.hypot(p.x - walk.x, p.y - walk.y) * 0.22;
    walk.x = p.x;
    walk.y = p.y;
    this.walk.set(p.id, walk);

    ctx.save();
    ctx.globalAlpha = p.fx & FX_KINDS.ghost.bit ? 0.4 : 1;
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);

    if (p.k) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Pieds : ils s'alternent vers l'avant en marchant.
    const swing = Math.sin(walk.phase) * r * 0.3;
    ctx.fillStyle = '#1c1c1c';
    ctx.strokeStyle = '#fff8';
    ctx.lineWidth = 1.5;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(r * 0.55 + side * swing, side * r * 0.5, r * 0.4, r * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.fillStyle = COLORS[info.team];
    ctx.strokeStyle = aim ? '#fff' : '#0008';
    ctx.lineWidth = aim ? 3 : 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Yeux : indiquent la direction du regard.
    ctx.fillStyle = '#fff';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(r * 0.45, side * r * 0.3, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#111';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(r * 0.52, side * r * 0.3, r * 0.09, 0, Math.PI * 2);
      ctx.fill();
    }

    if (frozen) {
      ctx.fillStyle = 'rgba(150,215,255,0.65)';
      ctx.strokeStyle = '#e8f7ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    if (p.fx & FX_KINDS.glove.bit) this.drawHeldGlove(p, r, angle);

    if (aim && !frozen) this.drawAimArrow(p, r, angle, aim.charge);

    const icons = Object.values(FX_KINDS).filter((k) => p.fx & k.bit).map((k) => k.icon).join('');
    const label = icons ? `${icons} ${info.nick}` : info.nick;
    ctx.font = '600 13px system-ui, "Segoe UI Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000a';
    ctx.strokeText(label, p.x, p.y - r - 4);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, p.x, p.y - r - 4);
  }

  // Gant tenu devant le joueur, dans la direction de visée.
  drawHeldGlove(p, r, angle) {
    const d = r + GLOVE.R * 0.6;
    this.drawGlove(p.x + Math.cos(angle) * d, p.y + Math.sin(angle) * d, angle);
  }

  // Flèche de tir : plus longue et plus rouge quand la charge augmente.
  drawAimArrow(p, r, angle, charge) {
    const { ctx } = this;
    const length = 40 + 110 * charge;
    const color = `hsl(${120 - 120 * charge}, 90%, 55%)`;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.globalAlpha = charge > 0 ? 0.95 : 0.45;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(r + 8, 0);
    ctx.lineTo(r + length, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(r + length + 12, 0);
    ctx.lineTo(r + length - 4, -9);
    ctx.lineTo(r + length - 4, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawBall([x, y]) {
    const { ctx } = this;
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, BALL_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
