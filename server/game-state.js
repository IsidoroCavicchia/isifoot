import {
  createBall, createPlayerBody, createGoals, setGoalWidth, stepWorld, canKick,
} from '../shared/physics.js';
import {
  FIELD, COUNTDOWN_S, GOAL_PAUSE_S, PLAYER_R, PHYS, BONUS, BONUS_TYPES, FX_KINDS, MALADE, BUMP,
  TEAMS, KICKOFF, PASS_LOCK, GLOVE,
} from '../shared/constants.js';

const rand = (min, max) => min + Math.random() * (max - min);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// États : waiting -> starting -> playing <-> goal -> finished
export class Match {
  constructor(config) {
    this.config = config;
    this.state = 'waiting';
    this.score = { red: 0, blue: 0 };
    this.timeLeft = config.durationS;
    this.timer = 0;
    this.ball = createBall();
    this.bodies = new Map();
    this.list = [];
    this.lastTouch = null;
    this.goals = createGoals();
    this.goalFx = { left: 0, right: 0 };
    this.bonuses = [];
    this.nextBonusId = 1;
    this.spawnTimer = 0;
    this.maladeQueue = [];
    this.volley = null;
    this.fireballs = [];
    this.nextFireId = 1;
    this.snowLeft = 0;
    this.passes = { red: 0, blue: 0 };
    this.chain = { red: 0, blue: 0 }; // passes consécutives non plafonnées (mode passes cumulées)
    this.gloves = [];
    this.nextGloveId = 1;
    this.pending = []; // événements déclenchés hors de update() (ex. lancer de gant)
    this.kickoff = null; // { team, taker, t } tant que la passe du coup d'envoi n'a pas eu lieu
    this.kickoffTeam = 'red';
    this.nextKickoff = null;
  }

  static spawnPoint(team, index) {
    const col = Math.floor(index / 3);
    const row = index % 3;
    const side = team === 'red' ? -1 : 1;
    const dy = [0, -110, 110][row];
    return { x: FIELD.W / 2 + side * (130 + col * 110), y: FIELD.H / 2 + dy };
  }

  teamCount(team) {
    let n = 0;
    for (const b of this.list) if (b.team === team) n++;
    return n;
  }

  placeBody(body) {
    let index = 0;
    for (const b of this.list) {
      if (b === body) break;
      if (b.team === body.team) index++;
    }
    const { x, y } = Match.spawnPoint(body.team, index);
    body.x = x; body.y = y; body.vx = 0; body.vy = 0;
  }

  addPlayer(id, team) {
    const body = createPlayerBody(id);
    body.team = team;
    body.angle = team === 'red' ? 0 : Math.PI;
    body.fx = Object.fromEntries(Object.keys(FX_KINDS).map((k) => [k, 0]));
    body.immune = 0;
    body.goals = 0;
    body.ownGoals = 0;
    body.bumpCd = 0;
    body.tinyGrace = 0;
    this.bodies.set(id, body);
    this.list = [...this.bodies.values()];
    this.placeBody(body);
  }

  removePlayer(id) {
    this.bodies.delete(id);
    this.list = [...this.bodies.values()];
  }

  setTeam(id, team) {
    const body = this.bodies.get(id);
    if (!body) return;
    body.team = team;
    body.angle = team === 'red' ? 0 : Math.PI;
    this.placeBody(body);
  }

  setInput(id, dx, dy, kick, angle, run = false) {
    const body = this.bodies.get(id);
    if (!body) return;
    // Relâchement de la barre d'espace : tir avec la charge accumulée si la balle est à portée,
    // sinon bump (même touche).
    if (body.kick && !kick && this.state === 'playing') {
      if (canKick(body, this.ball)) body.shot = body.charge;
      else if (body.fx.glove > 0 && !body.frozen) this.launchGlove(body);
      else this.bump(id);
    }
    if (body.kick !== kick) body.charge = 0;
    body.dx = dx; body.dy = dy; body.kick = kick; body.run = run;
    if (angle !== null) body.angle = angle;
  }

