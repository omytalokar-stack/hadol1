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
          moving: true,
          sprinting: true,
          animation: 'run',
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
    const play = vi.spyOn(actor.entity, 'play');
    Game.prototype.updateRemoteLobbyActors.call(game, 0.1);
    expect(actor.entity.root.position.z).toBeCloseTo(12.5);
    expect(play).toHaveBeenCalledWith('run', true);

    game.networkUsers = [];
    Game.prototype.syncRemoteLobbyActors.call(game);
    expect(game.remoteLobbyActors.size).toBe(0);
    expect(actor.entity.root.parent).toBeNull();
  });
});

describe('lobby-wide deployment', () => {
  it('does not start a match without an online party', async () => {
    const updateLobbyHint = vi.fn();
    const game = {
      loading: false,
      introActive: false,
      started: false,
      deploying: false,
      profile: { id4: '1234' },
      multiplayerMatch: null,
      ui: { updateLobbyHint },
    };

    await Game.prototype.start.call(game);

    expect(updateLobbyHint).toHaveBeenCalledWith('WAITING FOR ONLINE PLAYERS');
    expect(game.deploying).toBe(false);
  });

  it('includes every online lobby player and assigns separate battle-royale teams', () => {
    const startMatch = vi.fn(() => true);
    const game = {
      loading: false,
      introActive: false,
      started: false,
      deploying: false,
      networkUsers: [
        { profile: { nickname: 'Two', id4: '5678' }, state: { state: 'lobby' }, source: 'local' },
        { profile: { nickname: 'Three', id4: '9012' }, state: { state: 'lobby' }, source: 'local' },
        { profile: { nickname: 'Away', id4: '1111' }, state: { state: 'game' }, source: 'local' },
      ],
      profile: { nickname: 'One', id4: '1234' },
      selectedMapIndex: 0,
      selectedModeKey: 'all_guns',
      network: { startMatch, relayReady: false },
      ui: { setDeploying: vi.fn(), updateLobbyHint: vi.fn() },
      updateNetworkPresence: vi.fn(),
      partyStartTimeout: null,
    };

    Game.prototype.launchPartyMatch.call(game);

    const match = startMatch.mock.calls[0][0];
    expect(match.members.map((member) => member.id4)).toEqual(['1234', '5678', '9012']);
    expect(match.members.map((member) => member.team)).toEqual([0, 1, 2]);
    clearTimeout(game.partyStartTimeout);
  });
});

describe('multiplayer match presence', () => {
  it('keeps a party client in the lobby until its arena finishes loading', () => {
    const setState = vi.fn();
    const game = {
      network: { setState },
      profile: { nickname: 'One', id4: '1234' },
      networkStateTimer: 0,
      started: false,
      spectatorMode: false,
      multiplayerMatch: { id: 'match-1' },
      camera: { position: new THREE.Vector3(1, 2, 3) },
      controls: {
        yaw: 0,
        pitch: 0,
        moveForward: 0,
        moveRight: 0,
        crouch: false,
        sprint: false,
        ads: false,
        flyUp: false,
        flyDown: false,
      },
      activeModeConfig: { flight: false },
      playerOnGround: true,
      playerVelocityY: 0,
      networkActionUntil: 0,
      networkAction: 'idle',
      teamUpIds: new Set(['5678']),
      selectedCharacterKey: 'swat',
      selectedMapIndex: 0,
      weaponSystem: { currentKey: 'assault_rifle' },
      coverMode: false,
    };

    Game.prototype.updateNetworkPresence.call(game, 0, true);

    expect(setState).toHaveBeenCalledWith(expect.objectContaining({
      state: 'lobby',
      matchId: null,
      position: { x: 1, y: 2, z: 3 },
      yaw: 0,
    }));
  });

  it('publishes the live match, team, position, weapon, and movement animation', () => {
    const setState = vi.fn();
    const game = {
      network: { setState },
      profile: { nickname: 'One', id4: '1234' },
      networkStateTimer: 0,
      started: true,
      spectatorMode: false,
      player: {
        root: { position: new THREE.Vector3(5, 1, -3) },
        team: 1,
        health: 81,
        dead: false,
      },
      controls: {
        yaw: 1.2,
        pitch: 0.1,
        moveForward: 1,
        moveRight: 0,
        crouch: false,
        sprint: true,
        ads: false,
        flyUp: false,
        flyDown: false,
      },
      activeModeConfig: { flight: false },
      playerOnGround: true,
      playerVelocityY: 0,
      networkActionUntil: 0,
      networkAction: 'idle',
      teamUpEnabled: true,
      teamUpIds: new Set(['5678']),
      selectedCharacterKey: 'swat',
      selectedMapIndex: 0,
      weaponSystem: { currentKey: 'assault_rifle' },
      coverMode: false,
      multiplayerMatch: { id: 'match-1' },
    };

    Game.prototype.updateNetworkPresence.call(game, 0, true);

    expect(setState).toHaveBeenCalledWith(expect.objectContaining({
      state: 'game',
      mapKey: 'city',
      matchId: 'match-1',
      yaw: Math.atan2(Math.sin(1.2 + Math.PI), Math.cos(1.2 + Math.PI)),
      team: 1,
      health: 81,
      position: { x: 5, y: 1, z: -3 },
      moving: true,
      sprinting: true,
      weaponKey: 'assault_rifle',
      animation: 'run',
    }));
  });
});

