import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GAME_CONFIG, GAME_MODES, WEAPON_CONFIG } from '../config.js';
import { MapPhysics } from './MapPhysics.js';
import { WeaponSystem } from './WeaponSystem.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('weapon mode rules', () => {
  it('centers a loaded weapon mesh after scaling and orientation normalization', () => {
    const scene = new THREE.Group();
    const weaponMesh = new THREE.Mesh(
      new THREE.BoxGeometry(2, 0.5, 0.25),
      new THREE.MeshBasicMaterial(),
    );
    weaponMesh.position.set(5, 2, -3);
    scene.add(weaponMesh);
    const system = Object.create(WeaponSystem.prototype);
    system.game = { assets: { weapons: { assault_rifle: { scene } } } };

    const model = system.createWeaponModel('assault_rifle');
    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());

    expect(center.length()).toBeLessThan(0.0001);
    expect(size.z).toBeCloseTo(0.9);
  });

  it('keeps exactly two weapon slots and replaces the selected slot', () => {
    const system = Object.create(WeaponSystem.prototype);
    system.game = {
      started: false,
      coverMode: false,
      ui: {
        updateWeapon: vi.fn(),
        createWeaponBar: vi.fn(),
        updateLoadout: vi.fn(),
      },
    };
    system.slotKeys = ['pistol', 'assault_rifle'];
    system.selectedSlot = 0;
    system.currentKey = 'pistol';
    system.reloading = false;
    system.inventory = {
      pistol: { config: WEAPON_CONFIG.pistol },
      assault_rifle: { config: WEAPON_CONFIG.assault_rifle },
    };
    system.setWeaponVisual = vi.fn();

    expect(system.replaceSlot(0, 'sniper')).toBe(true);

    expect(system.slotKeys).toEqual(['sniper', 'assault_rifle']);
    expect(Object.keys(system.inventory).sort()).toEqual(['assault_rifle', 'sniper']);
    expect(system.game.ui.createWeaponBar).toHaveBeenCalledWith(system.inventory, system.slotKeys);
  });

  it('caps carried reserve ammo to the relay-supported limit', () => {
    const system = Object.create(WeaponSystem.prototype);
    system.currentKey = 'pistol';
    system.inventory = { pistol: { reserve: 1995 } };
    system.game = { ui: { updateWeapon: vi.fn() } };

    expect(system.addReserveAmmo('pistol', 24)).toBe(true);
    expect(system.inventory.pistol.reserve).toBe(2000);
    expect(system.addReserveAmmo('pistol', 24)).toBe(false);
    expect(system.inventory.pistol.reserve).toBe(2000);
  });

  it('blocks unavailable weapons and routes fist attacks to melee', () => {
    const system = Object.create(WeaponSystem.prototype);
    system.game = {
      started: true,
      activeModeConfig: GAME_MODES.fist,
      ui: { updateWeapon: vi.fn() },
    };
    system.currentKey = 'pistol';
    system.reloading = false;
    system.inventory = { pistol: {}, smg: {} };
    system.setWeaponVisual = vi.fn();
    system.fireMelee = vi.fn();

    expect(system.switchTo('pistol')).toBe(false);
    expect(system.switchTo('smg')).toBe(false);
    system.fire();

    expect(system.currentKey).toBe('pistol');
    expect(system.setWeaponVisual).not.toHaveBeenCalled();
    expect(system.fireMelee).toHaveBeenCalledOnce();
  });

  it('does not let lobby/map geometry be bypassed by fist melee', () => {
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1.3, 0);
    camera.updateMatrixWorld(true);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 0.1),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    wall.position.set(0, 1.3, -1.2);
    wall.updateMatrixWorld(true);
    const target = { health: 100, takeDamage: vi.fn() };
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    );
    hitbox.position.set(0, 1.3, -2);
    hitbox.userData.entity = target;
    hitbox.updateMatrixWorld(true);
    const player = { play: vi.fn() };
    const system = Object.create(WeaponSystem.prototype);
    system.game = {
      activeModeConfig: GAME_MODES.fist,
      camera,
      player,
      raycastTargets: [wall, hitbox],
      triggerCameraShake: vi.fn(),
      ui: { showHitMarker: vi.fn() },
      audio: { hit: vi.fn() },
    };
    system.lastShotAt = -Infinity;
    system.raycaster = new THREE.Raycaster();

    system.fireMelee();

    expect(target.takeDamage).not.toHaveBeenCalled();
  });

  describe('weapon head and body damage', () => {
    it.each([
      ['pistol', 'body', 5],
      ['sniper', 'head', 100],
      ['sniper', 'body', 50],
    ])('applies %s %s damage', (weaponKey, hitZone, expectedDamage) => {
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(0, 1.3, 0);
      camera.updateMatrixWorld(true);
      const target = { health: 100, takeDamage: vi.fn() };
      const hitbox = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial(),
      );
      hitbox.position.set(0, 1.3, -5);
      hitbox.userData.entity = target;
      hitbox.userData.hitZone = hitZone;
      hitbox.updateMatrixWorld(true);
      const game = {
        camera,
        tempQuaternion: new THREE.Quaternion(),
        tempVector: new THREE.Vector3(),
        raycastTargets: [hitbox],
        player: {},
        ui: { showHitMarker: vi.fn() },
        audio: { hit: vi.fn() },
        effects: { addTracer: vi.fn() },
      };
      const system = Object.create(WeaponSystem.prototype);
      system.game = game;
      system.ads = false;
      system.raycaster = new THREE.Raycaster();

      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      system.fireRay(WEAPON_CONFIG[weaponKey]);

      expect(target.takeDamage).toHaveBeenCalledWith(expectedDamage);
    });

    it('stops player shots at a double-sided world collider before a target', () => {
      const camera = new THREE.PerspectiveCamera();
      camera.position.set(0, 1.3, 0);
      camera.updateMatrixWorld(true);
      const target = { health: 100, takeDamage: vi.fn() };
      const world = new THREE.Group();
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(24, 24),
        new THREE.MeshBasicMaterial(),
      );
      floor.rotation.x = -Math.PI / 2;
      world.add(floor);
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(4, 3, 0.06),
        new THREE.MeshBasicMaterial(),
      );
      wall.position.set(0, 1.3, -3);
      world.add(wall);
      const colliders = new MapPhysics().build(world).colliders.map(({ mesh }) => mesh);
      const hitbox = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial(),
      );
      hitbox.position.set(0, 1.3, -5);
      hitbox.userData.entity = target;
      hitbox.updateMatrixWorld(true);
      const game = {
        camera,
        tempQuaternion: new THREE.Quaternion(),
        tempVector: new THREE.Vector3(),
        raycastTargets: [...colliders, hitbox],
        player: {},
        ui: { showHitMarker: vi.fn() },
        audio: { hit: vi.fn() },
        effects: { addTracer: vi.fn() },
      };
      const system = Object.create(WeaponSystem.prototype);
      system.game = game;
      system.ads = false;
      system.raycaster = new THREE.Raycaster();

      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      system.fireRay(WEAPON_CONFIG.pistol);

      expect(target.takeDamage).not.toHaveBeenCalled();
      expect(game.effects.addTracer.mock.calls[0][1].z).toBeGreaterThan(-4);
    });
  });

  it.each([
    { matchRemaining: GAME_CONFIG.MATCH_DURATION_MINUTES * 60, multiplier: 0.5 },
    { matchRemaining: GAME_CONFIG.MATCH_DURATION_MINUTES * 60 - 31, multiplier: 1 },
  ])('applies Hide & Seek bullet protection only inside its 30-second window', ({ matchRemaining, multiplier }) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const target = {
      root: new THREE.Group(),
      health: 100,
      takeDamage: vi.fn(),
    };
    target.root.position.set(0, 0, -5);
    const targetHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial(),
    );
    targetHitbox.position.set(0, 1, -5);
    targetHitbox.userData.entity = target;
    targetHitbox.updateMatrixWorld(true);

    const game = {
      activeModeConfig: GAME_MODES.hide_30s_half_dmg,
      matchRemaining,
      player: target,
      raycastTargets: [targetHitbox],
      audio: { gunshot: vi.fn() },
      effects: { addTracer: vi.fn() },
    };
    const system = Object.create(WeaponSystem.prototype);
    system.game = game;
    const weapon = WEAPON_CONFIG.assault_rifle;
    const bot = {
      weapon: { key: 'assault_rifle', config: weapon, ammo: weapon.magazineSize },
      lastShotAt: -Infinity,
      root: new THREE.Group(),
      play: vi.fn(),
    };

    system.fireBot(bot, target);

    expect(target.takeDamage).toHaveBeenCalledWith(weapon.damage * 0.004 * multiplier);
  });
});
