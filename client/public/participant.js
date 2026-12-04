const status = document.getElementById("status");
const roomsEl = document.getElementById("rooms");
const loginForm = document.getElementById("login");

let socket = null;
let currentRoom = null;
let rooms = [];
const presence = {};

function render() {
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
  const pseudo = document.getElementById("pseudo").value;
  const s = io({
    transports: ["websocket"],
    auth: { role: "participant", pseudo },
  });
  socket = s;
  s.on("connect", () => {
    status.textContent = `Connecté en tant que ${pseudo.trim()}`;
  });
  s.on("connect_error", (err) => {
    status.textContent = `Refusé : ${err.message}`;
    s.disconnect();
    if (socket === s) socket = null;
  });
  s.on("disconnect", () => {
    currentRoom = null;
  });
  s.on("room:list", (list) => {
    rooms = list;
    render();
  });
  s.on("room:presence", ({ room, pseudos }) => {
    presence[room] = pseudos;
    render();
  });
});