  /** Bump : pousse les joueurs (coéquipiers ou adversaires) situés juste devant le joueur. */
  bump(id) {
    const body = this.bodies.get(id);
    if (!body || body.bumpCd > 0 || body.frozen || this.state !== 'playing') return;
    body.bumpCd = BUMP.COOLDOWN_S;
    const fx = Math.cos(body.angle);
    const fy = Math.sin(body.angle);
    for (const other of this.list) {
      if (other === body || other.frozen) continue;
      const dx = other.x - body.x;
      const dy = other.y - body.y;
      const d = Math.hypot(dx, dy);
      if (d === 0 || d > body.r + other.r + BUMP.RANGE) continue;
      if ((dx * fx + dy * fy) / d < BUMP.ARC_COS) continue;
      const k = (BUMP.SPEED * other.invMass) / PHYS.PLAYER_INV_MASS;
      other.vx += (dx / d) * k;
      other.vy += (dy / d) * k;
    }
  }

  resetPositions() {
    Object.assign(this.ball, { x: FIELD.W / 2, y: FIELD.H / 2, vx: 0, vy: 0 });
    const counters = { red: 0, blue: 0 };
    for (const b of this.list) {
      const { x, y } = Match.spawnPoint(b.team, counters[b.team]++);
      b.x = x; b.y = y; b.vx = 0; b.vy = 0; b.kickCd = 0;
    }
    this.lastTouch = null;
    this.gloves = [];
  }

  start() {
    this.score = { red: 0, blue: 0 };
    this.timeLeft = this.config.durationS;
    this.state = 'starting';
    this.timer = COUNTDOWN_S;
    this.clearBonuses();
    this.resetScorers();
    this.planMalade();
    this.resetPositions();
    this.startKickoff(pick(TEAMS));
  }

  toLobby() {
    this.state = 'waiting';
    this.score = { red: 0, blue: 0 };
    this.timeLeft = this.config.durationS;
    this.clearBonuses();
    this.resetScorers();
    this.planMalade();
    this.kickoff = null;
    this.passes = { red: 0, blue: 0 };
    this.chain = { red: 0, blue: 0 };
  }

  /** Coup d'envoi : seule l'équipe `team` le donne, le plus proche joueur du centre prend le ballon. */
  startKickoff(team) {
    let members = this.list.filter((b) => b.team === team);
    if (members.length === 0) {
      team = team === 'red' ? 'blue' : 'red';
      members = this.list.filter((b) => b.team === team);
    }
    this.kickoff = null;
    this.passes = { red: 0, blue: 0 };
    this.chain = { red: 0, blue: 0 };
    this.lastTouch = null;
    this.kickoffTeam = team;
    if (members.length === 0) return;

    const taker = members.reduce((best, b) => (
      Math.hypot(b.x - FIELD.W / 2, b.y - FIELD.H / 2) < Math.hypot(best.x - FIELD.W / 2, best.y - FIELD.H / 2) ? b : best
    ));
    this.kickoff = { team, taker: taker.id, t: 0 };
    this.updateLocks();
  }

  /** Les adversaires ne peuvent pas entrer dans le rond central tant que la passe du coup d'envoi n'a pas eu lieu. */
  clampOpponents() {
    const cx = FIELD.W / 2;
    const cy = FIELD.H / 2;
    for (const b of this.list) {
      if (b.team === this.kickoff.team) continue;
      const dx = b.x - cx;
      const dy = b.y - cy;
      const d = Math.hypot(dx, dy);
      const min = KICKOFF.CIRCLE_R + b.r;
      if (d >= min) continue;
      const nx = d === 0 ? 1 : dx / d;
      const ny = d === 0 ? 0 : dy / d;
      b.x = cx + nx * min;
      b.y = cy + ny * min;
      const vn = b.vx * nx + b.vy * ny;
      if (vn < 0) { b.vx -= vn * nx; b.vy -= vn * ny; }
    }
  }