describe('match pickups', () => {
  it('spawns exactly ten medkits and ten ammo crates across the arena', () => {
    const pickups = [];
    const game = {
      multiplayerMatch: { id: 'match-1' },
      getArenaSpawn: vi.fn((index) => new THREE.Vector3(index, 0, -index)),
      addPickup: (pickup) => pickups.push(pickup),
    };

    Game.prototype.spawnMatchPickups.call(game);

    expect(pickups).toHaveLength(20);
    expect(pickups.filter((pickup) => pickup.kind === 'medkit')).toHaveLength(10);
    expect(pickups.filter((pickup) => pickup.kind === 'ammo')).toHaveLength(10);
    expect(pickups[0]).toMatchObject({
      id: 'match-1_medkit_0',
      kind: 'medkit',
      position: { x: 1, y: 0, z: -1 },
    });
  });

  it('uses a medkit only when hurt and not spectating', () => {
    const game = {
      started: true,
      spectatorMode: false,
      player: { health: 70, dead: false },
      medkitCount: 1,
      ui: {
        updateMedkits: vi.fn(),
        updateHealth: vi.fn(),
        showKillFeed: vi.fn(),
      },
      updateNetworkPresence: vi.fn(),
    };

    expect(Game.prototype.useMedkit.call(game)).toBe(true);
    expect(game.player.health).toBe(100);
    expect(game.medkitCount).toBe(0);
    expect(game.ui.updateMedkits).toHaveBeenCalledWith(0);
    expect(game.ui.updateHealth).toHaveBeenCalledWith(100);
    expect(game.updateNetworkPresence).toHaveBeenCalledWith(0, true);
    expect(Game.prototype.useMedkit.call(game)).toBe(false);
  });

  it('explains why a medkit cannot be used at full health', () => {
    const showKillFeed = vi.fn();
    const game = {
      started: true,
      spectatorMode: false,
      player: { health: 100, dead: false },
      medkitCount: 1,
      ui: { showKillFeed, updateMedkits: vi.fn(), updateHealth: vi.fn() },
    };

    expect(Game.prototype.useMedkit.call(game)).toBe(false);
    expect(game.medkitCount).toBe(1);
    expect(showKillFeed).toHaveBeenCalledWith('HEALTH FULL');
  });

  it('loads ammo directly into the current gun when collecting an ammo crate', () => {
    const state = {
      ammo: 4,
      reserve: 20,
      config: { magazineSize: 12, label: 'Pistol' },
    };
    const game = {
      medkitCount: 0,
      weaponSystem: {
        currentKey: 'pistol',
        inventory: { pistol: state },
        addReserveAmmo: vi.fn(() => {
          state.reserve += 24;
          return true;
        }),
      },
      ui: {
        updateWeapon: vi.fn(),
        showKillFeed: vi.fn(),
      },
    };

    Game.prototype.applyPickup.call(game, { kind: 'ammo' });

    expect(state.ammo).toBe(12);
    expect(state.reserve).toBe(36);
    expect(game.ui.updateWeapon).toHaveBeenCalledWith('pistol', state);
  });

  it('retries an automatic pickup when the relay does not acknowledge the first request', () => {
    const pickup = {
      id: 'match_medkit_0',
      root: {
        position: new THREE.Vector3(0, 0.32, 0),
        rotation: { y: 0 },
      },
      baseY: 0.32,
      elapsed: 0,
      pending: true,
      pendingUntil: 0,
      retryAt: 0,
    };
    const collectPickup = vi.fn(() => true);
    const game = {
      started: true,
      spectatorMode: false,
      player: { dead: false, root: { position: new THREE.Vector3(0, 0, 0) } },
      pickups: new Map([['match_medkit_0', pickup]]),
      network: { collectPickup },
      multiplayerMatch: { id: 'match' },
    };

    Game.prototype.updatePickups.call(game, 0.016);
    expect(pickup.pending).toBe(false);
    expect(collectPickup).not.toHaveBeenCalled();

    pickup.retryAt = 0;
    Game.prototype.updatePickups.call(game, 0.016);

    expect(collectPickup).toHaveBeenCalledWith('match', 'match_medkit_0');
    expect(pickup.pending).toBe(true);
    expect(pickup.pendingUntil).toBeGreaterThan(performance.now());
  });

  it('still loads available reserve ammo when reserve storage is full', () => {
    const state = {
      ammo: 4,
      reserve: 2000,
      config: { magazineSize: 12, label: 'Pistol' },
    };
    const game = {
      weaponSystem: {
        currentKey: 'pistol',
        inventory: { pistol: state },
        addReserveAmmo: vi.fn(() => false),
      },
      ui: {
        updateWeapon: vi.fn(),
        showKillFeed: vi.fn(),
      },
    };

    Game.prototype.applyPickup.call(game, { kind: 'ammo' });

    expect(state.ammo).toBe(12);
    expect(state.reserve).toBe(1992);
    expect(game.ui.updateWeapon).toHaveBeenCalledWith('pistol', state);
  });

  it('drops carried supplies once when the player is eliminated', () => {
    const addPickup = vi.fn();
    const dropLoot = vi.fn(() => true);
    const game = {
      playerLootDropped: false,
      multiplayerMatch: { id: 'match-1' },
      profile: { id4: '1234' },
      player: { root: { position: new THREE.Vector3(4, 2, 8) } },
      medkitCount: 2,
      weaponSystem: {
        slotKeys: ['pistol'],
        inventory: { pistol: { ammo: 8, reserve: 32 } },
      },
      addPickup,
      network: { dropLoot },
      ui: { updateMedkits: vi.fn() },
    };

    Game.prototype.dropPlayerLoot.call(game);
    Game.prototype.dropPlayerLoot.call(game);

    expect(addPickup).toHaveBeenCalledTimes(1);
    expect(addPickup).toHaveBeenCalledWith(expect.objectContaining({
      id: 'match-1_drop_1234',
      kind: 'player_loot',
      position: { x: 4, y: 2, z: 8 },
      medkits: 2,
      weapons: [{ key: 'pistol', ammo: 8, reserve: 32 }],
    }));
    expect(dropLoot).toHaveBeenCalledTimes(1);
    expect(game.medkitCount).toBe(0);
  });
});

