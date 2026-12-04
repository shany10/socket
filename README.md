# Sondages Socket.IO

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
