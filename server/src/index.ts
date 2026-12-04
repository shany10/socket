import express from "express";
import http from "http";
import { Server } from "socket.io";
import type {
  AppServer,
  AppSocket,
  Ack,
  Poll,
  PollResults,
  PollState,
  Participant,
  Result,
  Vote,
} from "./type";

const PORT = Number(process.env.PORT) || 3001;
const ANIMATOR_TOKEN = process.env.ANIMATOR_TOKEN ?? "";

const ROOMS: readonly string[] = ["general", "dev", "design"];
const ANIMATORS_CHANNEL = "animateurs";
const roomChannel = (room: string): string => `room:${room}`;

const participants = new Map<string, Participant>();
const lastPollByRoom = new Map<string, Poll>();
const votes = new Map<string, Vote>();
const voteKey = (pollId: number, pseudo: string): string =>
  `${pollId}:${pseudo}`;
let nextPollId = 1;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isKnownRoom = (v: unknown): v is string =>
  isString(v) && ROOMS.includes(v);

const fail = (reason: string): Result<never> => ({ ok: false, reason });

function reply<T>(ack: unknown, res: Result<T>): void {
  if (typeof ack === "function") (ack as Ack<T>)(res);
}

function computeResults(poll: Poll): PollResults {
  const counts: Record<string, number> = {};
  for (const c of poll.choices) counts[c] = 0;
  let total = 0;
  for (const v of votes.values()) {
    if (v.pollId === poll.id && v.choice in counts) {
      counts[v.choice] += 1;
      total += 1;
    }
  }
  return { pollId: poll.id, counts, total };
}

function pollState(room: string): PollState {
  const poll = lastPollByRoom.get(room) ?? null;
  return { room, poll, results: poll ? computeResults(poll) : null };
}

function pseudosIn(room: string): string[] {
  return [...participants.values()]
    .filter((p) => p.room === room)
    .map((p) => p.pseudo);
}

function statsFor(room: string): {
  room: string;
  present: number;
  voted: number;
} {
  const poll = lastPollByRoom.get(room);
  const inRoom = pseudosIn(room);
  const voted = poll
    ? inRoom.filter((p) => votes.has(voteKey(poll.id, p))).length
    : 0;
  return { room, present: inRoom.length, voted };
}

function broadcastStats(io: AppServer, room: string): void {
  io.to(ANIMATORS_CHANNEL).emit("room:stats", statsFor(room));
}

function broadcastPresence(io: AppServer, room: string): void {
  broadcastStats(io, room);
  const payload = { room, pseudos: pseudosIn(room) };
  io.to(roomChannel(room)).emit("room:presence", payload);
  io.to(ANIMATORS_CHANNEL).emit("room:presence", payload);
}

const closeTimers = new Map<string, NodeJS.Timeout>();
const lastRoomByPseudo = new Map<string, string>();

function enterRoom(socket: AppSocket, pseudo: string, room: string): void {
  const me = participants.get(pseudo);
  if (!me) return;
  void socket.join(roomChannel(room));
  me.room = room;
  lastRoomByPseudo.set(pseudo, room);
  broadcastPresence(io, room);
  const state = pollState(room);
  socket.emit("room:current", { room });
  socket.emit("poll:state", state);
  // Choix personnel : envoyé uniquement à ce socket
  const mine = state.poll
    ? votes.get(voteKey(state.poll.id, pseudo))
    : undefined;
  if (state.poll && mine)
    socket.emit("poll:myvote", { pollId: state.poll.id, choice: mine.choice });
}

function closePoll(poll: Poll): void {
  const timer = closeTimers.get(poll.room);
  if (timer) {
    clearTimeout(timer);
    closeTimers.delete(poll.room);
  }
  poll.open = false;
  const state = pollState(poll.room);
  io.to(roomChannel(poll.room)).emit("poll:state", state);
  io.to(ANIMATORS_CHANNEL).emit("poll:state", state);
}

const app = express();
const server = http.createServer(app);
const io: AppServer = new Server(server, { transports: ["websocket"] });

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

