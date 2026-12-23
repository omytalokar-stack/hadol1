import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ANIMATION_MAP, GAME_CONFIG } from '../config.js';

export class CharacterEntity {
  constructor(game, team, isPlayer = false, asset = game.assets.animatedBase) {
    this.game = game;
    this.team = team;
    this.isPlayer = isPlayer;
    this.root = new THREE.Group();
    this.root.name = isPlayer ? 'player' : `bot_${team}`;
    this.asset = asset;
    this.model = clone(asset.scene);
    this.model.scale.setScalar(1);
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = {};
    this.currentAction = null;
    this.currentActionName = null;
    this.coverAimAction = null;
    this.coverAimTarget = 0;
    this.coverAimWeight = 0;
    this.weaponAttachment = null;
    this.health = GAME_CONFIG.PLAYER_MAX_HEALTH;
    this.dead = false;
    this.velocityY = 0;
    this.onGround = true;
    this.crouching = false;
    this.moveAmount = 0;
    this.footstepTimer = 0;
    this.lastShotAt = 0;
    this.hitReactionTimer = 0;
    this.animationElapsed = 0;
    this.weapon = null;
    this.hitbox = null;
    this.headHitbox = null;
    this.hitboxes = [];
    this.createHitbox();
    this.createActions();
    this.play('idle', true);
  }

