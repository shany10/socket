import { io, type Socket } from "socket.io-client";

const URL = process.env.URL ?? "http://localhost:3000";
const TOKEN = process.env.ANIMATOR_TOKEN ?? "animateur-test-123";

type Res = { ok: boolean; reason?: string };
let failures = 0;
const check = (name: string, cond: boolean): void => {
  if (!cond) failures++;
  console.log(`${cond ? "OK  " : "FAIL"} ${name}`);
};

function connect(auth: Record<string, string>): Promise<Socket | string> {
  return new Promise((resolve) => {
    const s = io(URL, { transports: ["websocket"], auth, reconnection: false });
    s.on("connect", () => resolve(s));
    s.on("connect_error", (e) => {
      s.close();
      resolve(e.message);
    });
  });
}
const call = (s: Socket, ev: string, p: unknown): Promise<Res> =>
  new Promise((r) => s.emit(ev, p, (res: Res) => r(res)));
const wait = (ms: number): Promise<void> =>
  new Promise((r) => setTimeout(r, ms));
const sock = (x: Socket | string): Socket => {
  if (typeof x === "string") throw new Error(x);
  return x;
};

type Open = Res & { data: { id: number; endsAt?: number } };
const openPoll = (
  anim: Socket,
  room: string,
  extra: Record<string, unknown> = {},
): Promise<Open> =>
  call(anim, "poll:open", {
    room,
    question: "bonus",
    choices: ["x", "y"],
    ...extra,
  }) as Promise<Open>;

// b est dans "dev", c dans "design" (état hérité des tests de base)
async function bonus(
  anim: Socket,
  _a: Socket,
  b: Socket,
  c: Socket,
): Promise<void> {
  // ---------- B3 : statistiques présents / votants ----------
  const stats: Record<string, { present: number; voted: number }> = {};
  anim.on(
    "room:stats",
    (s: { room: string; present: number; voted: number }) => {
      stats[s.room] = s;
    },
  );
  const p1 = await openPoll(anim, "dev");
  await wait(200);
  check(
    "B3 ouverture : 1 présent, 0 votant",
    stats.dev?.present === 1 && stats.dev?.voted === 0,
  );
  await call(b, "poll:vote", { pollId: p1.data.id, choice: "x" });
  await wait(200);
  check("B3 vote : 1 votant", stats.dev?.voted === 1);
  const d = sock(await connect({ role: "participant", pseudo: "d" }));
  await call(d, "room:join", { room: "dev" });
  await wait(200);
  check(
    "B3 arrivée : 2 présents, 1 votant",
    stats.dev?.present === 2 && stats.dev?.voted === 1,
  );
  d.close();
  await wait(300);
  check("B3 départ : 1 présent", stats.dev?.present === 1);
  await call(anim, "poll:close", { room: "dev" });

  // ---------- B4 : message privé ----------
  const msgs: Record<string, string[]> = { b: [], c: [] };
  b.on("message:private", (m: { text: string }) => msgs.b.push(m.text));
  c.on("message:private", (m: { text: string }) => msgs.c.push(m.text));
  check(
    "B4 participant ne peut pas envoyer",
    !(await call(b, "message:private", { pseudo: "c", text: "hi" })).ok,
  );
  check(
    "B4 destinataire absent refusé",
    !(await call(anim, "message:private", { pseudo: "zz", text: "hi" })).ok,
  );
  check(
    "B4 message vide refusé",
    !(await call(anim, "message:private", { pseudo: "b", text: " " })).ok,
  );
  check(
    "B4 envoi OK",
    (await call(anim, "message:private", { pseudo: "b", text: "secret" })).ok,
  );
  await wait(300);
  check("B4 destinataire reçoit", msgs.b.includes("secret"));
  check("B4 autres ne reçoivent pas", msgs.c.length === 0);

  // ---------- B2 : durée et minuteur ----------
  check(
    "B2 durée invalide refusée",
    !(await openPoll(anim, "dev", { durationSec: 1 })).ok,
  );
  check(
    "B2 durée non numérique refusée",
    !(await openPoll(anim, "dev", { durationSec: "10" })).ok,
  );
  const timed = await openPoll(anim, "dev", { durationSec: 5 });
  check(
    "B2 échéance absolue fournie",
    timed.ok && typeof timed.data.endsAt === "number",
  );
  check(
    "B2 fermeture manuelle OK",
    (await call(anim, "poll:close", { room: "dev" })).ok,
  );
  const next = await openPoll(anim, "dev");
  await wait(5700);
  check(
    "B2 ancien minuteur ne ferme pas un autre sondage",
    (await call(b, "poll:vote", { pollId: next.data.id, choice: "x" })).ok,
  );
  await call(anim, "poll:close", { room: "dev" });
  const auto = await openPoll(anim, "dev", { durationSec: 5 });
  await wait(5700);
  check(
    "B2 clôture automatique",
    !(await call(b, "poll:vote", { pollId: auto.data.id, choice: "x" })).ok,
  );

  // ---------- B1 : reconnexion et restauration ----------
  const p2 = await openPoll(anim, "design");
  const e1 = sock(await connect({ role: "participant", pseudo: "e" }));
  await call(e1, "room:join", { room: "design" });
  await call(e1, "poll:vote", { pollId: p2.data.id, choice: "y" });
  const cVote: string[] = [];
  c.on("poll:myvote", () => cVote.push("leak"));
  e1.close();
  await wait(400);

  const e2 = io(URL, {
    transports: ["websocket"],
    auth: { role: "participant", pseudo: "e" },
    reconnection: false,
  });
  const seen: { room?: string; state?: number; vote?: string } = {};
  e2.on("room:current", (r: { room: string }) => (seen.room = r.room));
  e2.on("poll:state", (s: { poll: { id: number } | null }) => {
    seen.state = s.poll?.id;
  });
  e2.on("poll:myvote", (v: { choice: string }) => (seen.vote = v.choice));
  await wait(600);
  check("B1 salle réintégrée", seen.room === "design");
  check("B1 sondage restauré", seen.state === p2.data.id);
  check("B1 choix déjà voté restauré", seen.vote === "y");
  check(
    "B1 revote refusé après reconnexion",
    !(await call(e2, "poll:vote", { pollId: p2.data.id, choice: "x" })).ok,
  );
  check("B1 choix non transmis aux autres", cVote.length === 0);
  await call(anim, "poll:close", { room: "design" });
  e2.close();
}

