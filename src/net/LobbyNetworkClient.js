const CHANNEL_NAME = 'om-universe-lobby-v1';
const HEARTBEAT_MS = 1400;
const PROFILE_ID_PATTERN = /^\d{4}$/;
const CHARACTER_KEY_PATTERN = /^[a-z0-9_]{1,32}$/;
const MATCH_ID_PATTERN = /^[a-z0-9_-]{1,64}$/i;
const PICKUP_ID_PATTERN = /^[a-z0-9_-]{1,128}$/i;
const ANIMATION_STATES = new Set([
  'idle', 'walk', 'run', 'jump', 'fall', 'land', 'crouch', 'shoot', 'reload', 'aim',
]);

function isProfile(profile) {
  return profile
    && typeof profile.nickname === 'string'
    && profile.nickname.length > 0
    && PROFILE_ID_PATTERN.test(profile.id4);
}

function normalizeState(state) {
  if (!state || typeof state !== 'object') state = {};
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
    matchId: typeof state.matchId === 'string' && MATCH_ID_PATTERN.test(state.matchId)
      ? state.matchId : null,
    team: Number.isInteger(state.team) ? Math.max(0, Math.min(11, state.team)) : 0,
    health: Number.isFinite(state.health) ? Math.max(0, Math.min(100, state.health)) : 100,
    dead: Boolean(state.dead),
    moving: Boolean(state.moving),
    pitch: Number.isFinite(state.pitch) ? Math.max(-1.6, Math.min(1.6, state.pitch)) : 0,
    crouching: Boolean(state.crouching),
    sprinting: Boolean(state.sprinting),
    aiming: Boolean(state.aiming),
    covered: Boolean(state.covered),
    onGround: state.onGround !== false,
    weaponKey: typeof state.weaponKey === 'string'
      && CHARACTER_KEY_PATTERN.test(state.weaponKey) ? state.weaponKey : 'pistol',
    animation: ANIMATION_STATES.has(state.animation) ? state.animation : 'idle',
  };
}

function normalizePickup(pickup) {
  if (!pickup || typeof pickup !== 'object'
    || typeof pickup.id !== 'string' || !PICKUP_ID_PATTERN.test(pickup.id)
    || !['medkit', 'ammo', 'player_loot'].includes(pickup.kind)
    || !pickup.position
    || ![pickup.position.x, pickup.position.y, pickup.position.z].every(
      (value) => Number.isFinite(value) && Math.abs(value) <= 5000,
    )) return null;

  const normalized = {
    id: pickup.id,
    kind: pickup.kind,
    position: {
      x: pickup.position.x,
      y: pickup.position.y,
      z: pickup.position.z,
    },
  };
  if (pickup.kind !== 'player_loot') return normalized;
  if (!Number.isInteger(pickup.medkits) || pickup.medkits < 0 || pickup.medkits > 10
    || !Array.isArray(pickup.weapons) || pickup.weapons.length > 2) return null;
  const weapons = pickup.weapons.map((weapon) => {
    if (!weapon || typeof weapon !== 'object'
      || typeof weapon.key !== 'string' || !CHARACTER_KEY_PATTERN.test(weapon.key)
      || !Number.isInteger(weapon.ammo) || weapon.ammo < 0 || weapon.ammo > 500
      || !Number.isInteger(weapon.reserve) || weapon.reserve < 0 || weapon.reserve > 2000) {
      return null;
    }
    return { key: weapon.key, ammo: weapon.ammo, reserve: weapon.reserve };
  });
  if (weapons.includes(null)) return null;
  return { ...normalized, medkits: pickup.medkits, weapons };
}