  /** Passe automatique si le coup d'envoi n'a pas été fait à temps : vers le coéquipier le plus proche (comptée). */
  updateKickoff(dt) {
    if (!this.kickoff) return;
    this.kickoff.t += dt;
    if (this.kickoff.t < KICKOFF.PASS_TIMEOUT_S) return;
    if (this.config.mustPass !== true) {
      this.kickoff = null;
      return;
    }

    const taker = this.bodies.get(this.kickoff.taker);
    const mates = this.list.filter((b) => b.team === this.kickoff.team && b !== taker);
    const receiver = taker && mates.length > 0
      ? mates.reduce((best, b) => (
        Math.hypot(b.x - taker.x, b.y - taker.y) < Math.hypot(best.x - taker.x, best.y - taker.y) ? b : best
      ))
      : null;
    if (receiver) {
      const dx = receiver.x - this.ball.x;
      const dy = receiver.y - this.ball.y;
      const d = Math.hypot(dx, dy) || 1;
      this.ball.vx = (dx / d) * KICKOFF.AUTO_PASS_SPEED;
      this.ball.vy = (dy / d) * KICKOFF.AUTO_PASS_SPEED;
      this.lastTouch = receiver.id;
      this.passes[this.kickoff.team] = Math.min(PASS_LOCK.PASSES, this.passes[this.kickoff.team] + 1);
      this.chain[this.kickoff.team]++;
    }
    this.kickoff = null;
  }

  /** Comptage des passes : un toucher d'un coéquipier différent du dernier toucheur ; un toucher adverse remet à zéro. */
  recordTouch(body) {
    if (!body) return;
    if (this.kickoff && (this.config.mustPass !== true || body.id !== this.kickoff.taker)) this.kickoff = null;

    const prev = this.bodies.get(this.lastTouch);
    this.lastTouch = body.id;
    if (!prev || prev.id === body.id) return;
    if (prev.team === body.team) {
      this.passes[body.team] = Math.min(PASS_LOCK.PASSES, this.passes[body.team] + 1);
      this.chain[body.team]++;
    } else {
      this.passes.red = 0;
      this.passes.blue = 0;
      this.chain.red = 0;
      this.chain.blue = 0;
    }
  }

  /** Les buts sont verrouillés (mur) tant que l'équipe qui attaque n'a pas fait assez de passes. */
  updateLocks() {
    const lock = this.config.mustPass === true;
    this.goals.right.locked = lock && this.passes.red < PASS_LOCK.PASSES;
    this.goals.left.locked = lock && this.passes.blue < PASS_LOCK.PASSES;
  }

  resetScorers() {
    for (const b of this.list) { b.goals = 0; b.ownGoals = 0; }
  }

  clearBonuses() {
    this.bonuses = [];
    this.spawnTimer = rand(BONUS.SPAWN_MIN_S, BONUS.SPAWN_MAX_S);
    for (const b of this.list) {
      for (const kind of Object.keys(b.fx)) b.fx[kind] = 0;
      b.immune = 0;
      b.tinyGrace = 0;
      b.shot = null;
      this.applyFx(b);
    }
    for (const side of ['left', 'right']) {
      this.goalFx[side] = 0;
      setGoalWidth(this.goals, side, FIELD.GOAL_W);
    }
  }

  applyFx(body) {
    const { fx } = body;
    const grown = fx.grow > 0;
    const scale = (grown ? BONUS.GROW_MUL : 1) * (fx.tiny > 0 ? BONUS.TINY_MUL : 1);
    body.accMul = (fx.speed > 0 ? BONUS.SPEED_MUL : 1) * (fx.slow > 0 ? BONUS.SLOW_MUL : 1);
    body.kickMul = (fx.power > 0 ? BONUS.KICK_MUL : 1) * (fx.powershot > 0 ? BONUS.POWERSHOT_MUL : 1);
    body.r = PLAYER_R * scale;
    body.knock = grown;
    body.frozen = fx.freeze > 0;
    // Un joueur gelé est quasi infranchissable : il ne bouge plus et se laisse à peine pousser.
    body.invMass = body.frozen ? 0.02 : PHYS.PLAYER_INV_MASS / scale;
  }

