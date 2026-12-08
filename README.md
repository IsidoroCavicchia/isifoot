# Izi Foot

Jeu de football multijoueur en ligne, vue du dessus, inspiré de HaxBall. Frontend en HTML / CSS / JavaScript vanilla (Canvas 2D), serveur Node.js minimal avec WebSocket.

## Architecture

- **Frontend (navigateur)** : `client/` — interface, rendu Canvas, saisie clavier, interpolation des positions. Aucun framework.
- **Serveur (Node.js)** : `server/` — salles, équipes (max 11 par équipe), machine à états du match, simulation physique, validation des buts, score et chrono officiels. Les clients n'envoient que leurs **inputs**.
- **Code partagé** : `shared/` — constantes et physique (`physics.js`), utilisés par le serveur ; les constantes sont aussi chargées par le client pour le dessin.
- Seule dépendance : [`ws`](https://github.com/websockets/ws) (WebSocket côté serveur Node, qui n'a pas de serveur WebSocket natif stable).

Un site statique seul ne suffit pas pour un multijoueur fiable : le serveur est nécessaire pour synchroniser les joueurs et garantir le score.

## Lancer en local

```powershell
npm install
npm start
```

Puis ouvrir http://localhost:3000 dans plusieurs onglets (ou plusieurs machines du même réseau via `http://<ip-de-la-machine>:3000`). Le port se change avec la variable `PORT`.

## Contrôles

- Déplacement : `WASD` (position physique des touches : `ZQSD` sur clavier AZERTY) ou flèches.
- Orientation : souris (le personnage regarde le curseur) ou `Q` / `E` ; sans souris, il regarde dans sa direction de déplacement.
- Tir : maintenir `Espace` ou le clic gauche pour charger (barre de puissance en bas, flèche de direction), relâcher pour tirer. Le ballon doit être devant le joueur et à portée.

## Déroulement

1. Choisir un pseudo, créer une salle (durée, changement d'équipe en match ou non) ou rejoindre avec un code / depuis la liste.
2. Dans le lobby, choisir Rouge ou Bleu ; l'hôte (premier arrivé) démarre le match.
3. `Starting` (3 s) → `Playing` → `Goal` (pause 2,5 s, remise au centre) → `Finished` (résultat, l'hôte choisit Rejouer ou Retour au lobby).

## Limites connues

- Pas de reconnexion à une salle : une connexion perdue fait quitter la salle (la place est libérée immédiatement) et le client se reconnecte à l'accueil.
- Pas de prédiction côté client : les déplacements ont la latence réseau, atténuée par l'interpolation (≈100 ms de retard d'affichage).
- Pas de persistance : salles et scores en mémoire.
