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

  for (const s of [anim, a, b, c]) s.close();
  console.log(
    failures === 0 ? "TOUS LES TESTS PASSENT" : `${failures} échec(s)`,
  );
  process.exit(failures === 0 ? 0 : 1);
}
void main();
