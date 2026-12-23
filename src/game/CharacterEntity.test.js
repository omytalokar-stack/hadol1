import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CharacterEntity } from './CharacterEntity.js';

const makeClip = (name, boneNames) => new THREE.AnimationClip(name, 1, boneNames.map((boneName) => (
  new THREE.QuaternionKeyframeTrack(
    `${boneName}.quaternion`,
    [0, 1],
    [0, 0, 0, 1, 0, 0, 0, 1],
  )
)));

describe('character cover animation', () => {
  it('maps soldier movement and shooting to its embedded clips', () => {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'DEF-hips';
    scene.add(hips);
    const entity = new CharacterEntity({}, 0, false, {
      scene,
      animations: [
        makeClip('CharacterArmature|Run_Gun', ['DEF-hips']),
        makeClip('CharacterArmature|Run', ['DEF-hips']),
        makeClip('CharacterArmature|Run_Shoot', ['DEF-hips']),
        makeClip('CharacterArmature|Idle_Shoot', ['DEF-hips']),
      ],
    });

    entity.play('run', true, true);
    expect(entity.currentAction.getClip().name).toBe('CharacterArmature|Run_Gun');
    entity.play('walk', true, true);
    expect(entity.currentAction.getClip().name).toBe('CharacterArmature|Run');
    entity.play('shoot', false, true);
    expect(entity.currentAction.getClip().name).toBe('CharacterArmature|Run_Shoot');
  });

  it('relays enemy damage to the live match owner instead of mutating the local proxy', () => {
    const sendDamage = vi.fn();
    const game = {
      player: { team: 0 },
      network: { sendDamage },
      multiplayerMatch: { id: 'match-1' },
      onEntityDied: vi.fn(),
    };
    const entity = new CharacterEntity(game, 1, false, {
      scene: new THREE.Group(),
      animations: [],
    });
    entity.remoteProfileId = '5678';

    entity.takeDamage(24);

    expect(sendDamage).toHaveBeenCalledWith('5678', 'match-1', 24);
    expect(entity.health).toBe(100);
    expect(entity.dead).toBe(false);
    expect(game.onEntityDied).not.toHaveBeenCalled();
  });

  it('does not send friendly-fire damage to same-team remote players', () => {
    const sendDamage = vi.fn();
    const entity = new CharacterEntity({
      player: { team: 1 },
      network: { sendDamage },
      multiplayerMatch: { id: 'match-1' },
    }, 1, false, {
      scene: new THREE.Group(),
      animations: [],
    });
    entity.remoteProfileId = '5678';

    entity.takeDamage(24);

    expect(sendDamage).not.toHaveBeenCalled();
    expect(entity.health).toBe(100);
  });

  it('creates separate body and head hit zones', () => {
    const scene = new THREE.Group();
    const entity = new CharacterEntity({}, 0, true, { scene, animations: [] });

    expect(entity.hitboxes).toEqual([entity.hitbox, entity.headHitbox]);
    expect(entity.hitbox.userData.hitZone).toBe('body');
    expect(entity.headHitbox.userData.hitZone).toBe('head');
  });

  it('uses valid crouch and upper-body aim clips and attaches a weapon to the right hand', () => {
    const scene = new THREE.Group();
    scene.scale.setScalar(100);
    for (const name of ['DEF-hips', 'DEF-spine002', 'DEF-handR']) {
      const bone = new THREE.Bone();
      bone.name = name;
      scene.add(bone);
    }
    const asset = {
      scene,
      animations: [
        makeClip('Rig|Pistol_Idle_Loop', ['DEF-hips']),
        makeClip('Rig|Walk_Loop', ['DEF-hips']),
        makeClip('Rig|Crouch_Idle_Loop', ['DEF-hips', 'DEF-spine002']),
        makeClip('Rig|Crouch_Fwd_Loop', ['DEF-hips', 'DEF-spine002']),
        makeClip('Rig|Pistol_Aim_Neutral', ['DEF-hips', 'DEF-spine002']),
        makeClip('Rig|Pistol_Shoot', ['DEF-spine002']),
        makeClip('Rig|Hit_Chest', ['DEF-spine002']),
        makeClip('Rig|Death01', ['DEF-hips', 'DEF-spine002']),
      ],
    };
    const entity = new CharacterEntity({}, 0, true, asset);

    entity.playCover(false);
    entity.update(0.2);
    expect(entity.currentActionName).toBe('cover');
    expect(entity.coverAimAction.isRunning()).toBe(true);
    expect(entity.coverAimWeight).toBeGreaterThan(0);

    entity.playCombat(true, true);
    entity.update(0.2);
    expect(entity.currentActionName).toBe('walk');
    expect(entity.coverAimWeight).toBeGreaterThan(0);

    expect(entity.attachWeapon(new THREE.Group())).toBe(true);
    expect(entity.weaponAttachment.parent.name).toBe('DEF-handR');
    const weaponScale = entity.weaponAttachment.getWorldScale(new THREE.Vector3());
    expect(weaponScale.x).toBeCloseTo(1);
    expect(weaponScale.y).toBeCloseTo(1);
    expect(weaponScale.z).toBeCloseTo(1);
  });

  it('lets hit and death reactions interrupt an in-progress firing animation', () => {
    const scene = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = 'DEF-hips';
    const spine = new THREE.Bone();
    spine.name = 'DEF-spine002';
    scene.add(hips, spine);
    const game = { onEntityDied: () => {} };
    const entity = new CharacterEntity(game, 1, false, {
      scene,
      animations: [
        makeClip('Rig|Pistol_Idle_Loop', ['DEF-hips']),
        makeClip('Rig|Pistol_Shoot', ['DEF-spine002']),
        makeClip('Rig|Hit_Chest', ['DEF-spine002']),
        makeClip('Rig|Death01', ['DEF-hips', 'DEF-spine002']),
      ],
    });

    entity.play('shoot', false, true);
    entity.takeDamage(1);
    expect(entity.currentActionName).toBe('hit');

    entity.health = 1;
    entity.takeDamage(1);
    expect(entity.dead).toBe(true);
    expect(entity.currentActionName).toBe('death');
  });
});
