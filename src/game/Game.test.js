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

describe('lobby character selection', () => {
  it('cycles the selected operator and publishes the change', () => {
    const game = {
      selectedCharacterKey: 'animated_base',
      ui: { updateLobbyCharacter: vi.fn() },
      updateLobbySelectionVisuals: vi.fn(),
      updateNetworkPresence: vi.fn(),
      selectLobbyCharacter: Game.prototype.selectLobbyCharacter,
    };

    Game.prototype.cycleLobbyCharacter.call(game, 1);

    expect(game.selectedCharacterKey).toBe('swat');
    expect(game.ui.updateLobbyCharacter).toHaveBeenCalledWith('SWAT');
    expect(game.updateNetworkPresence).toHaveBeenCalledWith(0, true);
  });

  it('creates visible remote characters for lobby players sharing the local spawn', () => {
    const model = new THREE.Group();
    const geometry = new THREE.BoxGeometry(1, 2, 1);
    geometry.computeBoundingBox();
    const skinnedMesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
    const bone = new THREE.Bone();
    skinnedMesh.add(bone);
    skinnedMesh.bind(new THREE.Skeleton([bone]));
    skinnedMesh.boundingBox = new THREE.Box3(
      new THREE.Vector3(-1, -30, -1),
      new THREE.Vector3(1, 30, 1),
    );
    model.add(skinnedMesh);
    const asset = { scene: model, animations: [] };
    const game = {
      networkUsers: [{
        profile: { nickname: 'Friend', id4: '1234' },
        state: {
          state: 'lobby',
          position: { x: 4.5, y: 1.6, z: 17 },
          yaw: 0,
          characterKey: 'swat',
        },
      }],
      remoteLobbyActors: new Map(),
      lobbyGroup: new THREE.Group(),
      camera: { position: new THREE.Vector3(4.5, 2.2, 17) },
      assets: { playableCharacters: { animated_base: asset, swat: asset } },
      createLobbyLabel: () => new THREE.Sprite(new THREE.SpriteMaterial()),
      createRemoteLobbyActor: Game.prototype.createRemoteLobbyActor,
      getCharacterGeometryBounds: Game.prototype.getCharacterGeometryBounds,
      removeRemoteLobbyActor: Game.prototype.removeRemoteLobbyActor,
    };

    Game.prototype.syncRemoteLobbyActors.call(game);

    const actor = game.remoteLobbyActors.get('1234');
    expect(actor.characterKey).toBe('swat');
    expect(actor.entity.root.parent).toBe(game.lobbyGroup);
    expect(actor.entity.model.scale.x).toBeCloseTo(0.9);
    expect(actor.targetPosition.toArray()).toEqual([4.5, 0, 12.5]);
    Game.prototype.updateRemoteLobbyActors.call(game, 0.1);
    expect(actor.entity.root.position.z).toBeCloseTo(12.5);

    game.networkUsers = [];
    Game.prototype.syncRemoteLobbyActors.call(game);
    expect(game.remoteLobbyActors.size).toBe(0);
    expect(actor.entity.root.parent).toBeNull();
  });
});
