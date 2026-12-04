const status = document.getElementById("status");

document.getElementById("login").addEventListener("submit", (e) => {
  e.preventDefault();
  const token = document.getElementById("token").value;
  const socket = io({
    transports: ["websocket"],
    auth: { role: "animateur", token },
  });
  socket.on(
    "connect",
    () => (status.textContent = "Connecté en tant qu'animateur"),
  );
  socket.on(
    "connect_error",
    (err) => (status.textContent = `Refusé : ${err.message}`),
  );
});
