# Sondages Socket.IO

Application de sondages en temps réel (Node.js, TypeScript strict, Socket.IO en WebSocket uniquement).

Dépôt Git : https://github.com/shany10/socket

## Prérequis

- Docker et Docker Compose (Docker Desktop récent).
- Port `3000` libre.

## Lancement

```bash
docker compose up -d --build
```

Variable optionnelle : `ANIMATOR_TOKEN` (voir `.env.example`, défaut `animateur-test-123`).

## URL et token de test

- Participant : http://localhost:3000/participant.html
- Animateur : http://localhost:3000/animateur.html
- Token animateur de test : `animateur-test-123`

## Tests de refus et d'isolation

Avec l'application lancée : `cd server && npm install && npx tsx scripts/e2e.ts`
(token invalide, pseudo vide/doublon, salle inconnue, droits, choix invalides, double vote, sondage fermé, isolation entre 3 salles).

## Modèle (serveur, en mémoire)

- `Participant`, `Poll`, `Vote` (voir `server/src/index.ts`).
- Salles fixes : `general`, `dev`, `design`. Ids de sondage auto-incrémentés.
- Votes stockés par clé `(pollId, pseudo)`, indépendants du socket.
- Salons internes : `room:<nom>` (participants d'une salle) et `animateurs`.

## Réponse commune (acquittements)

`{ ok: true, data }` ou `{ ok: false, reason }`.

## Connexion

`auth: { role: "participant", pseudo }` ou `{ role: "animateur", token }`.
Refus via `connect_error` (token invalide, pseudo vide ou déjà utilisé).

## Événements

| Événement       | Sens                         | Payload                                   |
| --------------- | ---------------------------- | ----------------------------------------- |
| `room:list`     | serveur → client             | `string[]`                                |
| `room:join`     | participant → serveur        | `{ room }`, ack `{ room }`                |
| `room:presence` | serveur → salle + animateurs | `{ room, pseudos }`                       |
| `poll:open`     | animateur → serveur          | `{ room, question, choices }`, ack `Poll` |
| `poll:close`    | animateur → serveur          | `{ room }`, ack `Poll`                    |
| `poll:state`    | serveur → salle + animateurs | `{ room, poll, results }`                 |
| `poll:vote`     | participant → serveur        | `{ pollId, choice }`, ack résultats       |
| `poll:results`  | serveur → salle + animateurs | `{ room, pollId, counts, total }`         |

Toutes les données reçues sont validées à l'exécution (`unknown` + gardes de type).

## Erreurs (`reason` ou `connect_error`)

| Contexte     | Message                                                                                                                                                                 |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Connexion    | `Authentification requise`, `Token animateur invalide`, `Pseudo requis`, `Pseudo déjà utilisé`, `Rôle invalide`                                                         |
| `room:join`  | `Salle inconnue`, `Action réservée aux participants`                                                                                                                    |
| `poll:open`  | `Action réservée à l'animateur`, `Salle inconnue`, `Question requise`, `2 à 4 choix non vides requis`, `Choix en double`, `Un sondage est déjà ouvert dans cette salle` |
| `poll:close` | `Action réservée à l'animateur`, `Salle invalide`, `Aucun sondage ouvert`                                                                                               |
| `poll:vote`  | `Données invalides`, `Sondage introuvable dans votre salle`, `Sondage fermé`, `Choix invalide`, `Vous avez déjà voté`                                                   |

## Temps réel

Le transport est forcé à `websocket` (client et serveur). Aucune requête HTTP ne porte les interactions ; `/health` sert uniquement au diagnostic.

## Fonctionnalités

> À ajuster selon l'énoncé exact (les intitulés F/B n'étaient pas dans le dépôt).

| Id         | Statut                                                  |
| ---------- | ------------------------------------------------------- |
| F1 à F10   | À renseigner : terminé / non terminé selon l'énoncé     |
| B3         | Terminé (présents et votants par salle, côté animateur) |
| B1, B2, B4 | Non terminé                                             |
