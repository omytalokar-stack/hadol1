import { afterEach, describe, expect, it, vi } from 'vitest';
import { LobbyNetworkClient } from './LobbyNetworkClient.js';

const clients = [];

class FakeWebSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.listeners = new Map();
    this.sent = [];
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) listener(event);
  }

  open() {
    this.readyState = 1;
    this.dispatch('open');
  }

  send(message) {
    this.sent.push(JSON.parse(message));
  }

  close() {
    this.readyState = 3;
    this.dispatch('close');
  }
}

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
  vi.useRealTimers();
});

describe('local multiplayer transport', () => {
  it('discovers profiles, relays invites, and synchronizes team-up over BroadcastChannel', async () => {
    const first = new LobbyNetworkClient();
    const second = new LobbyNetworkClient();
    const received = [];
    const resolved = [];
    const teams = [];
    first.subscribe((event) => {
      if (event.type === 'invite_resolved') resolved.push(event.profile);
      if (event.type === 'team_resolved') teams.push(event.enabled);
    });
    second.subscribe((event) => {
      if (event.type === 'invitation') received.push(event.invitation.profile);
    });
    clients.push(first, second);

    first.connect({ nickname: 'One', id4: '1234' });
    second.connect({ nickname: 'Two', id4: '5678' });
    first.setState({ state: 'lobby', characterKey: 'swat' });
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(first.roster().map((user) => user.profile.id4)).toContain('5678');
    expect(second.roster().map((user) => user.profile.id4)).toContain('1234');
    expect(second.roster().find((user) => user.profile.id4 === '1234').state.characterKey).toBe('swat');
    expect(first.invite('5678')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(received).toEqual([{ nickname: 'One', id4: '1234' }]);
    expect(resolved).toEqual([{ nickname: 'Two', id4: '5678' }]);

    first.setTeamUp('5678', true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(teams).toEqual([true]);
  });

  it('starts a shared party match and relays enemy damage over local tabs', async () => {
    const first = new LobbyNetworkClient();
    const second = new LobbyNetworkClient();
    const firstMatches = [];
    const secondMatches = [];
    const damageReceived = [];
    first.subscribe((event) => {
      if (event.type === 'match_start') firstMatches.push(event.match);
    });
    second.subscribe((event) => {
      if (event.type === 'match_start') secondMatches.push(event.match);
      if (event.type === 'damage') damageReceived.push(event);
    });
    clients.push(first, second);

    first.connect({ nickname: 'One', id4: '1234' });
    second.connect({ nickname: 'Two', id4: '5678' });
    const match = {
      id: 'match-1',
      mapKey: 'city',
      modeKey: 'all_guns',
      startAt: Date.now() + 1000,
      members: [
        { id4: '1234', team: 0, spawnIndex: 0 },
        { id4: '5678', team: 1, spawnIndex: 1 },
      ],
    };

    expect(first.startMatch(match)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(firstMatches).toEqual([match]);
    expect(secondMatches).toEqual([match]);
    expect(first.sendDamage('5678', match.id, 24)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(damageReceived).toEqual([{
      type: 'damage',
      matchId: match.id,
      amount: 24,
      attacker: { nickname: 'One', id4: '1234' },
    }]);
  });

  it('validates and relays player loot and pickup collection events locally', () => {
    const client = new LobbyNetworkClient();
    const events = [];
    clients.push(client);
    client.connect({ nickname: 'One', id4: '1234' });
    client.subscribe((event) => events.push(event));

    expect(client.dropLoot('match-1', {
      id: 'match-1_drop_1234',
      kind: 'player_loot',
      position: { x: 1, y: 2, z: 3 },
      medkits: 2,
      weapons: [{ key: 'pistol', ammo: 8, reserve: 24 }],
    })).toBe(true);
    expect(client.collectPickup('match-1', 'match-1_medkit_0')).toBe(true);
    expect(client.dropLoot('match-1', {
      id: 'match-1_drop_5678',
      kind: 'player_loot',
      position: { x: 1, y: 2, z: 3 },
      medkits: 0,
      weapons: [],
    })).toBe(false);

    expect(events).toEqual([
      {
        type: 'loot_drop',
        matchId: 'match-1',
        pickup: {
          id: 'match-1_drop_1234',
          kind: 'player_loot',
          position: { x: 1, y: 2, z: 3 },
          medkits: 2,
          weapons: [{ key: 'pistol', ammo: 8, reserve: 24 }],
        },
      },
      {
        type: 'pickup_collected',
        matchId: 'match-1',
        pickupId: 'match-1_medkit_0',
        collectorId4: '1234',
      },
    ]);
  });

  it('rejects malformed match and damage messages', () => {
    const client = new LobbyNetworkClient();
    clients.push(client);
    client.connect({ nickname: 'One', id4: '1234' });

    expect(client.startMatch({ id: 'bad', members: [] })).toBe(false);
    expect(client.sendDamage('1234', 'match-1', 24)).toBe(false);
    expect(client.sendDamage('5678', 'match-1', 101)).toBe(false);
  });

  it('accepts a free-for-all match with distinct player teams', () => {
    const client = new LobbyNetworkClient();
    clients.push(client);
    client.connect({ nickname: 'One', id4: '1234' });

    expect(client.startMatch({
      id: 'free-for-all',
      mapKey: 'city',
      modeKey: 'all_guns',
      startAt: Date.now() + 1000,
      members: [
        { id4: '1234', team: 0, spawnIndex: 0 },
        { id4: '5678', team: 2, spawnIndex: 1 },
      ],
    })).toBe(true);
  });
});

describe('WebSocket multiplayer transport', () => {
  it('reconnects after the relay drops and republishes presence', async () => {
    vi.useFakeTimers();
    FakeWebSocket.instances = [];
    const client = new LobbyNetworkClient({
      wsUrl: 'wss://relay.example',
      WebSocketImpl: FakeWebSocket,
    });
    clients.push(client);

    client.connect({ nickname: 'One', id4: '1234' });
    FakeWebSocket.instances[0].close();

    await vi.advanceTimersByTimeAsync(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakeWebSocket.instances).toHaveLength(2);

    const reconnectedSocket = FakeWebSocket.instances[1];
    reconnectedSocket.open();
    expect(reconnectedSocket.sent.map((message) => message.type)).toContain('presence');

    client.close();
    await vi.advanceTimersByTimeAsync(10000);
    expect(FakeWebSocket.instances).toHaveLength(2);
  });
});
