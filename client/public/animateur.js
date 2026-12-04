const status = document.getElementById("status");
const feedback = document.getElementById("feedback");
const panel = document.getElementById("panel");
const roomSelect = document.getElementById("room");
const roomsDiv = document.getElementById("rooms");

const states = {};
const presence = {};
const stats = {};
let socket = null;

function render() {
  roomsDiv.replaceChildren();
  for (const room of Object.keys(states)) {
    const { poll, results } = states[room];
    const box = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = `${room} (${(presence[room] || []).length} participant(s))`;
    box.append(title);
    const st = stats[room] ?? { present: 0, voted: 0 };
    const statsEl = document.createElement("p");
    statsEl.textContent = `Présents : ${st.present} — ont voté : ${st.voted}`;
    box.append(statsEl);
    for (const pseudo of presence[room] || []) {
      const b = document.createElement("button");
      b.textContent = `✉ ${pseudo}`;
      b.addEventListener("click", () => {
        const text = prompt(`Message privé pour ${pseudo}`);
        if (!text) return;
        socket.emit("message:private", { pseudo, text }, (res) => {
          feedback.textContent = res.ok
            ? `Message envoyé à ${pseudo}`
            : `Refusé : ${res.reason}`;
        });
      });
      box.append(b);
    }
    if (!poll) {
      box.append("Aucun sondage");
    } else {
      const p = document.createElement("p");
      p.textContent = `${poll.question} — ${poll.open ? "OUVERT" : "CLOS"}`;
      box.append(p);
      const ul = document.createElement("ul");
      for (const c of poll.choices) {
        const li = document.createElement("li");
        li.textContent = `${c} : ${results?.counts[c] ?? 0}`;
        ul.append(li);
      }
      box.append(ul, `Total : ${results?.total ?? 0}`);
      if (poll.open) {
        const btn = document.createElement("button");
        btn.textContent = "Clôturer";
        btn.addEventListener("click", () => {
          socket.emit("poll:close", { room }, (res) => {
            feedback.textContent = res.ok
              ? `Sondage clos dans ${room}`
              : `Refusé : ${res.reason}`;
          });
        });
        box.append(btn);
      }
    }
    roomsDiv.append(box);
  }
}

document.getElementById("login").addEventListener("submit", (e) => {
  e.preventDefault();
  if (socket) socket.disconnect();
  const token = document.getElementById("token").value;
  socket = io({
    transports: ["websocket"],
    auth: { role: "animateur", token },
  });
  socket.on("connect", () => {
    status.textContent = "Connecté en tant qu'animateur";
    panel.hidden = false;
  });
  socket.on("connect_error", (err) => {
    status.textContent = `Refusé : ${err.message}`;
    panel.hidden = true;
  });
  socket.on("disconnect", () => {
    status.textContent = "Déconnecté";
    panel.hidden = true;
  });
  socket.on("room:list", (rooms) => {
    roomSelect.replaceChildren(...rooms.map((r) => new Option(r, r)));
    for (const r of rooms) states[r] ??= { poll: null, results: null };
    render();
  });
  socket.on("room:presence", ({ room, pseudos }) => {
    presence[room] = pseudos;
    render();
  });
  socket.on("room:stats", (s) => {
    stats[s.room] = s;
    render();
  });
  socket.on("poll:state", (s) => {
    states[s.room] = s;
    render();
  });
  socket.on("poll:results", (r) => {
    if (states[r.room]) states[r.room].results = r;
    render();
  });
});

document.getElementById("open-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const choices = [...document.querySelectorAll(".choice")]
    .map((i) => i.value.trim())
    .filter((v) => v !== "");
  const durationRaw = document.getElementById("duration").value.trim();
  const payload = {
    room: roomSelect.value,
    question: document.getElementById("question").value,
    choices,
  };
  if (durationRaw !== "") payload.durationSec = Number(durationRaw);
  socket.emit("poll:open", payload, (res) => {
    feedback.textContent = res.ok ? "Sondage ouvert" : `Refusé : ${res.reason}`;
  });
});
