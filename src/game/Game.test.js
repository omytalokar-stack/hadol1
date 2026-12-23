import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { Game } from './Game.js';

describe('cover positioning', () => {
  it('keeps the player on the current map floor when entering cover', () => {
    const root = new THREE.Group();
    root.position.set(1, 2.42, 3);
    const game = {
      coverMode: false,
      coverOverlapTime: 0,
      coverCollider: null,
      detectCover: () => ({
        point: new THREE.Vector3(1, 3.14, 3),
        normal: new THREE.Vector3(0, 0, 1),
        object: new THREE.Mesh(),
      }),
      player: { root, model: { visible: false } },
      controls: { crouch: false, ads: false, yaw: 0, pitch: 0 },
      camera: { position: new THREE.Vector3(1, 4, 6) },
      resolveCoverOverlap: vi.fn(),
      selectCoverCameraShoulder: vi.fn(),
      weaponSystem: { setCoverMode: vi.fn() },
      ui: { updateCoverStatus: vi.fn() },
    };

    Game.prototype.toggleCover.call(game);

    expect(game.coverMode).toBe(true);
    expect(root.position.y).toBeCloseTo(2.42);
    expect(game.ui.updateCoverStatus).toHaveBeenCalledWith('IN COVER');
  });
});
