// Clavier (WASD/ZQSD par position physique + flèches), visée à la souris ou Q/E, tir chargé ou bump (Espace / clic).
// Tactile : stick gauche = déplacement, stick droit = visée ; poser le doigt charge le tir, le relâcher tire.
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
const STICK_RADIUS = 55; // px
const STICK_DEADZONE = 0.2;
const AIM_DEADZONE = 0.25;

/**
 * @param {{ canvas: HTMLCanvasElement, toWorld: (x: number, y: number) => {x: number, y: number}, onChange: (s: object) => void }} opts
 */
export function createInput({ canvas, toWorld, onChange }) {
  const down = new Set();
  const turn = { left: false, right: false };
  const mouse = { x: 0, y: 0, at: -Infinity };
  let kickKey = false;
  let kickMouse = false;
  let kickTouch = false;
  let runKey = false;
  let runMouse = false;
  const touchMove = { dx: 0, dy: 0 };
  let touchAim = null;
  let kickStart = 0;
  let enabled = false;
  let angle = 0;
  let sent = { dx: 0, dy: 0, kick: false, run: false, angle: 0 };
  let sentAt = 0;
  let lastTick = performance.now();

  const moveVector = () => {
    if (touchMove.dx || touchMove.dy) return touchMove;
    return {
      dx: (down.has('right') ? 1 : 0) - (down.has('left') ? 1 : 0),
      dy: (down.has('down') ? 1 : 0) - (down.has('up') ? 1 : 0),
    };
  };

  function flush(force) {
    const now = performance.now();
    const { dx, dy } = moveVector();
    const kick = kickKey || kickMouse || kickTouch;
    const run = runKey || runMouse || !!(touchMove.dx || touchMove.dy);
    const discrete = dx !== sent.dx || dy !== sent.dy || kick !== sent.kick || run !== sent.run;
    const angleChanged = Math.abs(angle - sent.angle) > 0.03;
    if (!discrete && !(angleChanged && now - sentAt >= ANGLE_SEND_MS) && !force) return;
    sent = { dx, dy, kick, run, angle };
    sentAt = now;
    onChange({ dx, dy, kick, run, a: angle });
  }

  function setKick(source, value) {
    const before = kickKey || kickMouse || kickTouch;
    if (source === 'key') kickKey = value;
    else if (source === 'touch') kickTouch = value;
    else kickMouse = value;
    if (!before && (kickKey || kickMouse || kickTouch)) kickStart = performance.now();
    flush();
  }

  // Stick flottant : apparaît là où le doigt se pose, valeurs normalisées dans le disque unité.
  function bindStick(zone, { onStart, onMove, onEnd }) {
    const base = zone?.querySelector('.stick');
    const knob = zone?.querySelector('.knob');
    if (!base || !knob) return () => {};
    let id = null;
    let cx = 0;
    let cy = 0;

    const show = (vx, vy) => {
      knob.style.transform = `translate(calc(-50% + ${vx * STICK_RADIUS}px), calc(-50% + ${vy * STICK_RADIUS}px))`;
    };
    const update = (e) => {
      let vx = (e.clientX - cx) / STICK_RADIUS;
      let vy = (e.clientY - cy) / STICK_RADIUS;
      const len = Math.hypot(vx, vy);
      if (len > 1) { vx /= len; vy /= len; }
      show(vx, vy);
      onMove(vx, vy, Math.min(1, len));
    };
    const release = () => {
      if (id === null) return;
      id = null;
      base.classList.remove('active');
      show(0, 0);
      onEnd();
    };

    zone.addEventListener('pointerdown', (e) => {
      if (!enabled || id !== null) return;
      e.preventDefault();
      id = e.pointerId;
      zone.setPointerCapture(id);
      const rect = zone.getBoundingClientRect();
      cx = e.clientX;
      cy = e.clientY;
      base.style.left = `${cx - rect.left}px`;
      base.style.top = `${cy - rect.top}px`;
      base.classList.add('active');
      onStart();
      update(e);
    });
    zone.addEventListener('pointermove', (e) => { if (e.pointerId === id) update(e); });
    zone.addEventListener('pointerup', (e) => { if (e.pointerId === id) release(); });
    zone.addEventListener('pointercancel', (e) => { if (e.pointerId === id) release(); });
    return release;
  }

  const releaseMove = bindStick(document.getElementById('touch-move'), {
    onStart() {},
    onMove(vx, vy, len) {
      const q = (v) => Math.round(v * 8) / 8;
      if (len < STICK_DEADZONE) { touchMove.dx = 0; touchMove.dy = 0; } else { touchMove.dx = q(vx); touchMove.dy = q(vy); }
      flush();
    },
    onEnd() { touchMove.dx = 0; touchMove.dy = 0; flush(); },
  });

  const releaseAim = bindStick(document.getElementById('touch-aim'), {
    onStart() { setKick('touch', true); },
    onMove(vx, vy, len) { touchAim = len < AIM_DEADZONE ? null : Math.atan2(vy, vx); },
    onEnd() { touchAim = null; setKick('touch', false); },
  });

  function reset() {
    down.clear();
    turn.left = false;
    turn.right = false;
    kickKey = false;
    kickMouse = false;
    runKey = false;
    runMouse = false;
    releaseMove();
    releaseAim();
    kickTouch = false;
    touchMove.dx = 0;
    touchMove.dy = 0;
    touchAim = null;
    flush(true);
  }

  window.addEventListener('keydown', (e) => {
    if (!enabled) return;
    if (e.code === 'Space') { e.preventDefault(); setKick('key', true); return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { runKey = true; flush(); return; }
    if (e.code === 'KeyQ') { turn.left = true; mouse.at = -Infinity; return; }
    if (e.code === 'KeyE') { turn.right = true; mouse.at = -Infinity; return; }
    if (!MOVE_KEYS[e.code]) return;
    e.preventDefault();
    down.add(MOVE_KEYS[e.code]);
    flush();
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'Space') { setKick('key', false); return; }
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') { runKey = false; flush(); return; }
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
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    if (!enabled) return;
    if (e.button === 2) { runMouse = true; flush(); return; }
    if (e.button !== 0) return;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.at = performance.now();
    setKick('mouse', true);
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 2) { runMouse = false; flush(); } else if (e.button === 0) setKick('mouse', false);
  });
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

    /** Dernière entrée de déplacement (pour la prédiction locale). */
    get move() {
      const { dx, dy } = moveVector();
      return { dx, dy, run: runKey || runMouse || !!(touchMove.dx || touchMove.dy) };
    },

    /** Charge du tir en cours, de 0 à 1. */
    charge(now = performance.now()) {
      return kickKey || kickMouse || kickTouch ? Math.min(1, (now - kickStart) / (PHYS.CHARGE_TIME * 1000)) : 0;
    },

    /** À appeler à chaque frame avec la position du joueur local (ou undefined). */
    tick(now, self) {
      const dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      if (!enabled) return;

      if (turn.left || turn.right) {
        angle += ((turn.right ? 1 : 0) - (turn.left ? 1 : 0)) * TURN_SPEED * dt;
      } else if (touchAim !== null) {
        angle = touchAim;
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
