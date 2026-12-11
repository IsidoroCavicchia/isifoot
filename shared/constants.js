// Constantes partagées entre le serveur (simulation) et le client (rendu).

export const FIELD = { W: 1200, H: 600, GOAL_W: 180, GOAL_DEPTH: 50, CORNER_R: 80 };

export const PLAYER_R = 16;
export const BALL_R = 10;
export const POST_R = 6;

export const TEAMS = ['red', 'blue'];
export const MAX_PER_TEAM = 11;

export const TICK_RATE = 60;
export const SNAPSHOT_RATE = 60;

export const COUNTDOWN_S = 3;
export const GOAL_PAUSE_S = 2.5;

// Valeurs de frottement exprimées "par frame à 60 Hz".
export const PHYS = {
  PLAYER_ACC: 1000,
  PLAYER_DAMP: 0.96,
  // Frottement quand aucune direction n'est tenue : arrêt plus rapide.
  PLAYER_STOP_DAMP: 0.88,
  // Accélération à la marche (sans Shift / clic droit) ; en course elle vaut 1 (vitesse d'avant).
  WALK_MUL: 0.7,
  BALL_DAMP: 0.98,
  BALL_MAX_SPEED: 1300,
  KICK_MIN: 300,
  KICK_MAX: 760,
  CHARGE_TIME: 1,
  KICK_RANGE: 6,
  KICK_COOLDOWN: 0.3,
  KNOCK_SPEED: 650,
  PLAYER_INV_MASS: 1,
  BALL_INV_MASS: 3,
  PLAYER_PLAYER_E: 0.4,
  PLAYER_BALL_E: 0.15,
  DRIBBLE_RANGE: 12,
  DRIBBLE_STIFF: 300,
  DRIBBLE_DAMP: 30,
  BALL_WALL_E: 0.6,
  POST_E: 0.5,
  DRIBBLE_ORBIT: 1400,
  RUN_DIR_MIN_SPEED: 60,
  // Vitesse globale du jeu (physique) : 10 % plus lent que la vitesse de base.
  TIME_SCALE: 0.9,
  // Le joueur qui conduit le ballon avance moins vite (accélération réduite).
  CARRIER_SPEED_MUL: 0.8,
};

// Bump : impulsion donnée aux joueurs proches, devant le joueur qui bump.
export const BUMP = {
  RANGE: 14,
  SPEED: 520,
  COOLDOWN_S: 1,
  ARC_COS: 0.2, // cosinus minimum entre la direction de visée et la direction vers la cible
};

export const BONUS = {
  RADIUS: 16,
  SPAWN_MIN_S: 8,
  SPAWN_MAX_S: 15,
  MAX_ON_FIELD: 3,
  FIELD_TTL_S: 20,
  SPEED_MUL: 1.6,
  SLOW_MUL: 0.4,
  KICK_MUL: 1.8,
  POWERSHOT_MUL: 2,
  GROW_MUL: 3,
  BIG_GOAL_W: 320,
  TRANSFER_IMMUNITY_S: 1.5,
  FREEZE_S: 5,
  TINY_S: [10, 15],
  TINY_MUL: 0.5,
  TINY_GRACE_S: 1,
  EJECT_SPEED: 1400,
  EJECT_NOBALL_S: 1, // un joueur éjecté ne peut ni conduire ni frapper le ballon pendant ce délai
};

// Gant de boxe : projectile lancé dans la direction de visée, éjecte le premier joueur touché.
export const GLOVE = {
  SPEED: 800,
  R: 14,
  TTL_S: 1,
};

// Effets portés par un joueur ; `bit` sert à les transmettre dans les snapshots.
export const FX_KINDS = {
  speed: { bit: 1, icon: '👟', label: 'Vitesse' },
  slow: { bit: 2, icon: '🏋️', label: 'Alourdi' },
  grow: { bit: 4, icon: '🍄', label: 'Géant' },
  power: { bit: 8, icon: '🚀', label: 'Tir puissant' },
  ice: { bit: 16, icon: '❄️', label: 'Glaçage prêt' },
  freeze: { bit: 32, icon: '🧊', label: 'Gelé' },
  ghost: { bit: 64, icon: '👻', label: 'Fantôme' },
  powershot: { bit: 128, icon: '💥', label: 'Powershot' },
  shrinker: { bit: 256, icon: '🤏', label: 'Miniaturisation prête' },
  tiny: { bit: 512, icon: '🐜', label: 'Miniaturisé' },
  glove: { bit: 1024, icon: '🥊', label: 'Gant de boxe' },
};

// `fx` : effet appliqué au joueur (null = effet sur le but adverse) ; `dur` : durée [min, max] en secondes.
export const BONUS_TYPES = {
  speed: { fx: 'speed', icon: '👟', name: 'Chaussures', color: '#f1c40f', dur: [15, 20] },
  weight: { fx: 'slow', icon: '🏋️', name: 'Poids', color: '#95a5a6', dur: [15, 20] },
  goal: { fx: null, icon: '🥅', name: 'Grand but', color: '#e67e22', dur: [15, 20] },
  grow: { fx: 'grow', icon: '🍄', name: 'Champignon géant', color: '#9b59b6', dur: [10, 10] },
  power: { fx: 'power', icon: '🚀', name: 'Tir surpuissant', color: '#e74c3c', dur: [15, 20] },
  ice: { fx: 'ice', icon: '❄️', name: 'Glaçage', color: '#74b9ff', dur: [15, 20] },
  ghost: { fx: 'ghost', icon: '👻', name: 'Fantôme', color: '#b2bec3', dur: [10, 10] },
  powershot: { fx: 'powershot', icon: '💥', name: 'Powershot', color: '#8e44ad', dur: [12, 15] },
  shrink: { fx: 'shrinker', icon: '🤏', name: 'Miniaturisation', color: '#1abc9c', dur: [10, 15] },
  glove: { fx: 'glove', icon: '🥊', name: 'Gant de boxe', color: '#c0392b', dur: [15, 20] },
};

// Bonus de malade : événements globaux rares (affectent tout le terrain), choisis à la création de salle.
export const MALADE_TYPES = {
  fireball: { icon: '🔥', name: 'Boule de feu' },
  snow: { icon: '🌨️', name: 'Tempête de neige' },
};

export const MALADE = {
  INTERVAL_S: [30, 40], // délai aléatoire entre deux événements de malade (au moins un toutes les 30 à 40 s)
  FIREBALL_COUNT: 3, // boules de feu lancées par événement
  FIREBALL_GAP_S: 0.9,
  FIREBALL_SPEED: 560,
  FIREBALL_R: 26,
  FIREBALL_PUSH: 520,
  SNOW_S: 15,
};

// Frottements pendant la neige : les joueurs et le ballon glissent un peu plus que d'habitude.
export const SNOW_DAMP = { player: 0.97, ball: 0.985 };

// Coup d'envoi : seule une équipe le donne, passe obligatoire vers un coéquipier.
export const KICKOFF = {
  CIRCLE_R: 90, // rond central : l'équipe adverse ne peut pas y entrer avant la passe
  PASS_TIMEOUT_S: 4, // passe automatique au bout de ce délai
  AUTO_PASS_SPEED: 380,
};

// Option « passe obligatoire » : les buts sont verrouillés tant que l'équipe n'a pas fait assez de passes.
export const PASS_LOCK = { PASSES: 3 };
