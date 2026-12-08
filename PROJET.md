# Izi Foot — Guide de reprise du projet

Jeu de football multijoueur en ligne, vue du dessus, inspiré de HaxBall. Frontend HTML / CSS / JavaScript vanilla (Canvas 2D, ES modules), serveur Node.js + WebSocket. Le cahier des charges d'origine est dans [jeu-foot-haxball-vanilla-js-claude.md](jeu-foot-haxball-vanilla-js-claude.md).

## 1. Démarrage rapide

Prérequis : Node.js 18 ou plus.

```powershell
npm install
npm start          # http://localhost:3000
npm run dev        # idem, avec rechargement automatique du serveur
```

Variables d'environnement du serveur :

| Variable | Rôle | Défaut |
|---|---|---|
| `PORT` | Port HTTP + WebSocket | `3000` |
| `ALLOWED_ORIGINS` | Hôtes autorisés à ouvrir un WebSocket depuis une autre page (séparés par des virgules, ex. `s381phpp1,autre-hote`) | vide : seule la même origine est acceptée |

Le serveur écoute sur toutes les interfaces : les postes du même réseau jouent via `http://<ip-ou-nom-du-poste>:3000`. Le port 3000 doit être autorisé dans le pare-feu Windows (règle entrante TCP, PowerShell en administrateur) :

```powershell
New-NetFirewallRule -DisplayName "Izi Foot" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Domain,Private,Public
```

## 2. Architecture

```
izi-foot/
├── client/                  Navigateur (servi tel quel, aucun build)
│   ├── index.html           3 vues : accueil, lobby, match
│   ├── css/style.css
│   └── js/
│       ├── main.js            Orchestration : messages réseau, vues, boucle de rendu
│       ├── network.js         Client WebSocket (abonnements par type, ping)
│       ├── config.js          URL WebSocket (vide = même serveur ; écrasé au déploiement statique)
│       ├── input.js           Clavier, souris, orientation, charge du tir
│       ├── game.js            Tampon de snapshots + interpolation (100 ms de retard)
│       ├── canvas-renderer.js Dessin : terrain, buts, joueurs, bonus, flèche de tir
│       └── ui.js              Fonctions DOM (lobby, HUD, overlay, barre de puissance)
├── server/                  Node.js (ESM)
│   ├── server.js            HTTP statique, WebSocket, validation des messages, boucle 60 Hz
│   ├── rooms.js             Room, RoomRegistry, diffusion des snapshots et des événements
│   └── game-state.js        Match : machine à états, bonus, effets, buts, snapshot
├── shared/                  Importé par le serveur ET le navigateur
│   ├── constants.js         Dimensions, physique, bonus, effets
│   └── physics.js           Simulation (collisions, tir, conduite de balle)
├── scripts/deploy-static.ps1  Copie le client vers un serveur web statique
├── package.json             Une seule dépendance : ws
└── README.md
```

Principes :

- **Le serveur est l'autorité** : salles, équipes (max 11 par équipe), état du match, score, chrono, buts, physique. Les clients n'envoient que des **inputs** (direction, orientation, touche de tir).
- **Pas de build** : le navigateur charge les modules ES directement. `shared/` est servi sous `/shared/` et importé en relatif (`../shared/constants.js`) pour fonctionner aussi dans un sous-dossier.
- **Boucle serveur** : pas fixe de 60 Hz (`TICK_RATE`), snapshots à 30 Hz (`SNAPSHOT_RATE`). Seules les salles en `starting`, `playing` ou `goal` sont simulées.
- **Rendu client** : interpolation entre snapshots, affichage environ 100 ms dans le passé. Pas de prédiction locale (la latence réseau se ressent).

## 3. Machine à états du match

```
waiting → starting (3 s) → playing ⇄ goal (2,5 s) → finished → (rejouer : starting | retour lobby : waiting)
```

- Seul l'**hôte** (premier arrivé, transféré s'il part) peut démarrer, rejouer ou revenir au lobby.
- Le chrono ne tourne qu'en `playing`. À 0, le match passe en `finished`.
- But : le ballon doit dépasser entièrement la ligne (`x < -r` donne un point à Bleu, `x > W + r` à Rouge). Rouge défend la cage de gauche.
- Les effets de bonus continuent de décompter pendant `goal`, sont remis à zéro au démarrage d'un match et au retour au lobby.

