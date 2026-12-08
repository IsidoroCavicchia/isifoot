# Cahier des charges — Jeu de football multijoueur navigateur (HTML/CSS/JavaScript)

## Vision

Créer un jeu de football **multijoueur en ligne jouable directement dans le navigateur**, inspiré de HaxBall : vue du dessus, parties rapides, contrôles simples, ballon physique et score.

Le projet doit privilégier une solution **HTML, CSS et JavaScript natifs**, sans framework frontend si possible. L'expérience doit être fluide, claire et facile à lancer/développer.

> Important : HTML/CSS/JavaScript côté navigateur suffisent pour l'interface et le gameplay client, mais un jeu en ligne à plusieurs joueurs nécessite aussi un serveur pour synchroniser les joueurs et sécuriser le score. Favoriser un backend JavaScript minimal (Node.js + WebSocket, par exemple) si un serveur est nécessaire. Ne pas prétendre qu'un simple site statique permet à lui seul un multijoueur Internet fiable.

## Stack souhaitée

- Frontend : HTML5, CSS3 et JavaScript vanilla (ES modules).
- Rendu du terrain : Canvas 2D.
- Multijoueur : WebSocket.
- Serveur temps réel minimal : Node.js + JavaScript, sans framework lourd si possible.
- Physique : simulation simple codée en JavaScript, isolée dans un module.
- Pas d'Angular, React, Vue ou autre framework.
- Éviter les dépendances externes sauf si elles simplifient réellement la physique ou le réseau. Si une bibliothèque est proposée, expliquer pourquoi et demander/indiquer clairement son intérêt.

## Fonctionnalités

### 1. Lobby
- Écran d'accueil permettant de créer une salle ou d'en rejoindre une.
- Afficher les salles disponibles ou permettre de rejoindre avec un code.
- Demander un pseudo au joueur.
- Afficher la liste des joueurs connectés, répartis par équipe.
- Montrer le nombre de joueurs de chaque équipe : Rouge `x/11`, Bleu `x/11`.
- Indiquer l'état de la salle : attente, démarrage, partie en cours ou terminée.
- Gérer les joueurs qui quittent la salle ou perdent leur connexion.

### 2. Équipes
- Deux équipes par défaut : **Rouge** et **Bleue**.
- Lorsqu'un joueur rejoint le lobby, il peut choisir librement son équipe.
- Maximum **11 joueurs par équipe**, donc **22 joueurs humains au total**.
- Si une équipe est pleine, empêcher de la rejoindre et afficher un message compréhensible.
- Permettre de changer d'équipe avant le début du match.
- Pendant le match, le changement d'équipe doit être désactivé par défaut (option configurable).
- Libérer immédiatement une place lorsqu'un joueur quitte.

### 3. Terrain et jeu
- Terrain vu du dessus, dessiné sur Canvas.
- Afficher les lignes du terrain, le cercle central, les surfaces et les deux buts.
- Joueurs représentés par des cercles ou sprites simples, aux couleurs de leur équipe, avec leur pseudo.
- Ballon rond avec déplacement, vitesse, rebonds et collisions.
- Déplacements fluides au clavier :
  - `WASD` ou flèches directionnelles.
  - Espace ou clic pour frapper/pousser le ballon (choisir le contrôle le plus agréable et documenter le choix).
- Collisions simples entre joueurs, ballon et limites du terrain.
- Gameplay arcade accessible, inspiré de HaxBall, sans chercher une simulation réaliste complexe au départ.
- Adapter le canvas à la taille de l'écran tout en conservant les proportions du terrain.

### 4. Score et déroulement
- Afficher en permanence le score, par exemple `ROUGE 0 — 0 BLEU`.
- Détecter un but lorsque le ballon franchit entièrement la ligne de but dans la zone valide.
- Incrémenter le score de l'équipe opposée au but.
- Le serveur valide le but pour empêcher les faux scores et les doubles incréments.
- Afficher une annonce de but et suspendre brièvement le jeu.
- Replacer le ballon au centre et les joueurs à leurs positions de départ.
- Prévoir une durée configurable (par défaut, par exemple 5 minutes) et un compte à rebours.
- À la fin du temps : afficher le résultat (victoire, défaite ou égalité).
- Proposer « Rejouer » ou « Retour au lobby ».

### 5. Interface
- Design moderne, sportif et minimaliste.
- Lobby avec pseudo, choix d'équipe, liste des joueurs et bouton prêt/démarrer.
- HUD de match : score, temps restant, équipes et état réseau.
- Messages d'événement : joueur arrivé, joueur parti, équipe complète, but marqué, match terminé.
- Responsive, avec priorité à l'expérience desktop.
- Prévoir des états visuels pour les boutons : normal, hover, disabled et sélectionné.
- Ne pas surcharger l'écran de jeu : priorité à la visibilité du terrain.

## Multijoueur et architecture

### Autorité serveur
Le serveur doit être la source officielle pour :
- Les salles et leurs joueurs.
- Les équipes et leur limite de 11.
- L'état du match.
- Le score et le temps officiel.
- La validation des buts.
- La simulation de jeu partagée, idéalement les positions et collisions essentielles.

