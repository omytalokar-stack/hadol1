import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AudioManager } from './AudioManager.js';
import { Game } from './Game.js';

describe('cover detection', () => {
  const detectCoverWithUpperProbe = (upperHit) => {
    const lowHit = {
      distance: 1,
      point: new THREE.Vector3(0, 0.72, 19),
      face: { normal: new THREE.Vector3(0, 0, 1) },
      object: { matrixWorld: new THREE.Matrix4() },
    };
    const raycaster = {
      set(origin) {
        this.origin = origin.clone();
      },
      intersectObjects() {
        return Math.abs(this.origin.y - 1.55) < 0.001 ? (upperHit ? [upperHit] : []) : [lowHit];
      },
    };
    return Game.prototype.detectCover.call({
      player: { root: { position: new THREE.Vector3(0, 0, 20) } },
      controls: { yaw: 0 },
      mapCollisionMeshes: [],
      coverRaycaster: raycaster,
    });
  };

  it('accepts a waist-height obstruction even when its mesh bounds may be larger', () => {
    expect(detectCoverWithUpperProbe(null)).toMatchObject({
      distance: 1,
      normal: new THREE.Vector3(0, 0, 1),
    });
  });

  it('rejects a full-height obstruction', () => {
    const upperHit = { distance: 1.1 };
    expect(detectCoverWithUpperProbe(upperHit)).toBeNull();
  });
});

describe('bot footstep audio range', () => {
  it('keeps distant footsteps silent and attenuates nearby footsteps without updating gunfire HUD', () => {
    const playPositionalSample = vi.fn();
    const audio = {
      enabled: true,
      game: {
        camera: {
          getWorldPosition: (target) => target.set(0, 0, 0),
        },
        tempVector: new THREE.Vector3(),
      },
      playPositionalSample,
    };

    AudioManager.prototype.footstep.call(audio, 'concrete', new THREE.Vector3(29, 0, 0));
    expect(playPositionalSample).not.toHaveBeenCalled();

    AudioManager.prototype.footstep.call(audio, 'concrete', new THREE.Vector3(18, 0, 0), true);
    expect(playPositionalSample).toHaveBeenCalledWith(
      'footstep_concrete',
      new THREE.Vector3(18, 0, 0),
      expect.closeTo(0.0816),
      false,
    );
  });
});