async function main(): Promise<void> {
  check(
    "token invalide refusé",
    typeof (await connect({ role: "animateur", token: "x" })) === "string",
  );
  check(
    "rôle invalide refusé",
    typeof (await connect({ role: "x" })) === "string",
  );
  check(
    "pseudo vide refusé",
    typeof (await connect({ role: "participant", pseudo: "  " })) === "string",
  );

  const anim = sock(await connect({ role: "animateur", token: TOKEN }));
  const a = sock(await connect({ role: "participant", pseudo: "a" }));
  const b = sock(await connect({ role: "participant", pseudo: "b" }));
  const c = sock(await connect({ role: "participant", pseudo: "c" }));
  check(
    "pseudo en double refusé",
    typeof (await connect({ role: "participant", pseudo: "a" })) === "string",
  );

  const got: Record<string, string[]> = { a: [], b: [], c: [] };
  for (const [n, s] of [
    ["a", a],
    ["b", b],
    ["c", c],
  ] as const) {
    s.on("poll:state", (st: { room: string }) => got[n].push(st.room));
    s.on("poll:results", (r: { room: string }) => got[n].push("res:" + r.room));
  }

  check(
    "salle inconnue refusée",
    !(await call(a, "room:join", { room: "nope" })).ok,
  );
  check(
    "vote hors salle refusé",
    !(await call(a, "poll:vote", { pollId: 1, choice: "x" })).ok,
  );
  await call(a, "room:join", { room: "general" });
  await call(b, "room:join", { room: "dev" });
  await call(c, "room:join", { room: "design" });
  got.a.length = got.b.length = got.c.length = 0;

  check(
    "participant ne peut pas ouvrir",
    !(
      await call(a, "poll:open", {
        room: "general",
        question: "q",
        choices: ["x", "y"],
      })
    ).ok,
  );
  check(
    "question vide refusée",
    !(
      await call(anim, "poll:open", {
        room: "general",
        question: " ",
        choices: ["x", "y"],
      })
    ).ok,
  );
  check(
    "1 choix refusé",
    !(
      await call(anim, "poll:open", {
        room: "general",
        question: "q",
        choices: ["x"],
      })
    ).ok,
  );
  check(
    "5 choix refusés",
    !(
      await call(anim, "poll:open", {
        room: "general",
        question: "q",
        choices: ["1", "2", "3", "4", "5"],
      })
    ).ok,
  );
  check(
    "choix doublon refusé",
    !(
      await call(anim, "poll:open", {
        room: "general",
        question: "q",
        choices: ["x", "x"],
      })
    ).ok,
  );
  check(
    "salle inconnue (open) refusée",
    !(
      await call(anim, "poll:open", {
        room: "zz",
        question: "q",
        choices: ["x", "y"],
      })
    ).ok,
  );
  check(
    "close sans sondage refusé",
    !(await call(anim, "poll:close", { room: "general" })).ok,
  );

  const open = (await call(anim, "poll:open", {
    room: "general",
    question: "q",
    choices: ["x", "y"],
  })) as Res & { data: { id: number } };
  check("ouverture OK", open.ok);
  check(
    "2e sondage ouvert refusé",
    !(
      await call(anim, "poll:open", {
        room: "general",
        question: "q2",
        choices: ["x", "y"],
      })
    ).ok,
  );
  const id = open.data.id;
  check(
    "choix invalide refusé",
    !(await call(a, "poll:vote", { pollId: id, choice: "z" })).ok,
  );
  check(
    "vote OK",
    (await call(a, "poll:vote", { pollId: id, choice: "x" })).ok,
  );
  check(
    "double vote refusé",
    !(await call(a, "poll:vote", { pollId: id, choice: "y" })).ok,
  );
  check(
    "vote autre salle refusé",
    !(await call(b, "poll:vote", { pollId: id, choice: "x" })).ok,
  );
  await wait(300);
  check(
    "salle general reçoit",
    got.a.includes("general") && got.a.includes("res:general"),
  );
  check("isolation dev", got.b.length === 0);
  check("isolation design", got.c.length === 0);

  await call(anim, "poll:close", { room: "general" });
  check(
    "vote sondage fermé refusé",
    !(await call(a, "poll:vote", { pollId: id, choice: "x" })).ok,
  );

  await bonus(anim, a, b, c);

  for (const s of [anim, a, b, c]) s.close();
  console.log(
    failures === 0 ? "TOUS LES TESTS PASSENT" : `${failures} échec(s)`,
  );
  process.exit(failures === 0 ? 0 : 1);
}
void main();