Les clients transmettent des **inputs** (directions, action de frappe), et non un score arbitraire ou des positions autoritaires.

### Synchronisation
- Utiliser WebSocket pour la communication temps réel.
- Envoyer les états de jeu à une fréquence configurable et raisonnable.
- Interpoler les positions côté client pour rendre les mouvements fluides.
- Gérer les déconnexions, reconnexions et erreurs réseau.
- Valider les messages reçus et limiter le spam.
- Tester jusqu'à 22 joueurs dans une même salle.

### Structure de fichiers suggérée

```text
football-browser-game/
├── client/
│   ├── index.html
│   ├── css/
│   │   └── style.css
│   ├── js/
│   │   ├── main.js
│   │   ├── ui.js
│   │   ├── game.js
│   │   ├── canvas-renderer.js
│   │   ├── input.js
│   │   ├── physics.js
│   │   └── network.js
│   └── assets/
├── server/
│   ├── server.js
│   ├── rooms.js
│   ├── game-state.js
│   ├── physics.js
│   └── package.json
├── README.md
└── .gitignore
```

Cette structure est indicative : l'adapter si une organisation plus simple et propre est préférable.

## États du match

Mettre en place une machine à états explicite :
- `Waiting` : lobby, les joueurs rejoignent et choisissent leur équipe.
- `Starting` : compte à rebours avant le coup d'envoi.
- `Playing` : partie en cours.
- `Goal` : but, annonce et remise en jeu.
- `Finished` : temps écoulé et résultat affiché.

## Modèle de données minimal

- `Room` : identifiant, code, nom, statut, joueurs, configuration.
- `Player` : identifiant, pseudo, équipe, connexion, inputs et position.
- `Team` : identifiant, nom, couleur et joueurs.
- `Ball` : position, vitesse.
- `Match` : score rouge, score bleu, durée/temps restant, état.

## Sécurité et robustesse
- Ne jamais faire confiance au score envoyé par un client.
- Vérifier côté serveur les changements d'équipe et les places disponibles.
- Refuser les actions non autorisées selon l'état du match.
- Nettoyer les joueurs déconnectés.
- Limiter la taille et la fréquence des messages WebSocket.
- Éviter les données personnelles ou comptes utilisateurs dans le MVP.

## Plan de réalisation

### Phase 1 — Prototype solo
- Créer la page HTML et le style de base.
- Dessiner le terrain dans Canvas.
- Déplacer un joueur.
- Ajouter le ballon, les collisions simples et les buts.
- Ajouter le score local.

### Phase 2 — Lobby et équipes
- Créer le serveur WebSocket minimal.
- Créer/rejoindre une salle.
- Choisir Rouge ou Bleu.
- Appliquer strictement la limite de 11 joueurs par équipe.
- Synchroniser la liste des joueurs.

### Phase 3 — Multijoueur
- Synchroniser les inputs et l'état de jeu.
- Fluidifier les déplacements avec interpolation.
- Synchroniser ballon, score et chronomètre.
- Gérer les déconnexions.

### Phase 4 — Match complet
- Compte à rebours et durée.
- Détection et validation serveur des buts.
- Remise en jeu après but.
- Fin de match et possibilité de rejouer.

### Phase 5 — Polissage
- Responsive et amélioration UI.
- Sons/animations facultatifs.
- Tests réseau et charge à 22 joueurs.
- Optimisation et documentation de lancement.

## Critères d'acceptation du MVP
- Le jeu se lance dans un navigateur moderne.
- Deux joueurs ou plus peuvent jouer dans une même salle à distance.
- Chaque joueur peut sélectionner Rouge ou Bleu.
- Une équipe ne peut jamais dépasser 11 joueurs.
- Les 22 joueurs peuvent être présents simultanément dans la salle.
- Les déplacements et le ballon sont synchronisés.
- Les buts augmentent le score une seule fois et le score est identique chez tous les joueurs.
- Le temps de match se termine correctement.
- Les joueurs qui quittent libèrent leur place.
- L'interface reste lisible et le jeu jouable sur desktop.

## Instructions à Claude
1. Commence par expliquer brièvement l'architecture retenue et pourquoi elle respecte la préférence HTML/CSS/JavaScript vanilla.
2. Distingue clairement le frontend navigateur et le petit serveur nécessaire au multijoueur.
3. Donne les commandes exactes pour créer les fichiers, installer les dépendances et lancer le jeu localement.
4. Implémente progressivement, en fournissant des fichiers complets et cohérents.
5. Commence par une première version jouable avant d'ajouter les options secondaires.
6. À chaque étape, liste les fichiers créés/modifiés et les étapes de test.
7. N'utilise aucun framework frontend sans justification.
8. Ne présente pas une fonctionnalité comme opérationnelle tant qu'elle n'est pas réellement implémentée.
9. Priorité : **simplicité, fluidité, fun et stabilité**, avec un code accessible à un développeur qui souhaite le faire évoluer.
