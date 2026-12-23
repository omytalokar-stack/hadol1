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
const teamLinks = new Set();
const ID4 = /^\d{4}$/;

function getTeamLinkKey(firstId4, secondId4) {
  return [firstId4, secondId4].sort().join(':');
}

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
    for (const key of teamLinks) {
      if (key.split(':').includes(id4)) teamLinks.delete(key);
    }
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

function getPlayerForSocket(socket) {
  return [...players.values()].find((player) => player.socket === socket);
}

function isValidMatch(match) {
  if (!match || typeof match !== 'object'
    || typeof match.id !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(match.id)
    || typeof match.mapKey !== 'string' || !/^[a-z0-9_]{1,32}$/.test(match.mapKey)
    || typeof match.modeKey !== 'string' || !/^[a-z0-9_]{1,32}$/.test(match.modeKey)
    || !Number.isFinite(match.startAt)
    || !Array.isArray(match.members)
    || match.members.length < 2 || match.members.length > 12) return false;

  const memberIds = new Set();
  const spawnIndices = new Set();
  for (const member of match.members) {
    if (!member || !ID4.test(member.id4)
      || !Number.isInteger(member.team) || member.team < 0 || member.team > 11
      || !Number.isInteger(member.spawnIndex)
      || member.spawnIndex < 0 || member.spawnIndex >= match.members.length
      || memberIds.has(member.id4) || spawnIndices.has(member.spawnIndex)) return false;
    memberIds.add(member.id4);
    spawnIndices.add(member.spawnIndex);
  }
  return true;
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
      const peer = {
        socket,
        profile: { nickname: message.profile.nickname, id4: message.profile.id4 },
        presence: {
          ...message,
          state: message.state && typeof message.state === 'object'
            ? message.state : { state: 'lobby' },
        },
      };
      players.set(message.profile.id4, peer);
      for (const player of players.values()) {
        if (player.socket !== socket) send(socket, player.presence);
      }
      broadcast(message, socket);
      return;
    }

    if (message.type === 'match_start') {
      const sender = getPlayerForSocket(socket);
      if (!sender || sender.presence.state.state !== 'lobby' || !isValidMatch(message.match)
        || !message.match.members.some((member) => member.id4 === sender.profile.id4)) {
        send(socket, {
          type: 'match_start_result',
          accepted: false,
          reason: 'invalid-match-or-party',
          senderId: 'server',
          sentAt: Date.now(),
        });
        return;
      }

      const lobbyPlayers = [...players.values()]
        .filter((player) => player.socket.readyState === WebSocket.OPEN
          && player.presence.state.state === 'lobby')
        .sort((left, right) => left.profile.id4.localeCompare(right.profile.id4));
      if (lobbyPlayers.length < 2 || lobbyPlayers.length > 12
        || !lobbyPlayers.some((player) => player.profile.id4 === sender.profile.id4)) {
        send(socket, {
          type: 'match_start_result',
          accepted: false,
          reason: 'party-member-unavailable',
          senderId: 'server',
          sentAt: Date.now(),
        });
        return;
      }

      const match = {
        ...message.match,
        startAt: Math.max(message.match.startAt, Date.now() + 5000),
        members: lobbyPlayers.map((player, spawnIndex) => ({
          id4: player.profile.id4,
          team: spawnIndex,
          spawnIndex,
        })),
      };
      for (const player of lobbyPlayers) {
        send(player.socket, {
          type: 'match_start',
          match,
          senderId: 'server',
          sentAt: Date.now(),
        });
      }
      return;
    }

    if (message.type === 'damage') {
      const attacker = getPlayerForSocket(socket);
      const target = ID4.test(message.targetId4) ? players.get(message.targetId4) : null;
      const attackerState = attacker?.presence.state;
      const targetState = target?.presence.state;
      if (!attacker || !target || !Number.isFinite(message.amount)
        || message.amount <= 0 || message.amount > 100
        || typeof message.matchId !== 'string'
        || attackerState.state !== 'game' || targetState.state !== 'game'
        || !attackerState.matchId || attackerState.matchId !== message.matchId
        || targetState.matchId !== message.matchId
        || attackerState.team === targetState.team) return;

      send(target.socket, {
        type: 'damage',
        targetId4: target.profile.id4,
        matchId: message.matchId,
        amount: message.amount,
        attacker: attacker.profile,
        senderId: 'server',
        sentAt: Date.now(),
      });
      return;
    }

    if (message.type === 'leave' && ID4.test(message.id4)) {
      const player = players.get(message.id4);
      if (player?.socket === socket) players.delete(message.id4);
      broadcast({ type: 'leave', id4: message.id4, senderId: 'server', sentAt: Date.now() }, socket);
      return;
    }

    if (['invite', 'invite_resolved', 'team', 'team_resolved'].includes(message.type)) {
      if (message.type === 'team') {
        const sender = getPlayerForSocket(socket);
        const targetId4 = ID4.test(message.targetId4) ? message.targetId4 : null;
        const target = targetId4 ? players.get(targetId4) : null;
        if (!sender || !target || sender.profile.id4 === targetId4
          || typeof message.enabled !== 'boolean') return;
        const key = getTeamLinkKey(sender.profile.id4, targetId4);
        if (message.enabled) teamLinks.add(key);
        else teamLinks.delete(key);
        send(target.socket, {
          ...message,
          profile: sender.profile,
        });
        return;
      }
      if (message.type === 'team_resolved') {
        const sender = getPlayerForSocket(socket);
        const targetId4 = ID4.test(message.targetId4) ? message.targetId4 : null;
        const target = targetId4 ? players.get(targetId4) : null;
        if (!sender || !target || sender.profile.id4 === targetId4
          || typeof message.enabled !== 'boolean') return;
        sender.presence.state.teamUp = message.enabled;
        target.presence.state.teamUp = message.enabled;
        send(target.socket, {
          ...message,
          profile: sender.profile,
        });
        return;
      }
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
