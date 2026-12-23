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
