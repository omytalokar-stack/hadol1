import { createServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

const port = Number(process.env.PORT || 3001);
const server = createServer((request, response) => {
  if (request.url === '/health') {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ status: 'ok', connectedPlayers: players.size }));
    return;
  }
  response.writeHead(404);
  response.end('Not found');
});
const sockets = new WebSocketServer({ server });
const players = new Map();
const ID4 = /^\d{4}$/;

function send(socket, message) {
  if (socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify(message), (error) => {
    if (error) console.warn('WebSocket send failed:', error.message);
  });
}

function broadcast(message, except = null) {
  for (const socket of sockets.clients) {
    if (socket !== except) send(socket, message);
  }
}

function removePlayer(socket) {
  for (const [id4, player] of players) {
    if (player.socket !== socket) continue;
    players.delete(id4);
    broadcast({ type: 'leave', id4, senderId: 'server', sentAt: Date.now() }, socket);
    break;
  }
}

function isProfile(profile) {
  return profile
    && typeof profile.nickname === 'string'
    && profile.nickname.length >= 2
    && profile.nickname.length <= 18
    && ID4.test(profile.id4);
}

sockets.on('connection', (socket) => {
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });
  socket.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      socket.close(1007, 'Invalid JSON');
      return;
    }
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') return;

    if (message.type === 'hello') {
      for (const player of players.values()) send(socket, player.presence);
      return;
    }

    if (message.type === 'presence') {
      if (!isProfile(message.profile)) return;
      const peer = { socket, profile: message.profile, presence: message };
      players.set(message.profile.id4, peer);
      for (const player of players.values()) {
        if (player.socket !== socket) send(socket, player.presence);
      }
      broadcast(message, socket);
      return;
    }

    if (message.type === 'leave' && ID4.test(message.id4)) {
      const player = players.get(message.id4);
      if (player?.socket === socket) players.delete(message.id4);
      broadcast({ type: 'leave', id4: message.id4, senderId: 'server', sentAt: Date.now() }, socket);
      return;
    }

    if (['invite', 'invite_resolved', 'team', 'team_resolved'].includes(message.type)) {
      const target = ID4.test(message.targetId4) ? players.get(message.targetId4) : null;
      if (target?.socket.readyState === WebSocket.OPEN) {
        send(target.socket, message);
      } else {
        send(socket, {
          type: 'delivery',
          targetId4: message.targetId4,
          delivered: false,
          senderId: 'server',
          sentAt: Date.now(),
        });
      }
      return;
    }

    broadcast(message, socket);
  });
  socket.on('close', () => removePlayer(socket));
  socket.on('error', (error) => console.warn('WebSocket connection error:', error.message));
});

const heartbeat = setInterval(() => {
  for (const socket of sockets.clients) {
    if (!socket.isAlive) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    socket.ping();
  }
}, 30000);

server.on('close', () => clearInterval(heartbeat));
server.listen(port, '0.0.0.0', () => {
  console.log(`OM Universe lobby server listening on ${port}`);
});