  tickEffects(dt) {
    for (const b of this.list) {
      let changed = false;
      for (const kind of Object.keys(b.fx)) {
        if (b.fx[kind] > 0) {
          b.fx[kind] = Math.max(0, b.fx[kind] - dt);
          if (b.fx[kind] === 0) changed = true;
        }
      }
      b.immune = Math.max(0, b.immune - dt);
      b.tinyGrace = Math.max(0, b.tinyGrace - dt);
      b.bumpCd = Math.max(0, b.bumpCd - dt);
      if (changed) this.applyFx(b);
    }
    for (const side of ['left', 'right']) {
      if (this.goalFx[side] > 0) {
        this.goalFx[side] = Math.max(0, this.goalFx[side] - dt);
        if (this.goalFx[side] === 0) setGoalWidth(this.goals, side, FIELD.GOAL_W);
      }
    }
  }

  spawnBonuses(dt) {
    for (const bonus of this.bonuses) bonus.ttl -= dt;
    this.bonuses = this.bonuses.filter((bonus) => bonus.ttl > 0);

    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = rand(BONUS.SPAWN_MIN_S, BONUS.SPAWN_MAX_S);
    if (this.bonuses.length >= BONUS.MAX_ON_FIELD) return;

    if (this.config.bonuses.length === 0) return;
    this.bonuses.push({
      id: this.nextBonusId++,
      type: pick(this.config.bonuses),
      x: rand(150, FIELD.W - 150),
      y: rand(60, FIELD.H - 60),
      ttl: BONUS.FIELD_TTL_S,
    });
  }

  pickupBonuses(events) {
    this.bonuses = this.bonuses.filter((bonus) => {
      const taker = this.list.find(
        (b) => Math.hypot(b.x - bonus.x, b.y - bonus.y) <= b.r + BONUS.RADIUS,
      );
      if (!taker) return true;

      const def = BONUS_TYPES[bonus.type];
      const dur = rand(def.dur[0], def.dur[1]);
      if (def.fx) {
        taker.fx[def.fx] = dur;
        this.applyFx(taker);
      } else {
        const side = taker.team === 'red' ? 'right' : 'left';
        this.goalFx[side] = dur;
        setGoalWidth(this.goals, side, BONUS.BIG_GOAL_W);
      }
      events.push({ type: 'bonus', playerId: taker.id, bonus: bonus.type, fx: def.fx, dur });
      return false;
    });
  }

  // Le poids passe du porteur au premier joueur qu'il touche.
  transferWeight(events) {
    for (const a of this.list) {
      if (a.fx.slow <= 0 || a.immune > 0) continue;
      const b = this.list.find(
        (o) => o !== a && Math.hypot(o.x - a.x, o.y - a.y) <= o.r + a.r + 1,
      );
      if (!b) continue;

      const dur = a.fx.slow;
      a.fx.slow = 0;
      b.fx.slow = dur;
      b.immune = BONUS.TRANSFER_IMMUNITY_S;
      this.applyFx(a);
      this.applyFx(b);
      events.push({ type: 'transfer', fromId: a.id, toId: b.id, dur });
    }
  }

  // Le glaçage est consommé au premier contact : la victime ne bouge plus pendant FREEZE_S.
  transferIce(events) {
    for (const a of this.list) {
      if (a.fx.ice <= 0) continue;
      const victim = this.list.find(
        (o) => o !== a && Math.hypot(o.x - a.x, o.y - a.y) <= o.r + a.r + 1,
      );
      if (!victim) continue;

      a.fx.ice = 0;
      victim.fx.freeze = BONUS.FREEZE_S;
      this.applyFx(victim);
      events.push({ type: 'freeze', fromId: a.id, toId: victim.id, dur: BONUS.FREEZE_S });
    }
  }

