const CHANNEL_NAME = 'om-universe-lobby-v1';
const HEARTBEAT_MS = 1400;
const PROFILE_ID_PATTERN = /^\d{4}$/;
const CHARACTER_KEY_PATTERN = /^[a-z0-9_]{1,32}$/;

function isProfile(profile) {
  return profile
    && typeof profile.nickname === 'string'
    && profile.nickname.length > 0
    && PROFILE_ID_PATTERN.test(profile.id4);
}

function normalizeState(state) {
  if (!state || typeof state !== 'object') return { state: 'lobby' };
  const position = state.position;
  const safePosition = position
    && [position.x, position.y, position.z].every(Number.isFinite)
    ? { x: position.x, y: position.y, z: position.z }
    : null;
  return {
    state: ['lobby', 'game', 'spectating'].includes(state.state) ? state.state : 'lobby',
    mapKey: typeof state.mapKey === 'string' ? state.mapKey : null,
    position: safePosition,
    yaw: Number.isFinite(state.yaw) ? state.yaw : 0,
    teamUp: Boolean(state.teamUp),
    characterKey: typeof state.characterKey === 'string'
      && CHARACTER_KEY_PATTERN.test(state.characterKey) ? state.characterKey : null,
  };
}

export class LobbyNetworkClient {
  constructor({
    channelName = CHANNEL_NAME,
    channelFactory = (name) => new BroadcastChannel(name),
    wsUrl = '',
    WebSocketImpl = globalThis.WebSocket,
    now = () => Date.now(),
  } = {}) {
    this.channelName = channelName;
    this.channelFactory = channelFactory;
    this.wsUrl = wsUrl;
    this.WebSocketImpl = WebSocketImpl;
    this.now = now;
    this.profile = null;
    this.senderId = null;
    this.state = normalizeState({ state: 'lobby' });
    this.channel = null;
    this.socket = null;
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
    this.heartbeat = null;
    this.users = new Map();
    this.invited = new Map();
    this.invitations = new Map();
    this.pendingInvites = new Map();
    this.listeners = new Set();
    this.connected = false;
  }

  connect(profile) {
    if (!isProfile(profile)) throw new Error('A valid four-digit local profile is required for networking.');
    if (this.connected) return;
    this.profile = { nickname: profile.nickname, id4: profile.id4 };
    this.senderId = globalThis.crypto?.randomUUID?.();
    if (!this.senderId) throw new Error('Secure browser identity generation is unavailable.');
    this.connected = true;
    this.reconnectAttempt = 0;

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = this.channelFactory(this.channelName);
      this.channel.addEventListener('message', (event) => this.receive(event.data, 'local'));
    }

    if (this.wsUrl && this.WebSocketImpl) {
      this.connectWebSocket();
    }

