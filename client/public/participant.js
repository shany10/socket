const status = document.getElementById("status");

document.getElementById("login").addEventListener("submit", (e) => {
  e.preventDefault();
  const pseudo = document.getElementById("pseudo").value;
  const socket = io({
    transports: ["websocket"],
    auth: { role: "participant", pseudo },
  });
  socket.on(
    "connect",
    () => (status.textContent = `Connecté en tant que ${pseudo}`),
  );
  socket.on(
    "connect_error",
    (err) => (status.textContent = `Refusé : ${err.message}`),
  );
});