function isValidMatch(match) {
  if (!match || typeof match !== 'object'
    || typeof match.id !== 'string' || !MATCH_ID_PATTERN.test(match.id)
    || typeof match.mapKey !== 'string'
    || typeof match.modeKey !== 'string'
    || !Number.isFinite(match.startAt)
    || !Array.isArray(match.members)
    || match.members.length < 2 || match.members.length > 12) return false;

  const memberIds = new Set();
  const spawnIndices = new Set();
  for (const member of match.members) {
    if (!member || !PROFILE_ID_PATTERN.test(member.id4)
      || !Number.isInteger(member.team) || member.team < 0 || member.team > 11
      || !Number.isInteger(member.spawnIndex)
      || member.spawnIndex < 0 || member.spawnIndex >= match.members.length
      || memberIds.has(member.id4) || spawnIndices.has(member.spawnIndex)) return false;
    memberIds.add(member.id4);
    spawnIndices.add(member.spawnIndex);
  }
  return true;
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

  get relayReady() {
    return this.socket?.readyState === 1;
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

  startMatch(match) {
    if (!this.connected || !isValidMatch(match)
      || !match.members.some((member) => member.id4 === this.profile?.id4)) return false;
    this.publish({ type: 'match_start', match });
    if (!this.wsUrl || this.socket?.readyState !== 1) {
      this.emit({ type: 'match_start', match });
    }
    return true;
  }

  sendDamage(targetId4, matchId, amount) {
    if (!this.connected || !PROFILE_ID_PATTERN.test(targetId4)
      || targetId4 === this.profile?.id4 || !MATCH_ID_PATTERN.test(matchId)
      || !Number.isFinite(amount) || amount <= 0 || amount > 100) return false;
    this.publish({ type: 'damage', targetId4, matchId, amount, attacker: this.profile });
    return true;
  }

  dropLoot(matchId, pickup) {
    const normalized = normalizePickup(pickup);
    if (!this.connected || !MATCH_ID_PATTERN.test(matchId)
      || !normalized || normalized.kind !== 'player_loot'
      || normalized.id !== `${matchId}_drop_${this.profile?.id4}`) return false;
    this.publish({ type: 'loot_drop', matchId, pickup: normalized });
    if (!this.wsUrl || this.socket?.readyState !== 1) {
      this.emit({ type: 'loot_drop', matchId, pickup: normalized });
    }
    return true;
  }

  collectPickup(matchId, pickupId) {
    if (!this.connected || !MATCH_ID_PATTERN.test(matchId)
      || typeof pickupId !== 'string' || !PICKUP_ID_PATTERN.test(pickupId)) return false;
    if (this.wsUrl && this.socket?.readyState === 1) {
      this.publish({ type: 'pickup_collect', matchId, pickupId });
    } else {
      const event = {
        type: 'pickup_collected',
        matchId,
        pickupId,
        collectorId4: this.profile.id4,
      };
      this.publish(event);
      this.emit(event);
    }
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

    if (message.type === 'match_start' && isValidMatch(message.match)
      && message.match.members.some((member) => member.id4 === this.profile?.id4)) {
      this.emit({ type: 'match_start', match: message.match });
      return;
    }

    if (message.type === 'match_start_result') {
      this.emit({
        type: 'match_start_result',
        accepted: Boolean(message.accepted),
        reason: typeof message.reason === 'string' ? message.reason : '',
      });
      return;
    }

    if (message.type === 'loot_drop' && MATCH_ID_PATTERN.test(message.matchId)) {
      const pickup = normalizePickup(message.pickup);
      if (pickup?.kind === 'player_loot'
        && pickup.id.startsWith(`${message.matchId}_drop_`)) {
        this.emit({ type: 'loot_drop', matchId: message.matchId, pickup });
      }
      return;
    }

    if (message.type === 'pickup_collected'
      && MATCH_ID_PATTERN.test(message.matchId)
      && typeof message.pickupId === 'string' && PICKUP_ID_PATTERN.test(message.pickupId)
      && PROFILE_ID_PATTERN.test(message.collectorId4)) {
      this.emit({
        type: 'pickup_collected',
        matchId: message.matchId,
        pickupId: message.pickupId,
        collectorId4: message.collectorId4,
      });
      return;
    }

    if (message.type === 'damage'
      && message.targetId4 === this.profile?.id4
      && MATCH_ID_PATTERN.test(message.matchId)
      && Number.isFinite(message.amount)
      && message.amount > 0 && message.amount <= 100
      && isProfile(message.attacker)) {
      this.emit({
        type: 'damage',
        matchId: message.matchId,
        amount: message.amount,
        attacker: { nickname: message.attacker.nickname, id4: message.attacker.id4 },
      });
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