## 4. Protocole WebSocket (JSON)

Endpoint : `/ws`. Messages limités à 1 Ko, seau de jetons de 60 msg/s par connexion.

**Client → serveur**

| `t` | Champs | Effet |
|---|---|---|
| `ping` | `c` | Répond `pong` (mesure de latence) |
| `listRooms` | — | Reçoit `rooms` |
| `create` | `nick`, `name?`, `duration` (1–10 min), `switchInMatch` | Crée la salle et la rejoint |
| `join` | `nick`, `code` (5 caractères) | Rejoint une salle |
| `leave` | — | Quitte la salle |
| `team` | `team` : `red` ou `blue` | Change d'équipe (refusé si équipe pleine ou match en cours sans l'option) |
| `start` / `replay` / `lobby` | — | Hôte uniquement |
| `input` | `dx`, `dy` (-1..1), `kick` (bool), `a` (angle en radians) | Inputs du joueur |

**Serveur → client** : `hello`, `rooms`, `joined`, `room` (état de la salle), `state` (snapshot), `goal`, `event` (message à afficher), `fx` (début ou fin d'un effet pour un joueur), `error`, `left`, `pong`.

**Snapshot (`state.s`)**

| Champ | Contenu |
|---|---|
| `st` | État du match |
| `tl` | Temps restant (s) |
| `ct` | Compte à rebours (starting/goal) |
| `sc` | `[rouge, bleu]` |
| `b` | `[x, y]` du ballon, ou `null` s'il est caché à ce destinataire |
| `bg` | 1 si le ballon est « fantôme » |
| `p` | `[id, x, y, k, fx, angle]` par joueur (`k` : 1 juste après un tir, `fx` : masque d'effets) |
| `bo` | `[id, type, x, y]` des bonus au sol |
| `gw` | `[largeur cage gauche, largeur cage droite]` |

Quand un fantôme est actif, le serveur envoie un snapshot **par équipe** : l'équipe adverse ne reçoit ni le fantôme ni la balle cachée (pas de triche possible côté client).

## 5. Gameplay

**Contrôles**

- Déplacement : `WASD` (position physique des touches, donc `ZQSD` sur AZERTY) ou flèches.
- Orientation : souris (le personnage regarde le curseur) ou `Q` / `E`. Sans mouvement de souris depuis 3 s, il regarde dans sa direction de déplacement.
- Tir : maintenir `Espace` ou le clic gauche pour charger (1 s pour la charge complète), relâcher pour tirer. Le ballon doit être devant le joueur et à portée. La flèche et la barre de puissance en bas de l'écran indiquent direction et force.
- Bump : `Shift` a été retiré. La touche de tir (`Espace` ou clic) sert aussi au bump : relâcher la touche alors que la balle n'est pas à portée de tir pousse les joueurs devant soi (adversaires ou coéquipiers), dans la direction de visée. Cooldown de 1 s (`BUMP` dans `shared/constants.js`). Le ballon n'est pas affecté.

**Physique** (`shared/physics.js`)

- Joueurs et ballon sont des cercles. Collisions élastiques avec masses différentes, montants de buts, murs.
- Coins du terrain arrondis (`FIELD.CORNER_R`) pour que le ballon ne se coince pas.
- Conduite de balle : ressort amorti qui garde le ballon devant le joueur (`DRIBBLE_STIFF`, `DRIBBLE_DAMP`). La balle est orientée dans le sens de course (`DRIBBLE_ORBIT`, `RUN_DIR_MIN_SPEED`).
- Tir : vitesse entre `KICK_MIN` et `KICK_MAX` selon la charge, multipliée par le bonus de tir (`power` ×1,8, `powershot` ×2).
- Vitesse de la simulation réduite de 10 % (`PHYS.TIME_SCALE`). Seule la physique est ralentie ; les timers (match, bonus, événements) restent en temps réel.
- Porteur de balle : quand le ballon est au contact, l'accélération du joueur est multipliée par `PHYS.CARRIER_SPEED_MUL` (0,8), ce qui réduit sa vitesse de pointe. Le bonus Poids s'y ajoute.

**Tableau des buts** : affiché en haut à gauche du stade, dans une colonne réservée (le terrain est décalé pour ne pas l'empiéter). Chaque buteur a `+N` (or) ; un but contre son camp ajoute `-N` (rouge) sur son équipe. Sous le tableau, le compteur de passes s'affiche si la passe obligatoire est active.

**Coup d'envoi** : une seule équipe le donne (tirée au sort au début du match). Après un but, c'est un joueur de l'équipe qui a encaissé qui donne le coup d'envoi suivant. Un rond pointillé de la couleur de l'équipe et le texte « COUP D'ENVOI … : passe obligatoire » s'affichent au centre (snapshot `ko`). Le coup d'envoi se fait par une passe obligatoire : adversaires repoussés hors du rond central tant qu'il n'est pas fait. Si la passe n'est pas faite en 4 s (`KICKOFF.PASS_TIMEOUT_S`), elle est effectuée automatiquement vers le coéquipier le plus proche. Dans les deux cas elle compte comme une passe.

**Passe obligatoire** (option à la création et dans les règles du lobby, `mustPass`) : les buts sont verrouillés par un mur tant que l'équipe qui attaque n'a pas fait `PASS_LOCK.PASSES` (3) passes. Une passe = un toucher d'un coéquipier différent du dernier toucheur. Un toucher adverse remet le compteur à 0. Le compteur revient à 0 à chaque coup d'envoi. Le mur bloque seulement la balle.

**Configuration** : à la création de salle, l'hôte choisit les bonus actifs, les bonus de malade et la passe obligatoire. Dans le lobby, l'hôte peut modifier ces choix (message `config`) ; les autres joueurs voient la liste en lecture seule.

**Bonus** (apparition toutes les 8 à 15 s, 3 au maximum au sol, 20 s de vie au sol)

| Bonus | Effet | Durée |
|---|---|---|
| Chaussures | Vitesse ×1,6 | 15–20 s |
| Poids | Porteur ralenti (×0,4) ; passe au premier joueur touché (protection de 1,5 s contre le renvoi) | 15–20 s |
| Grand but | La cage adverse passe de 180 à 320 px | 15–20 s |
| Champignon | Taille ×3, plus lourd, éjecte les joueurs touchés | 10 s |
| Tir surpuissant | Tir ×1,8 | 15–20 s |
| Powershot | Tir ×2 | 12–15 s |
| Glaçage | Au premier joueur touché : il est gelé 5 s (immobile, ne tire plus) | 15–20 s pour toucher quelqu'un |
| Fantôme | Invisible pour l'équipe adverse ; la balle ne disparaît jamais | 10 s |

**Bonus de malade** (événements globaux, un toutes les 30 à 40 s pendant le match, `MALADE.INTERVAL_S` dans `shared/constants.js`, uniquement les types cochés à la création)

- Boule de feu : des boules de feu traversent le terrain en ligne droite (`MALADE.FIREBALL_COUNT`, `FIREBALL_SPEED`, `FIREBALL_R`). Le premier joueur ou la balle touché est repoussé (`FIREBALL_PUSH`), puis la boule disparaît.
- Tempête de neige : 15 s pendant lesquelles la physique est amortie (`SNOW_DAMP`), avec effet de neige à l'écran.
- Chaque événement affiche une bannière avec son nom et un flash d'écran.

## 6. Où modifier quoi

| Je veux… | Fichier |
|---|---|
| Équilibrer vitesses, tir, frottements, éjection | `PHYS` dans `shared/constants.js` |
| Changer fréquence, durées, multiplicateurs des bonus | `BONUS` et `BONUS_TYPES` dans `shared/constants.js` |
| Ajouter un nouveau bonus | `BONUS_TYPES` (+ `FX_KINDS` s'il a un effet sur un joueur), logique dans `Match.pickupBonuses` / `applyFx` (`server/game-state.js`), dessin dans `drawBonus` / `drawPlayer` (`client/js/canvas-renderer.js`) |
| Changer la taille du terrain ou des cages | `FIELD` dans `shared/constants.js` (le rendu et la physique suivent) |
| Modifier la physique | `shared/physics.js` |
| Règles de match, buts, chrono | `server/game-state.js` |
| Salles, équipes, diffusion réseau | `server/rooms.js`, `server/server.js` |
| Nouveau message réseau | Handler dans `server/server.js` (`handlers`) + `net.on(...)` dans `client/js/main.js` |
| Interface (lobby, HUD) | `client/index.html`, `client/css/style.css`, `client/js/ui.js` |
| Contrôles | `client/js/input.js` |

Règle d'or : toute logique de jeu va côté serveur. Le client ne fait que lire les snapshots et dessiner. Tout texte utilisateur affiché passe par `textContent` (jamais `innerHTML`) ; les pseudos sont nettoyés côté serveur (`cleanNick`).

## 7. Déploiement

### Serveur de jeu (obligatoire)

Un processus Node.js doit tourner en permanence : salles en mémoire, simulation 60 Hz, WebSocket. Il ne peut pas tourner sur un hébergement PHP seul, ni sur Vercel (fonctions serverless, pas de WebSocket persistant). Hébergements adaptés : poste ou serveur avec Node (`npm start`, `pm2` pour la durée), Render, Railway, Fly.io, VPS. Prévoir HTTPS (reverse proxy) si le site est servi en HTTPS : le client passe alors en `wss://`.

### Mode « tout-en-un »

Le serveur Node sert lui-même le client : ouvrir `http://<hôte>:3000`. Rien d'autre à configurer.

### Mode « client statique sur un serveur web + serveur Node à part » (utilisé actuellement)

Le client est copié sur le serveur PHP/IIS `\\s381phpp1\www\Isidoro` (URL : `http://s381phpp1/Isidoro/`, authentification Windows). Le serveur Node tourne sur un poste du réseau.

```powershell
# Redéployer le client (à refaire après chaque modification de client/ ou shared/)
.\scripts\deploy-static.ps1 -Target '\\s381phpp1\www\Isidoro' -WsUrl 'ws://<poste-node>:3000/ws'

# Lancer le serveur Node en autorisant l'origine du site statique
$env:ALLOWED_ORIGINS = 's381phpp1'
npm start
```

Le script copie `client/` et `shared/` vers la cible et réécrit `js/config.js` avec l'URL WebSocket. Points d'attention :

- Il faut ouvrir le site par son URL HTTP (`http://s381phpp1/Isidoro/`), **pas** par le chemin de partage `file://...` : les modules JavaScript y sont bloqués.
- Si le site est ouvert par un autre nom (nom complet, IP), l'ajouter à `ALLOWED_ORIGINS`, sinon le WebSocket est refusé.
- Si le site statique est en HTTPS, le `ws://` est bloqué : prévoir `wss://` derrière un reverse proxy.
- Tant que le serveur Node tourne sur un poste de développement, le jeu s'arrête quand ce poste s'éteint. Pour la durée, le placer sur une machine toujours allumée et redéployer avec le bon `-WsUrl`.
- Après un redéploiement, recharger la page avec `Ctrl+F5` (cache navigateur).

## 8. Tests

Il n'y a pas de suite de tests automatisés. Les vérifications faites jusqu'ici sont des scripts jetables qui importent `server/game-state.js` (la classe `Match` se pilote sans réseau : `addPlayer`, `start`, `update(dt)`, `snapshot`) et un script WebSocket de smoke test (22 joueurs, refus du 23e, limite par équipe, démarrage de match). Piste logique : les transformer en tests `node --test` dans un dossier `test/`.

Pour tester à la main : ouvrir plusieurs onglets sur http://localhost:3000, créer une salle dans l'un, la rejoindre avec les autres.

## 9. Limites connues et pistes d'amélioration

- Pas de reconnexion à une salle : une connexion perdue libère la place et ramène à l'accueil.
- Pas de prédiction côté client : les déplacements ont la latence réseau (atténuée par l'interpolation).
- État en mémoire uniquement : un redémarrage du serveur supprime toutes les salles.
- Pas de sons ni d'animations de but.
- Pas de test de charge au-delà de 22 joueurs dans une salle.
- Équilibrage des bonus, du tir et de la conduite de balle à affiner en jouant.
- Pas de linter ni de formatage configurés : l'éditeur signale surtout des remarques de style (ternaires imbriquées, complexité de `stepWorld`, `ballWalls`, `Room.update`) qui peuvent être traitées en refactorisant ces fonctions.