  // La miniaturisation est consommée au premier contact : la victime rétrécit pendant TINY_S.
  transferShrink(events) {
    for (const a of this.list) {
      if (a.fx.shrinker <= 0) continue;
      const victim = this.list.find(
        (o) => o !== a && Math.hypot(o.x - a.x, o.y - a.y) <= o.r + a.r + 1,
      );
      if (!victim) continue;

      a.fx.shrinker = 0;
      const dur = rand(BONUS.TINY_S[0], BONUS.TINY_S[1]);
      victim.fx.tiny = dur;
      victim.tinyGrace = BONUS.TINY_GRACE_S;
      this.applyFx(a);
      this.applyFx(victim);
      events.push({ type: 'shrink', fromId: a.id, toId: victim.id, dur });
    }
  }

  // Un joueur miniaturisé qui touche un autre joueur est éjecté, mais reste minuscule jusqu'à la fin de l'effet.
  ejectTiny(events) {
    for (const a of this.list) {
      if (a.fx.tiny <= 0 || a.tinyGrace > 0) continue;
      const other = this.list.find(
        (o) => o !== a && Math.hypot(o.x - a.x, o.y - a.y) <= o.r + a.r + 1,
      );
      if (!other) continue;

      const dx = a.x - other.x;
      const dy = a.y - other.y;
      a.tinyGrace = BONUS.TINY_GRACE_S;
      this.ejectBody(a, dx, dy);
      events.push({ type: 'eject', playerId: a.id, otherId: other.id });
    }
  }

  /** Éjection : projette le joueur dans la direction (dx, dy) et lui fait perdre le ballon. */
  ejectBody(body, dx, dy) {
    const d = Math.hypot(dx, dy) || 1;
    body.vx = (dx / d) * BONUS.EJECT_SPEED;
    body.vy = (dy / d) * BONUS.EJECT_SPEED;
    body.noBall = BONUS.EJECT_NOBALL_S;
    body.shot = null;
  }

  launchGlove(body) {
    body.fx.glove = 0;
    this.applyFx(body);
    const dx = Math.cos(body.angle);
    const dy = Math.sin(body.angle);
    const off = body.r + GLOVE.R + 2;
    this.gloves.push({
      id: this.nextGloveId++,
      owner: body.id,
      x: body.x + dx * off,
      y: body.y + dy * off,
      vx: dx * GLOVE.SPEED,
      vy: dy * GLOVE.SPEED,
      ttl: GLOVE.TTL_S,
    });
    this.pending.push({ type: 'glove', playerId: body.id });
  }

  // Un gant qui touche un joueur (autre que son lanceur) l'éjecte puis disparaît.
  moveGloves(dt, events) {
    const remaining = [];
    for (const g of this.gloves) {
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      g.ttl -= dt;
      const hit = this.list.find((o) => o.id !== g.owner && Math.hypot(o.x - g.x, o.y - g.y) < o.r + GLOVE.R);
      if (hit) {
        this.ejectBody(hit, g.vx, g.vy);
        events.push({ type: 'eject', playerId: hit.id, otherId: g.owner, glove: true });
        continue;
      }
      if (g.ttl > 0 && g.x > 0 && g.x < FIELD.W && g.y > 0 && g.y < FIELD.H) remaining.push(g);
    }
    this.gloves = remaining;
  }

  // Planifie un événement de malade tiré au sort toutes les 30 à 40 s (temps de jeu écoulé).
  planMalade() {
    this.maladeQueue = [];
    this.volley = null;
    this.fireballs = [];
    this.snowLeft = 0;
    const kinds = this.config.malade;
    if (kinds.length === 0) return;

    const [min, max] = MALADE.INTERVAL_S;
    for (let at = rand(min, max); at < this.config.durationS; at += rand(min, max)) {
      this.maladeQueue.push({ at, kind: pick(kinds) });
    }
  }

