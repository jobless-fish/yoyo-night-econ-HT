import { createServer } from "node:http";
import { WebSocketServer } from "ws";

const port = Number(process.env.PORT ?? "3001");
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const server = createServer((request, response) => {
  if (request.method === "GET" && request.url === "/health") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ status: "ok" }));
    return;
  }

  response.writeHead(404);
  response.end();
});

const sockets = new WebSocketServer({
  server,
  path: "/ws",
  maxPayload: 16 * 1024,
});

sockets.on("connection", (socket) => {
  socket.on("error", () => socket.terminate());
  socket.on("message", (message, isBinary) => {
    socket.send(message, { binary: isBinary });
  });
});

server.listen(port, "0.0.0.0", () => {
  console.info(`요요 transport listening on port ${port}`);
});