io.use((socket, next) => {
  const auth: unknown = socket.handshake.auth;
  if (!isRecord(auth)) return next(new Error("Authentification requise"));

  if (auth.role === "animateur") {
    if (ANIMATOR_TOKEN && auth.token === ANIMATOR_TOKEN) {
      socket.data = { role: "animateur" };
      return next();
    }
    return next(new Error("Token animateur invalide"));
  }
  if (auth.role === "participant") {
    if (!isString(auth.pseudo)) return next(new Error("Pseudo requis"));
    const pseudo = auth.pseudo.trim();
    if (pseudo === "" || pseudo.length > 30)
      return next(new Error("Pseudo requis (30 caractères max)"));
    if (participants.has(pseudo)) return next(new Error("Pseudo déjà utilisé"));
    participants.set(pseudo, { pseudo, room: null, socketId: socket.id });
    socket.data = { role: "participant", pseudo };
    return next();
  }
  next(new Error("Rôle invalide"));
});

io.on("connection", (socket: AppSocket) => {
  const data = socket.data;

  if (data.role === "animateur") {
    void socket.join(ANIMATORS_CHANNEL);
    socket.emit("room:list", [...ROOMS]);
    for (const room of ROOMS) {
      socket.emit("room:presence", { room, pseudos: pseudosIn(room) });
      socket.emit("poll:state", pollState(room));
      socket.emit("room:stats", statsFor(room));
    }

    socket.on("message:private", (payload, ack) => {
      if (socket.data.role !== "animateur")
        return reply(ack, fail("Action réservée à l'animateur"));
      if (
        !isRecord(payload) ||
        !isString(payload.pseudo) ||
        !isString(payload.text)
      )
        return reply(ack, fail("Données invalides"));
      const text = payload.text.trim();
      if (text === "" || text.length > 500)
        return reply(ack, fail("Message invalide (1 à 500 caractères)"));
      const target = participants.get(payload.pseudo);
      if (!target || !target.room)
        return reply(ack, fail("Destinataire absent"));
      io.to(target.socketId).emit("message:private", { text });
      reply(ack, { ok: true, data: undefined });
    });

    socket.on("room:join", (_payload, ack) =>
      reply(ack, fail("Action réservée aux participants")),
    );
    socket.on("poll:vote", (_payload, ack) =>
      reply(ack, fail("Action réservée aux participants")),
    );

    socket.on("poll:open", (payload, ack) => {
      if (socket.data.role !== "animateur")
        return reply(ack, fail("Action réservée à l'animateur"));
      if (!isRecord(payload)) return reply(ack, fail("Données invalides"));
      const { room, question, choices, durationSec } = payload;
      if (!isKnownRoom(room)) return reply(ack, fail("Salle inconnue"));
      if (!isString(question) || question.trim() === "")
        return reply(ack, fail("Question requise"));
      if (
        !Array.isArray(choices) ||
        choices.length < 2 ||
        choices.length > 4 ||
        !choices.every((c): c is string => isString(c) && c.trim() !== "")
      )
        return reply(ack, fail("2 à 4 choix non vides requis"));
      const clean = choices.map((c) => c.trim());
      if (new Set(clean).size !== clean.length)
        return reply(ack, fail("Choix en double"));
      if (lastPollByRoom.get(room)?.open)
        return reply(ack, fail("Un sondage est déjà ouvert dans cette salle"));

      let endsAt: number | undefined;
      if (durationSec !== undefined && durationSec !== null) {
        if (
          typeof durationSec !== "number" ||
          !Number.isInteger(durationSec) ||
          durationSec < 5 ||
          durationSec > 3600
        )
          return reply(ack, fail("Durée invalide (5 à 3600 secondes)"));
        endsAt = Date.now() + durationSec * 1000;
      }

      const poll: Poll = {
        id: nextPollId++,
        room,
        question: question.trim(),
        choices: clean,
        open: true,
        ...(endsAt !== undefined ? { endsAt } : {}),
      };
      lastPollByRoom.set(room, poll);
      if (endsAt !== undefined) {
        const pollId = poll.id;
        const timer = setTimeout(
          () => {
            const current = lastPollByRoom.get(room);
            if (current && current.id === pollId && current.open)
              closePoll(current);
          },
          Math.max(0, endsAt - Date.now()),
        );
        closeTimers.set(room, timer);
      }
      const state = pollState(room);
      io.to(roomChannel(room)).emit("poll:state", state);
      io.to(ANIMATORS_CHANNEL).emit("poll:state", state);
      broadcastStats(io, room);
      reply(ack, { ok: true, data: poll });
    });

    socket.on("poll:close", (payload, ack) => {
      if (socket.data.role !== "animateur")
        return reply(ack, fail("Action réservée à l'animateur"));
      if (!isRecord(payload) || !isKnownRoom(payload.room))
        return reply(ack, fail("Salle invalide"));
      const poll = lastPollByRoom.get(payload.room);
      if (!poll || !poll.open) return reply(ack, fail("Aucun sondage ouvert"));
      closePoll(poll);
      reply(ack, { ok: true, data: poll });
    });
  } else {
    const { pseudo } = data;
    socket.emit("room:list", [...ROOMS]);

    socket.on("message:private", (_payload, ack) =>
      reply(ack, fail("Action réservée à l'animateur")),
    );
    socket.on("poll:open", (_payload, ack) =>
      reply(ack, fail("Action réservée à l'animateur")),
    );
    socket.on("poll:close", (_payload, ack) =>
      reply(ack, fail("Action réservée à l'animateur")),
    );

    socket.on("room:join", (payload, ack) => {
      if (!isRecord(payload) || !isKnownRoom(payload.room))
        return reply(ack, fail("Salle inconnue"));
      const me = participants.get(pseudo);
      if (!me) return reply(ack, fail("Participant introuvable"));
      const target = payload.room;
      const previous = me.room;
      if (previous === target)
        return reply(ack, { ok: true, data: { room: target } });

      if (previous) {
        void socket.leave(roomChannel(previous));
        me.room = null;
        broadcastPresence(io, previous);
      }
      enterRoom(socket, pseudo, target);
      reply(ack, { ok: true, data: { room: target } });
    });

    socket.on("poll:vote", (payload, ack) => {
      if (!isRecord(payload)) return reply(ack, fail("Données invalides"));
      const { pollId, choice } = payload;
      if (typeof pollId !== "number" || !isString(choice))
        return reply(ack, fail("Données invalides"));
      const me = participants.get(pseudo);
      const poll = me?.room ? lastPollByRoom.get(me.room) : undefined;
      if (!me || !poll || poll.id !== pollId)
        return reply(ack, fail("Sondage introuvable dans votre salle"));
      if (!poll.open) return reply(ack, fail("Sondage fermé"));
      if (!poll.choices.includes(choice))
        return reply(ack, fail("Choix invalide"));
      if (votes.has(voteKey(pollId, pseudo)))
        return reply(ack, fail("Vous avez déjà voté"));

      votes.set(voteKey(pollId, pseudo), { pollId, pseudo, choice });
      socket.emit("poll:myvote", { pollId, choice });
      const results = computeResults(poll);
      const out = { room: poll.room, ...results };
      io.to(roomChannel(poll.room)).emit("poll:results", out);
      io.to(ANIMATORS_CHANNEL).emit("poll:results", out);
      broadcastStats(io, poll.room);
      reply(ack, { ok: true, data: results });
    });

    socket.on("disconnect", () => {
      const me = participants.get(pseudo);
      if (!me || me.socketId !== socket.id) return;
      participants.delete(pseudo);
      if (me.room) broadcastPresence(io, me.room);
    });

    const remembered = lastRoomByPseudo.get(pseudo);
    if (remembered) enterRoom(socket, pseudo, remembered);
  }

  console.log(`Client connecté: ${socket.id} (${data.role})`);
});

server.listen(PORT, () => console.log(`Serveur Socket.IO sur le port ${PORT}`));