describe('remote match character animation', () => {
  it('plays run and one-shot shooting animations from synchronized state', () => {
    const run = vi.fn();
    const update = vi.fn();
    const actor = {
      entity: {
        root: { position: new THREE.Vector3(), rotation: { y: 0 } },
        dead: false,
        play: run,
        playCombat: vi.fn(),
        playCover: vi.fn(),
        update,
      },
      targetPosition: new THREE.Vector3(2, 0, 3),
      targetYaw: 1,
      targetPitch: 0.1,
      weaponKey: 'pistol',
      lastShotEffectAt: 0,
      animation: 'run',
      moving: true,
      sprinting: true,
      crouching: false,
      covered: false,
      aiming: false,
      lastAnimation: '',
    };
    const addTracer = vi.fn();
    const game = {
      remoteGameActors: new Map([['5678', actor]]),
      effects: { addTracer },
      showRemoteShot: Game.prototype.showRemoteShot,
    };

    Game.prototype.updateRemoteGameActors.call(game, 0.1);
    expect(run).toHaveBeenCalledWith('run', true);
    expect(actor.entity.root.position.x).toBeGreaterThan(0);

    actor.animation = 'shoot';
    Game.prototype.updateRemoteGameActors.call(game, 0.1);
    expect(run).toHaveBeenCalledWith('shoot', false, true);
    expect(addTracer).toHaveBeenCalledTimes(1);
  });
});