  createHitbox() {
    const bodyMaterial = new THREE.MeshBasicMaterial({ visible: false });
    this.hitbox = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.42, 0.55), bodyMaterial);
    this.hitbox.position.y = 0.72;
    this.hitbox.userData.entity = this;
    this.hitbox.userData.hitZone = 'body';
    this.root.add(this.hitbox);

    this.headHitbox = new THREE.Mesh(
      new THREE.SphereGeometry(0.19, 10, 8),
      bodyMaterial.clone(),
    );
    this.headHitbox.position.y = 1.55;
    this.headHitbox.userData.entity = this;
    this.headHitbox.userData.hitZone = 'head';
    this.root.add(this.headHitbox);
    this.hitboxes = [this.hitbox, this.headHitbox];
  }

  createActions() {
    const targetNames = new Set();
    this.model.traverse((object) => targetNames.add(object.name));
    for (const clip of this.asset.animations) {
      const tracks = clip.tracks.filter((track) => {
        const nodeName = track.name.split('.')[0];
        return targetNames.has(nodeName);
      });
      if (!tracks.length) continue;
      const filteredClip = new THREE.AnimationClip(clip.name, clip.duration, tracks);
      this.actions[clip.name] = this.mixer.clipAction(filteredClip);
    }

    const aimClip = ANIMATION_MAP.coverPeek
      .map((name) => this.asset.animations.find((clip) => clip.name === name))
      .find(Boolean);
    if (aimClip) {
      const upperTracks = aimClip.tracks.filter((track) => {
        const nodeName = track.name.split('.')[0];
        return targetNames.has(nodeName)
          && !/(hips|thigh|shin|foot|toe|leg|pelvis|root)/i.test(nodeName);
      });
      if (upperTracks.length) {
        const upperClip = new THREE.AnimationClip(`${aimClip.name}_upper_body`, aimClip.duration, upperTracks);
        this.coverAimAction = this.mixer.clipAction(upperClip);
      }
    }
  }

  play(name, loop = true, force = false) {
    if (!name.startsWith('cover')) this.coverAimTarget = 0;
    if (this.currentAction && this.currentAction.loop === THREE.LoopOnce
      && this.currentAction.time < this.currentAction.getClip().duration
      && !force) {
      return;
    }
    const clipNames = ANIMATION_MAP[name] || [];
    const clipName = clipNames.find((candidate) => this.actions[candidate]);
    const action = clipName ? this.actions[clipName] : null;
    if (!action) return;
    if (action === this.currentAction) {
      this.currentActionName = name;
      return;
    }
    this.currentActionName = name;
    action.reset();
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.fadeIn(0.12);
    action.play();
    if (this.currentAction) this.currentAction.fadeOut(0.12);
    this.currentAction = action;
  }

  playCover(moving) {
    this.play(moving ? 'coverMove' : 'cover', true);
    const reacting = ['shoot', 'hit', 'death', 'reload'].includes(this.currentActionName);
    this.coverAimTarget = !reacting && this.coverAimAction ? 0.78 : 0;
  }

  playCombat(moving, aiming) {
    this.play(moving ? 'walk' : 'idle', true);
    const reacting = ['shoot', 'hit', 'death', 'reload'].includes(this.currentActionName);
    this.coverAimTarget = !reacting && aiming && this.coverAimAction ? 0.72 : 0;
  }

  attachWeapon(visual) {
    this.detachWeapon();
    if (!visual) return false;
    const normalizedName = (name) => name.toLowerCase().replace(/[^a-z]/g, '');
    let hand = null;
    this.model.traverse((object) => {
      if (hand) return;
      const name = normalizedName(object.name);
      if (name.endsWith('handr') || name.endsWith('righthand') || name.endsWith('fistr')) hand = object;
    });
    if (!hand) return false;

    const holder = new THREE.Group();
    holder.name = 'third_person_weapon_socket';
    this.root.updateWorldMatrix(true, true);
    const handScale = hand.getWorldScale(new THREE.Vector3());
    holder.scale.set(
      1 / Math.max(handScale.x, 0.001),
      1 / Math.max(handScale.y, 0.001),
      1 / Math.max(handScale.z, 0.001),
    );
    const handRotation = hand.getWorldQuaternion(new THREE.Quaternion());
    const characterRotation = this.root.getWorldQuaternion(new THREE.Quaternion());
    holder.quaternion.copy(handRotation.invert().multiply(characterRotation));
    holder.add(visual);
    hand.add(holder);
    this.weaponAttachment = holder;
    return true;
  }

  detachWeapon() {
    if (!this.weaponAttachment) return;
    this.weaponAttachment.removeFromParent();
    this.weaponAttachment = null;
  }

  update(dt) {
    this.mixer.update(dt);
    if (this.hitReactionTimer > 0) {
      this.hitReactionTimer = Math.max(0, this.hitReactionTimer - dt);
      const progress = 1 - this.hitReactionTimer / 0.28;
      this.model.rotation.z = Math.sin(progress * Math.PI * 2.5) * (1 - progress) * 0.09;
    } else {
      this.model.rotation.z = 0;
    }
    if (this.coverAimAction) {
      if (this.coverAimTarget > 0 && !this.coverAimAction.isRunning()) {
        this.coverAimAction.reset();
        this.coverAimAction.setLoop(THREE.LoopRepeat, Infinity);
        this.coverAimAction.setEffectiveWeight(0);
        this.coverAimAction.play();
      }
      this.coverAimWeight = THREE.MathUtils.damp(this.coverAimWeight, this.coverAimTarget, 9, dt);
      this.coverAimAction.setEffectiveWeight(this.coverAimWeight);
      if (this.coverAimTarget === 0 && this.coverAimWeight < 0.01 && this.coverAimAction.isRunning()) {
        this.coverAimAction.stop();
        this.coverAimWeight = 0;
      }
    }
    if (this.currentAction && this.currentAction.loop === THREE.LoopOnce
      && this.currentAction.time >= this.currentAction.getClip().duration) {
      if (this.currentActionName === 'jump') this.play('land', false);
      else if (this.currentActionName !== 'death') this.play('idle', true);
    }
  }

  takeDamage(amount, zoneDamage = false) {
    if (this.dead) return;
    if (this.remoteProfileId) {
      if (this.game.player?.team === this.team) return;
      this.game.network?.sendDamage(
        this.remoteProfileId,
        this.game.multiplayerMatch?.id,
        amount,
      );
      return;
    }
    this.health = Math.max(0, this.health - amount);
    if (!zoneDamage) {
      this.hitReactionTimer = 0.28;
      this.play('hit', false, true);
      if (this.isPlayer) this.game.triggerCameraShake(0.075);
    }
    if (this.health <= 0) this.die();
    if (!zoneDamage && this.game.player === this) {
      this.game.ui.flashDamage();
    }
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    this.play('death', false, true);
    this.hitbox.visible = false;
    this.headHitbox.visible = false;
    this.root.userData.dead = true;
    this.game.onEntityDied(this);
  }

  setPosition(x, y, z) {
    this.root.position.set(x, y, z);
    this.velocityY = 0;
    this.onGround = true;
  }
}