  tickMalade(dt, events) {
    const elapsed = this.config.durationS - this.timeLeft;
    while (this.maladeQueue.length > 0 && elapsed >= this.maladeQueue[0].at) {
      this.triggerMalade(this.maladeQueue.shift().kind, events);
    }
    if (this.volley) {
      this.volley.gap -= dt;
      if (this.volley.gap <= 0) {
        this.spawnFireball();
        this.volley.left--;
        this.volley.gap = MALADE.FIREBALL_GAP_S;
        if (this.volley.left <= 0) this.volley = null;
      }
    }
    this.moveFireballs(dt * PHYS.TIME_SCALE, events);
    this.snowLeft = Math.max(0, this.snowLeft - dt);
  }

  triggerMalade(kind, events) {
    if (kind === 'fireball') {
      this.volley = { left: MALADE.FIREBALL_COUNT, gap: 0 };
      events.push({ type: 'malade', kind, phase: 'start' });
    } else if (kind === 'snow') {
      this.snowLeft = MALADE.SNOW_S;
      events.push({ type: 'malade', kind, phase: 'start', dur: MALADE.SNOW_S });
    }
  }

  // Une boule de feu entre par un bord du terrain et traverse la zone centrale.
  spawnFireball() {
    const R = MALADE.FIREBALL_R;
    const edge = Math.floor(Math.random() * 4);
    let x;
    let y;
    if (edge === 0) { x = -R; y = rand(0, FIELD.H); }
    else if (edge === 1) { x = FIELD.W + R; y = rand(0, FIELD.H); }
    else if (edge === 2) { x = rand(0, FIELD.W); y = -R; }
    else { x = rand(0, FIELD.W); y = FIELD.H + R; }
    const tx = rand(FIELD.W * 0.25, FIELD.W * 0.75);
    const ty = rand(FIELD.H * 0.25, FIELD.H * 0.75);
    const d = Math.hypot(tx - x, ty - y) || 1;
    this.fireballs.push({
      id: this.nextFireId++,
      x, y,
      vx: ((tx - x) / d) * MALADE.FIREBALL_SPEED,
      vy: ((ty - y) / d) * MALADE.FIREBALL_SPEED,
      r: R,
      ttl: 6,
    });
  }

  // Une boule de feu qui touche un joueur ou le ballon le pousse dans sa direction, puis disparaît.
  moveFireballs(dt, events) {
    for (const fb of this.fireballs) {
      fb.x += fb.vx * dt;
      fb.y += fb.vy * dt;
      fb.ttl -= dt;
    }
    const remaining = [];
    for (const fb of this.fireballs) {
      const ux = fb.vx / MALADE.FIREBALL_SPEED;
      const uy = fb.vy / MALADE.FIREBALL_SPEED;
      const targets = [...this.list, this.ball];
      const hit = targets.find((o) => Math.hypot(o.x - fb.x, o.y - fb.y) < o.r + fb.r);
      if (hit) {
        hit.vx += ux * MALADE.FIREBALL_PUSH;
        hit.vy += uy * MALADE.FIREBALL_PUSH;
        events.push({ type: 'malade', kind: 'fireball', phase: 'hit', x: Math.round(fb.x), y: Math.round(fb.y), r: fb.r });
        continue;
      }
      if (fb.ttl > 0) remaining.push(fb);
    }
    this.fireballs = remaining;
  }

  recordGoal(team, events) {
    const bonus = this.config.passBonus === true ? this.chain[team] : 0;
    this.score[team] += 1 + bonus;
    this.chain = { red: 0, blue: 0 };
    this.gloves = [];
    const scorer = this.bodies.get(this.lastTouch);
    const own = scorer ? scorer.team !== team : false;
    if (scorer) {
      if (own) scorer.ownGoals++;
      else scorer.goals++;
    }
    this.kickoff = null;
    this.nextKickoff = team === 'red' ? 'blue' : 'red';
    this.state = 'goal';
    this.timer = GOAL_PAUSE_S;
    events.push({ type: 'goal', team, scorerId: this.lastTouch, own, bonus });
  }

