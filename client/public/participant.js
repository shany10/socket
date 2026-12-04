const status = document.getElementById("status");
const roomsEl = document.getElementById("rooms");
const loginForm = document.getElementById("login");

let socket = null;
let currentRoom = null;
let rooms = [];
const presence = {};
const pollEl = document.getElementById("poll");
const feedback = document.getElementById("feedback");
let pollState = null;
const voted = new Set();
let countdownTimer = null;
let everConnected = false;
const myVotes = {};

function renderPoll() {
  clearInterval(countdownTimer);
  pollEl.replaceChildren();
  if (!currentRoom || !pollState || pollState.room !== currentRoom) return;
  const { poll, results } = pollState;
  if (!poll) {
    pollEl.textContent = "Aucun sondage dans cette salle";
    return;
  }
  const h = document.createElement("h3");
  h.textContent = `${poll.question} — ${poll.open ? "OUVERT" : "CLOS (résultats finaux)"}`;
  const ul = document.createElement("ul");
  for (const c of poll.choices) {
    const li = document.createElement("li");
    li.textContent = `${c} : ${results?.counts[c] ?? 0} ${myVotes[poll.id] === c ? "✔ (votre choix)" : ""} `;
    if (poll.open && myVotes[poll.id] === undefined) {
      const b = document.createElement("button");
      b.textContent = "Voter";
      b.addEventListener("click", () => {
        socket.emit("poll:vote", { pollId: poll.id, choice: c }, (res) => {
          feedback.textContent = res.ok
            ? `Vote accepté : ${c}`
            : `Vote refusé : ${res.reason}`;
        });
      });
      li.append(b);
    }
    ul.append(li);
  }
  const countdown = document.createElement("p");
  if (poll.open && poll.endsAt) {
    const tick = () => {
      const left = Math.max(0, Math.ceil((poll.endsAt - Date.now()) / 1000));
      countdown.textContent = `Temps restant : ${left} s`;
    };
    tick();
    countdownTimer = setInterval(tick, 500);
  }
  pollEl.append(h, countdown, ul, `Total : ${results?.total ?? 0}`);
}

function render() {
  renderPoll();
  roomsEl.innerHTML = "";
  for (const room of rooms) {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.textContent = room === currentRoom ? `${room} (actuelle)` : room;
    btn.disabled = room === currentRoom;
    btn.addEventListener("click", () => {
      socket.emit("room:join", { room }, (res) => {
        if (res.ok) {
          currentRoom = res.data.room;
          render();
        } else {
          status.textContent = `Erreur : ${res.reason}`;
        }
      });
    });
    li.appendChild(btn);
    const p = presence[room] ?? [];
    const span = document.createElement("span");
    span.textContent = ` ${p.length} présent(s) : ${p.join(", ")}`;
    li.appendChild(span);
    roomsEl.appendChild(li);
  }
}

loginForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (socket) socket.disconnect();
  everConnected = false;
  for (const k of Object.keys(myVotes)) delete myVotes[k];
  const pseudo = document.getElementById("pseudo").value;
  const s = io({
    transports: ["websocket"],
    auth: { role: "participant", pseudo },
  });
  socket = s;
  s.on("connect", () => {
    everConnected = true;
    status.textContent = `Connecté en tant que ${pseudo.trim()}`;
  });
  s.on("connect_error", (err) => {
    if (everConnected && err.message === "Pseudo déjà utilisé") {
      // ancienne session pas encore nettoyée côté serveur : on réessaie
      status.textContent = "Reconnexion…";
      setTimeout(() => {
        if (socket === s) s.connect();
      }, 1000);
      return;
    }
    status.textContent = `Refusé : ${err.message}`;
    s.disconnect();
    if (socket === s) socket = null;
  });
  s.on("disconnect", () => {
    currentRoom = null;
    pollState = null;
    status.textContent = "Déconnecté — reconnexion…";
    render();
  });
  s.on("room:current", ({ room }) => {
    currentRoom = room;
    render();
  });
  s.on("poll:myvote", ({ pollId, choice }) => {
    myVotes[pollId] = choice;
    render();
  });
  s.on("message:private", ({ text }) => {
    feedback.textContent = `Message privé : ${text}`;
  });
  s.on("room:list", (list) => {
    rooms = list;
    render();
  });
  s.on("poll:state", (st) => {
    pollState = st;
    render();
  });
  s.on("poll:results", (r) => {
    if (
      pollState &&
      pollState.room === r.room &&
      pollState.poll?.id === r.pollId
    )
      pollState.results = r;
    render();
  });
  s.on("room:presence", ({ room, pseudos }) => {
    presence[room] = pseudos;
    render();
  });
});
