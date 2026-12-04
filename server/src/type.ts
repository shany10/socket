import type { Server, Socket } from "socket.io";

export type Participant = {
  pseudo: string;
  room: string | null;
  socketId: string;
};
export type Poll = {
  id: number;
  room: string;
  question: string;
  choices: string[];
  open: boolean;
  endsAt?: number;
};
export type Vote = {
  pollId: Poll["id"];
  pseudo: Participant["pseudo"];
  choice: string;
};

export type Result<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; reason: string };
export type Ack<T = undefined> = (res: Result<T>) => void;

export type PollResults = {
  pollId: number;
  counts: Record<string, number>;
  total: number;
};
export type PollState = {
  room: string;
  poll: Poll | null;
  results: PollResults | null;
};

export interface ClientToServerEvents {
  "message:private": (
    payload: { pseudo: string; text: string },
    ack: Ack,
  ) => void;
  "room:join": (payload: { room: string }, ack: Ack<{ room: string }>) => void;
  "poll:open": (
    payload: {
      room: string;
      question: string;
      choices: string[];
      durationSec?: number;
    },
    ack: Ack<Poll>,
  ) => void;
  "poll:close": (payload: { room: string }, ack: Ack<Poll>) => void;
  "poll:vote": (
    payload: { pollId: number; choice: string },
    ack: Ack<PollResults>,
  ) => void;
}

export interface ServerToClientEvents {
  "room:current": (payload: { room: string }) => void;
  "poll:myvote": (payload: { pollId: number; choice: string }) => void;
  "message:private": (payload: { text: string }) => void;
  "room:stats": (payload: {
    room: string;
    present: number;
    voted: number;
  }) => void;
  "room:list": (rooms: string[]) => void;
  "room:presence": (payload: { room: string; pseudos: string[] }) => void;
  "poll:state": (state: PollState) => void;
  "poll:results": (results: PollResults & { room: string }) => void;
}

export type InterServerEvents = Record<string, never>;

export type SocketData =
  | { role: "animateur" }
  | { role: "participant"; pseudo: string };

export type AppServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
