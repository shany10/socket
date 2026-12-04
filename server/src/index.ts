import express from "express";
import http from "http";
import { Server } from "socket.io";

const PORT = Number(process.env.PORT) || 3001;
const ANIMATOR_TOKEN = process.env.ANIMATOR_TOKEN ?? "";

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  transports: ["websocket"],
});

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

io.use((socket, next) => {
  const auth = socket.handshake.auth as Record<string, unknown>;
  if (auth.role === "animateur") {
    if (ANIMATOR_TOKEN && auth.token === ANIMATOR_TOKEN) return next();
    return next(new Error("Token animateur invalide"));
  }
  if (auth.role === "participant") {
    if (typeof auth.pseudo === "string" && auth.pseudo.trim() !== "")
      return next();
    return next(new Error("Pseudo requis"));
  }
  next(new Error("Rôle invalide"));
});

io.on("connection", (socket) => {
  console.log(`Client connecté: ${socket.id}`);
  socket.on("disconnect", () => console.log(`Client déconnecté: ${socket.id}`));
});

server.listen(PORT, () => console.log(`Serveur Socket.IO sur le port ${PORT}`));