    this.publish({ type: 'hello' });
    this.publishPresence();
    this.heartbeat = setInterval(() => {
      this.removeStaleUsers();
      this.publishPresence();
    }, HEARTBEAT_MS);
  }

  connectWebSocket() {
    if (!this.connected || !this.WebSocketImpl) return;
    const socket = new this.WebSocketImpl(this.wsUrl);
    this.socket = socket;
    socket.addEventListener('open', () => {
      if (!this.connected || this.socket !== socket) return;
      this.reconnectAttempt = 0;
      this.publishPresence();
    });
    socket.addEventListener('message', (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        console.warn('Ignoring malformed multiplayer server message.');
        return;
      }
      this.receive(message, 'server');
    });
    socket.addEventListener('error', () => {
      console.warn('Multiplayer relay connection failed; waiting to retry.');
    });
    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.scheduleWebSocketReconnect();
    });
  }

  scheduleWebSocketReconnect() {
    if (!this.connected || this.reconnectTimer !== null) return;
    const delay = Math.min(1000 * (2 ** this.reconnectAttempt), 10000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectWebSocket();
    }, delay);
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event) {
    for (const listener of this.listeners) listener(event);
  }

  publishPresence() {
    this.publish({
      type: 'presence',
      profile: this.profile,
      state: this.state,
      at: this.now(),
    });
  }

  setState(state) {
    this.state = normalizeState(state);
    if (this.connected) this.publishPresence();
  }

  invite(targetId4) {
    if (!PROFILE_ID_PATTERN.test(targetId4) || targetId4 === this.profile?.id4) return false;
    clearTimeout(this.pendingInvites.get(targetId4));
    this.pendingInvites.set(targetId4, setTimeout(() => {
      if (!this.pendingInvites.has(targetId4)) return;
      this.pendingInvites.delete(targetId4);
      this.emit({ type: 'delivery', targetId4, delivered: false });
    }, 5000));
    this.publish({ type: 'invite', targetId4, profile: this.profile, at: this.now() });
    return true;
  }

  setTeamUp(targetId4, enabled) {
    if (!PROFILE_ID_PATTERN.test(targetId4) || targetId4 === this.profile?.id4) return false;
    this.publish({
      type: 'team',
      targetId4,
      enabled: Boolean(enabled),
      profile: this.profile,
      at: this.now(),
    });
    return true;
  }

  roster() {
    this.removeStaleUsers();
    return [...this.users.values()];
  }

  receive(message, source) {
    if (!message || typeof message !== 'object' || message.senderId === this.senderId) return;
    if (message.type === 'hello') {
      this.publishPresence();
      return;
    }

    if (message.type === 'presence' && isProfile(message.profile)) {
      if (message.profile.id4 === this.profile?.id4) return;
      const user = {
        profile: { nickname: message.profile.nickname, id4: message.profile.id4 },
        state: normalizeState(message.state),
        lastSeen: this.now(),
        source,
      };
      this.users.set(user.profile.id4, user);
      this.emit({ type: 'roster', users: this.roster() });
      return;
    }

    if (message.type === 'leave' && PROFILE_ID_PATTERN.test(message.id4)) {
      this.users.delete(message.id4);
      this.emit({ type: 'roster', users: this.roster() });
      return;
    }

    if (message.type === 'delivery' && message.delivered === false
      && this.pendingInvites.has(message.targetId4)) {
      clearTimeout(this.pendingInvites.get(message.targetId4));
      this.pendingInvites.delete(message.targetId4);
      this.emit({ type: 'delivery', targetId4: message.targetId4, delivered: false });
      return;
    }

    if (message.type === 'invite' && message.targetId4 === this.profile?.id4 && isProfile(message.profile)) {
      const invitation = { profile: message.profile, receivedAt: this.now() };
      this.invitations.set(message.profile.id4, invitation);
      this.publish({
        type: 'invite_resolved',
        targetId4: message.profile.id4,
        profile: this.profile,
        at: this.now(),
      });
      this.emit({ type: 'invitation', invitation });
      return;
    }

    if (message.type === 'invite_resolved'
      && message.targetId4 === this.profile?.id4
      && isProfile(message.profile)) {
      clearTimeout(this.pendingInvites.get(message.profile.id4));
      this.pendingInvites.delete(message.profile.id4);
      this.invited.set(message.profile.id4, message.profile);
      this.emit({ type: 'invite_resolved', profile: message.profile });
      return;
    }

    if (message.type === 'team' && message.targetId4 === this.profile?.id4 && isProfile(message.profile)) {
      const team = { profile: message.profile, enabled: Boolean(message.enabled) };
      this.publish({
        type: 'team_resolved',
        targetId4: message.profile.id4,
        profile: this.profile,
        enabled: team.enabled,
        at: this.now(),
      });
      this.emit({ type: 'team', ...team });
      return;
    }

    if (message.type === 'team_resolved'
      && message.targetId4 === this.profile?.id4
      && isProfile(message.profile)) {
      this.emit({ type: 'team_resolved', profile: message.profile, enabled: Boolean(message.enabled) });
    }
  }

  publish(message) {
    if (!this.connected) return;
    const envelope = { ...message, senderId: this.senderId, sentAt: this.now() };
    this.channel?.postMessage(envelope);
    if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(envelope));
  }

  removeStaleUsers() {
    const cutoff = this.now() - HEARTBEAT_MS * 4;
    let changed = false;
    for (const [id4, user] of this.users) {
      if (user.lastSeen < cutoff) {
        this.users.delete(id4);
        changed = true;
      }
    }
    if (changed) this.emit({ type: 'roster', users: [...this.users.values()] });
  }

  close() {
    if (!this.connected) return;
    this.publish({ type: 'leave', id4: this.profile.id4 });
    this.connected = false;
    clearInterval(this.heartbeat);
    this.heartbeat = null;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.channel?.close();
    this.channel = null;
    this.socket?.close();
    this.socket = null;
    for (const timeout of this.pendingInvites.values()) clearTimeout(timeout);
    this.pendingInvites.clear();
    this.users.clear();
  }
}
