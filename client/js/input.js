// Clavier (WASD/ZQSD par position physique + flèches), visée à la souris ou Q/E, tir chargé ou bump (Espace / clic).
import { PHYS } from '../shared/constants.js';

const MOVE_KEYS = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
};
const TURN_SPEED = 5; // rad/s avec Q / E
const MOUSE_AIM_MS = 3000;
const ANGLE_SEND_MS = 40;

/**
 * @param {{ canvas: HTMLCanvasElement, toWorld: (x: number, y: number) => {x: number, y: number}, onChange: (s: object) => void }} opts
 */
export function createInput({ canvas, toWorld, onChange }) {
  const down = new Set();
  const turn = { left: false, right: false };
  const mouse = { x: 0, y: 0, at: -Infinity };
  let kickKey = false;
  let kickMouse = false;
  let kickStart = 0;
  let enabled = false;
  let angle = 0;
  let sent = { dx: 0, dy: 0, kick: false, angle: 0 };
  let sentAt = 0;
  let lastTick = performance.now();

  const moveVector = () => ({
    dx: (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0),
    dy: (down.has('down') ? 1 : 0) - (down.has('up') ? 1 : 0),
  });

  function flush(force) {
    const now = performance.now();
    const { dx, dy } = moveVector();
    const kick = kickKey || kickMouse;
    const discrete = dx !== sent.dx || dy !== sent.dy || kick !== sent.kick;
    const angleChanged = Math.abs(angle - sent.angle) > 0.03;
    if (!discrete && !(angleChanged && now - sentAt >= ANGLE_SEND_MS) && !force) return;
    sent = { dx, dy, kick, angle };
    sentAt = now;
    onChange({ dx, dy, kick, a: angle });
  }

  function setKick(source, value) {
    const before = kickKey || kickMouse;
    if (source === 'key') kickKey = value; else kickMouse = value;
    if (!before && (kickKey || kickMouse)) kickStart = performance.now();
    flush();
  }

  function reset() {
    down.clear();
    turn.left = false;
    turn.right = false;
    kickKey = false;
    kickMouse = false;
    flush(true);
  }

  window.addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.code === 'Space') { e.preventDefault(); setKick('key', true); return; }
    if (e.code === 'KeyQ') { turn.left = true; mouse.at = -Infinity; return; }
    if (e.code === 'KeyE') { turn.right = true; mouse.at = -Infinity; return; }
    if (!MOVE_KEYS[e.code]) return;
    e.preventDefault();
    down.add(MOVE_KEYS[e.code]);
    flush();
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { setKick('key', false); return; }
    if (e.code === 'KeyQ') { turn.left = false; return; }
    if (e.code === 'KeyE') { turn.right = false; return; }
    if (!MOVE_KEYS[e.code]) return;
    down.delete(MOVE_KEYS[e.code]);
    flush();
  });

  canvas.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.at = performance.now();
  });
  canvas.addEventListener('mousedown', (e) => {
    if (!enabled || e.button !== 0) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.at = performance.now();
    setKick('mouse', true);
  });
  window.addEventListener('mouseup', () => setKick('mouse', false));
  window.addEventListener('blur', reset);

  return {
    setEnabled(value) {
      enabled = value;
      if (!value) reset();
    },

    setAngle(a) {
      angle = a;
      sent.angle = a;
    },

    get angle() {
      return angle;
    },

    /** Charge du tir en cours, de 0 à 1. */
    charge(now = performance.now()) {
      return kickKey || kickMouse ? Math.min(1, (now - kickStart) / (PHYS.CHARGE_TIME * 1000)) : 0;
    },

    /** À appeler à chaque frame avec la position du joueur local (ou undefined). */
    tick(now, self) {
      const dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      if (!enabled) return;

      if (turn.left || turn.right) {
        angle += ((turn.right ? 1 : 0) - (turn.left ? 1 : 0)) * TURN_SPEED * dt;
      } else if (self && now - mouse.at < MOUSE_AIM_MS) {
        const w = toWorld(mouse.x, mouse.y);
        angle = Math.atan2(w.y - self.y, w.x - self.x);
      } else {
        const { dx, dy } = moveVector();
        if (dx || dy) angle = Math.atan2(dy, dx);
      }
      angle = Math.atan2(Math.sin(angle), Math.cos(angle));
      flush();
    },
  };
}
