import { afterEach, describe, expect, it } from 'vitest';
import { LobbyNetworkClient } from './LobbyNetworkClient.js';

const clients = [];

afterEach(() => {
  for (const client of clients.splice(0)) client.close();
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
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(first.roster().map((user) => user.profile.id4)).toContain('5678');
    expect(second.roster().map((user) => user.profile.id4)).toContain('1234');
    expect(first.invite('5678')).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(received).toEqual([{ nickname: 'One', id4: '1234' }]);
    expect(resolved).toEqual([{ nickname: 'Two', id4: '5678' }]);

    first.setTeamUp('5678', true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(teams).toEqual([true]);
  });
});