describe('spectator TV', () => {
  it('targets living game characters but excludes the eliminated local player', () => {
    const makeEntity = (x, dead = false) => ({
      dead,
      root: {
        position: new THREE.Vector3(x, 0, 0),
        rotation: { y: x },
      },
    });
    const eliminatedPlayer = makeEntity(1, true);
    const teammate = makeEntity(2);
    const enemy = makeEntity(3);
    const game = {
      player: eliminatedPlayer,
      entities: [eliminatedPlayer, teammate, makeEntity(4, true)],
      remoteGameActors: new Map([['5678', { entity: enemy }]]),
    };

    expect(Game.prototype.getTVTargets.call(game)).toEqual([
      { position: new THREE.Vector3(2, 0, 0), yaw: 2 },
      { position: new THREE.Vector3(3, 0, 0), yaw: 3 },
    ]);
  });

  it('keeps spectators watching while their team is eliminated and opponents remain', () => {
    const end = vi.fn();
    const game = {
      multiplayerMatch: null,
      player: { team: 0 },
      matchRemaining: 120,
      getMatchEntities: () => [
        { team: 0, dead: true },
        { team: 1, dead: false },
      ],
      end,
    };

    Game.prototype.checkMatchEnd.call(game);

    expect(end).not.toHaveBeenCalled();
  });

  it('sends eliminated players to the cockpit viewing seat facing the TV', () => {
    const camera = new THREE.PerspectiveCamera();
    const game = {
      spectatorMode: false,
      canvas: {},
      player: { root: { visible: true } },
      activeMapRoot: { visible: true },
      entities: [],
      pickups: new Map(),
      lobbyGroup: { visible: false },
      ui: {
        hideStart: vi.fn(),
        showSpectatorLobby: vi.fn(),
      },
      camera,
      controls: {
        clearInput: vi.fn(),
        yaw: 0,
        pitch: 0,
      },
      lobbyVelocityY: 3,
      lobbyPlayerOnGround: false,
      updateNetworkPresence: vi.fn(),
      dropPlayerLoot: vi.fn(),
    };

    vi.stubGlobal('document', { pointerLockElement: null });
    try {
      Game.prototype.enterSpectatorLobby.call(game);
    } finally {
      vi.unstubAllGlobals();
    }

    const viewDirection = camera.getWorldDirection(new THREE.Vector3());
    expect(game.spectatorMode).toBe(true);
    expect(camera.position.toArray()).toEqual([4.5, 1.6, -5.1]);
    expect(viewDirection.z).toBeLessThan(0);
    expect(viewDirection.y).toBeGreaterThan(0);
    expect(game.ui.showSpectatorLobby).toHaveBeenCalled();
  });

  it('renders the match view to the TV through its camera', () => {
    const tvRenderTarget = { texture: {} };
    const tvScreenMaterial = { map: null, needsUpdate: false };
    const renderer = {
      setRenderTarget: vi.fn(),
      render: vi.fn(),
    };
    const game = {
      lobbyGroup: { visible: true },
      tvRenderTarget,
      tvScreenMaterial,
      tvFrameAccumulator: 0,
      started: true,
      activeMapRoot: { visible: true },
      bots: [],
      pickups: new Map(),
      tvChannel: 'tactical',
      getTVTargets: () => [],
      activeMapCenter: new THREE.Vector3(),
      activeMapSize: new THREE.Vector3(40, 0, 50),
      spectatorCamera: new THREE.PerspectiveCamera(),
      entities: [],
      scene: new THREE.Scene(),
      renderer,
    };

    Game.prototype.renderSpectatorTV.call(game, 0.016);

    expect(renderer.render).toHaveBeenCalledWith(game.scene, game.spectatorCamera);
    expect(tvScreenMaterial.map).toBe(tvRenderTarget.texture);
  });

});
