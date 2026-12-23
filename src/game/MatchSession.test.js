import { describe, expect, it } from 'vitest';
import { MATCH_SESSION_STORAGE_KEY, readMatchSession, writeMatchSession } from './MatchSession.js';

function createSession() {
  return {
    version: 1,
    mapKey: 'city',
    modeKey: 'all_guns',
    characterKey: 'animated_base',
    slotKeys: ['pistol', 'assault_rifle'],
    selectedSlot: 0,
    weapons: {
      pistol: { ammo: 8, reserve: 40 },
      assault_rifle: { ammo: 30, reserve: 120 },
    },
    matchRemaining: 271,
    player: {
      position: [1, 2, 3],
      health: 87,
      yaw: 0.4,
      pitch: -0.1,
    },
    bots: [{
      position: [4, 2, 5],
      health: 64,
      dead: false,
      yaw: 1,
    }],
    zone: {
      radius: 110,
      phase: 1,
      phaseElapsed: 11,
      damageElapsed: 0.4,
      center: [0, 0],
    },
  };
}

function createStorage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) || null,
    setItem: (key, value) => data.set(key, value),
    removeItem: (key) => data.delete(key),
  };
}

describe('active match persistence', () => {
  it('round-trips an active match so a page reload can restore gameplay', () => {
    const storage = createStorage();
    const session = createSession();

    writeMatchSession(session, storage);

    expect(storage.getItem(MATCH_SESSION_STORAGE_KEY)).toBeTruthy();
    expect(readMatchSession(storage)).toEqual(session);
  });

  it('clears malformed snapshots instead of restoring corrupted game state', () => {
    const storage = createStorage();
    storage.setItem(MATCH_SESSION_STORAGE_KEY, JSON.stringify({
      ...createSession(),
      player: { position: [NaN, 0, 0] },
    }));

    expect(readMatchSession(storage)).toBeNull();
    expect(storage.getItem(MATCH_SESSION_STORAGE_KEY)).toBeNull();
  });
});