  hasHidden() {
    return this.list.some((b) => b.fx.ghost > 0);
  }

  checkGoal() {
    if (this.ball.x < -this.ball.r) return 'blue';
    if (this.ball.x > FIELD.W + this.ball.r) return 'red';
    return null;
  }

  /** Avance la partie ; retourne la liste des événements survenus. */
  update(dt) {
    const events = this.pending.splice(0);

    if (this.state === 'starting') {
      this.timer -= dt;
      if (this.timer <= 0) this.state = 'playing';
    } else if (this.state === 'playing') {
      this.tickEffects(dt);
      if (this.kickoff) this.clampOpponents();
      const touch = stepWorld(this.list, this.ball, dt * PHYS.TIME_SCALE, this.goals, this.snowLeft > 0);
      this.recordTouch(touch);
      this.updateKickoff(dt);
      this.updateLocks();

      const scoring = this.checkGoal();
      if (scoring) {
        this.recordGoal(scoring, events);
      } else {
        this.pickupBonuses(events);
        this.transferWeight(events);
        this.transferIce(events);
        this.transferShrink(events);
        this.ejectTiny(events);
        this.moveGloves(dt * PHYS.TIME_SCALE, events);
        this.spawnBonuses(dt);
        this.tickMalade(dt, events);
        this.timeLeft -= dt;
        if (this.timeLeft <= 0) {
          this.timeLeft = 0;
          this.state = 'finished';
          events.push({ type: 'end' });
        }
      }
    } else if (this.state === 'goal') {
      this.tickEffects(dt);
      this.timer -= dt;
      if (this.timer <= 0) {
        this.resetPositions();
        this.startKickoff(this.nextKickoff);
        this.state = 'playing';
      }
    }

    return events;
  }

  /** `forTeam` : équipe du destinataire ; les joueurs fantômes sont cachés à l'équipe adverse. */
  snapshot(forTeam = null) {
    const r1 = (n) => Math.round(n * 10) / 10;
    const visible = (b) => !forTeam || b.fx.ghost <= 0 || b.team === forTeam;
    return {
      st: this.state,
      tl: r1(this.timeLeft),
      ct: this.state === 'starting' || this.state === 'goal' ? r1(Math.max(0, this.timer)) : 0,
      sc: [this.score.red, this.score.blue],
      b: [r1(this.ball.x), r1(this.ball.y)],
      sn: r1(this.snowLeft),
      p: this.list.filter(visible).map((b) => [
        b.id, r1(b.x), r1(b.y), b.kickCd > 0.2 ? 1 : 0, fxMask(b.fx), Math.round(b.angle * 100) / 100,
        b.goals, b.ownGoals,
      ]),
      bo: this.bonuses.map((bonus) => [bonus.id, bonus.type, Math.round(bonus.x), Math.round(bonus.y)]),
      gw: [
        this.goals.left.bottom - this.goals.left.top,
        this.goals.right.bottom - this.goals.right.top,
      ],
      fb: this.fireballs.map((fb) => [fb.id, Math.round(fb.x), Math.round(fb.y), fb.r]),
      gl: this.gloves.map((g) => [g.id, Math.round(g.x), Math.round(g.y), Math.round(Math.atan2(g.vy, g.vx) * 100) / 100]),
      pa: this.config.mustPass ? [this.passes.red, this.passes.blue] : null,
      pc: this.config.passBonus ? [this.chain.red, this.chain.blue] : null,
      lk: [this.goals.left.locked, this.goals.right.locked],
      ko: this.kickoff ? this.kickoff.team : null,
    };
  }
}

function fxMask(fx) {
  let mask = 0;
  for (const [kind, def] of Object.entries(FX_KINDS)) if (fx[kind] > 0) mask |= def.bit;
  return mask;
}
