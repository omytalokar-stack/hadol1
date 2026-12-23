import * as THREE from 'three';
import { GAME_CONFIG, GAME_MODES, WEAPON_CONFIG } from '../config.js';

const MAX_RESERVE_AMMO = 2000;

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.currentKey = 'pistol';
    this.slotKeys = [];
    this.selectedSlot = 0;
    this.inventory = {};
    this.reloading = false;
    this.reloadEndsAt = 0;
    this.lastShotAt = 0;
    this.ads = false;
    this.weaponVisual = null;
    this.muzzleFlash = null;
    this.muzzleLight = null;
    this.muzzleSocket = null;
    this.ejectSocket = null;
    this.casings = [];
    this.basePosition = new THREE.Vector3(0.25, -0.22, -0.55);
    this.adsPosition = new THREE.Vector3(0, -0.16, -0.48);
    this.recoilKick = 0;
    this.reloadProgress = 0;
    this.wallPull = 0;
    this.raycaster = new THREE.Raycaster();
  }

  initialize() {
    this.slotKeys = GAME_CONFIG.STARTING_WEAPONS
      .slice(0, GAME_CONFIG.PLAYER_WEAPON_SLOTS);
    for (const key of this.slotKeys) {
      this.inventory[key] = this.createInventoryState(key);
    }
    this.createPlayerWeaponVisual();
    this.switchTo(this.slotKeys[0]);
  }

  createInventoryState(key) {
    const config = WEAPON_CONFIG[key];
    return {
      key,
      config,
      ammo: config.magazineSize,
      reserve: config.magazineSize * 4,
    };
  }

  addReserveAmmo(key, amount) {
    const state = this.inventory[key];
    if (!state || !Number.isInteger(amount) || amount <= 0) return false;
    const added = Math.min(amount, MAX_RESERVE_AMMO - state.reserve);
    if (added <= 0) return false;
    state.reserve += added;
    if (key === this.currentKey) this.game.ui.updateWeapon(key, state);
    return true;
  }

  replaceSlot(slot, key) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= GAME_CONFIG.PLAYER_WEAPON_SLOTS
      || !WEAPON_CONFIG[key]) return false;
    if (this.game.started && this.game.activeModeConfig
      && !this.game.activeModeConfig.weaponKeys.includes(key)) return false;
    const existingSlot = this.slotKeys.indexOf(key);
    if (existingSlot >= 0) {
      this.selectedSlot = existingSlot;
      return this.switchTo(key);
    }

    const replacedKey = this.slotKeys[slot];
    if (replacedKey) delete this.inventory[replacedKey];
    this.slotKeys[slot] = key;
    this.inventory[key] = this.createInventoryState(key);
    this.selectedSlot = slot;
    if (!this.switchTo(key)) return false;
    this.game.ui.createWeaponBar(this.inventory, this.slotKeys);
    this.game.ui.updateWeapon(key, this.inventory[key]);
    this.game.ui.updateLoadout(this.slotKeys, this.selectedSlot);
    return true;
  }

  switchSlot(slot) {
    const key = this.slotKeys[slot];
    return key ? this.switchTo(key) : false;
  }

  createPlayerWeaponVisual() {
    const root = new THREE.Group();
    root.name = 'fps_weapon_root';
    root.position.copy(this.basePosition);
    root.scale.setScalar(0.7);
    this.game.camera.add(root);
    this.weaponVisual = root;

    this.muzzleSocket = new THREE.Group();
    this.muzzleSocket.name = 'muzzle_socket';
    this.muzzleSocket.position.set(0, 0, -0.9);
    root.add(this.muzzleSocket);

    this.ejectSocket = new THREE.Group();
    this.ejectSocket.name = 'eject_socket';
    this.ejectSocket.position.set(0.07, 0.055, -0.12);
    root.add(this.ejectSocket);

    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffcc66, transparent: true, opacity: 0.9 }),
    );
    flash.position.set(0, 0, 0);
    flash.visible = false;
    this.muzzleSocket.add(flash);
    this.muzzleFlash = flash;

    const light = new THREE.PointLight(0xff9b42, 0, 1.5);
    light.position.copy(flash.position);
    this.muzzleSocket.add(light);
    this.muzzleLight = light;
  }

  setWeaponVisual(key) {
    while (this.weaponVisual.children.length > 2) {
      this.weaponVisual.remove(this.weaponVisual.children[2]);
    }
    const visual = this.createWeaponModel(key);
    if (visual) this.weaponVisual.add(visual);
  }

  createWeaponModel(key) {
    const asset = this.game.assets.weapons[key];
    if (!asset) return null;
    const visual = asset.scene.clone(true);
    visual.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(visual);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const visualSettings = {
      pistol: { rotation: -Math.PI / 2, axis: 'x' },
      smg: { rotation: Math.PI / 2, axis: 'x' },
      assault_rifle: { rotation: Math.PI / 2, axis: 'x' },
      shotgun: { rotation: Math.PI / 2, axis: 'x' },
      sniper: { rotation: Math.PI / 2, axis: 'x' },
      lmg: { rotation: 0, axis: 'z' },
    }[key];
    const scale = 0.9 / Math.max(size[visualSettings.axis], 0.001);
    const orientation = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(0, visualSettings.rotation, 0),
    );
    const normalized = new THREE.Group();
    normalized.position.copy(center.multiplyScalar(scale).applyQuaternion(orientation).negate());
    normalized.scale.setScalar(scale);
    normalized.quaternion.copy(orientation);
    normalized.add(visual);
    normalized.updateMatrixWorld(true);
    return normalized;
  }

  setCoverMode(active) {
    this.weaponVisual.visible = !active;
    if (active) {
      const weapon = this.createWeaponModel(this.currentKey);
      if (weapon) this.game.player.attachWeapon(weapon);
    } else {
      this.game.player.detachWeapon();
    }
  }

  switchTo(key) {
    if (!this.inventory[key] || this.reloading) return;
    if (this.game.started && this.game.activeModeConfig
      && !this.game.activeModeConfig.weaponKeys.includes(key)) return false;
    this.currentKey = key;
    this.selectedSlot = this.slotKeys.indexOf(key);
    this.setWeaponVisual(key);
    if (this.game.coverMode) {
      const weapon = this.createWeaponModel(key);
      if (weapon) this.game.player.attachWeapon(weapon);
    }
    this.game.ui.updateWeapon(this.currentKey, this.inventory[key]);
    return true;
  }

  cycle(direction) {
    const keys = this.slotKeys.filter((key) => !this.game.started
      || !this.game.activeModeConfig
      || this.game.activeModeConfig.weaponKeys.includes(key));
    if (!keys.length) return;
    const index = keys.indexOf(this.currentKey);
    const next = (index + direction + keys.length) % keys.length;
    this.switchTo(keys[next]);
  }

  setADS(active) {
    if (active && this.game.coverMode) this.game.exitCover(false);
    this.ads = active;
    this.game.controls.ads = active;
  }

  reload() {
    const mode = this.game.activeModeConfig || GAME_MODES[this.game.selectedModeKey];
    if (mode && !mode.weaponKeys.includes(this.currentKey)) return;
    if (!this.weaponVisual || !this.inventory[this.currentKey]) return;
    if (!this.game.started) {
      this.game.weaponTestActive = true;
      this.weaponVisual.visible = true;
      this.game.ui.setLobbyWeaponTest(true);
    }
    const state = this.inventory[this.currentKey];
    if (this.reloading || state.ammo >= state.config.magazineSize || state.reserve <= 0) return;
    this.reloading = true;
    this.reloadEndsAt = performance.now() + state.config.reloadTime * 1000;
    this.game.setNetworkAction?.('reload', state.config.reloadTime * 1000);
    this.game.audio.reload();
    this.game.player?.play('reload', false);
    this.game.ui.showReload();
  }

  update(now, dt = 0) {
    const targetPosition = this.ads ? this.adsPosition : this.basePosition;
    this.weaponVisual.position.lerp(targetPosition, Math.min(1, dt * 14));
    this.weaponVisual.rotation.x = THREE.MathUtils.lerp(
      this.weaponVisual.rotation.x,
      this.reloading ? -0.42 : 0,
      Math.min(1, dt * 12),
    );
    this.weaponVisual.rotation.z = THREE.MathUtils.lerp(
      this.weaponVisual.rotation.z,
      this.reloading ? -0.18 : 0,
      Math.min(1, dt * 12),
    );
    this.recoilKick = THREE.MathUtils.lerp(this.recoilKick, 0, Math.min(1, dt * 16));
    const wallDistance = this.getWallDistance();
    const targetWallPull = wallDistance < 0.72
      ? THREE.MathUtils.clamp((0.72 - wallDistance) * 0.65, 0, 0.42)
      : 0;
    this.wallPull = THREE.MathUtils.lerp(this.wallPull, targetWallPull, Math.min(1, dt * 12));
    this.weaponVisual.position.z += this.recoilKick + this.wallPull;

    if (this.reloading) {
      const duration = this.inventory[this.currentKey].config.reloadTime;
      const elapsed = (performance.now() - (this.reloadEndsAt - duration * 1000)) / (duration * 1000);
      this.reloadProgress = THREE.MathUtils.clamp(elapsed, 0, 1);
      const drop = Math.sin(this.reloadProgress * Math.PI);
      this.weaponVisual.position.y -= drop * 0.15;
      this.weaponVisual.position.x += Math.sin(this.reloadProgress * Math.PI * 2) * 0.04;
    }

    if (this.reloading && now >= this.reloadEndsAt) {
      const state = this.inventory[this.currentKey];
      const needed = state.config.magazineSize - state.ammo;
      const loaded = Math.min(needed, state.reserve);
      state.ammo += loaded;
      state.reserve -= loaded;
      this.reloading = false;
      this.game.ui.hideReload();
      this.game.ui.updateWeapon(this.currentKey, state);
    }
    if (this.muzzleFlash.visible) {
      this.muzzleFlash.visible = false;
      this.muzzleLight.intensity = 0;
    }
    for (let i = this.casings.length - 1; i >= 0; i -= 1) {
      const casing = this.casings[i];
      casing.userData.life -= dt;
      casing.userData.velocity.y -= 9.8 * dt;
      casing.position.addScaledVector(casing.userData.velocity, dt);
      casing.rotation.x += dt * 9;
      casing.rotation.z += dt * 14;
      if (casing.userData.life <= 0) {
        this.game.scene.remove(casing);
        casing.geometry.dispose();
        casing.material.dispose();
        this.casings.splice(i, 1);
      }
    }
  }

  getWallDistance() {
    const origin = this.muzzleSocket.getWorldPosition(new THREE.Vector3());
    const direction = this.game.camera.getWorldDirection(new THREE.Vector3());
    this.raycaster.set(origin, direction);
    this.raycaster.far = 1.2;
    const hit = this.raycaster.intersectObjects(this.game.mapCollisionMeshes, true)[0];
    return hit ? hit.distance : 1.2;
  }

  canFire(now) {
    const state = this.inventory[this.currentKey];
    const interval = 1000 / state.config.fireRate;
    return !this.reloading && state.ammo > 0 && now - this.lastShotAt >= interval;
  }

  fire() {
    const mode = this.game.activeModeConfig || GAME_MODES[this.game.selectedModeKey];
    if (mode?.key === 'fist') {
      if (!this.game.started) {
        this.game.weaponTestActive = true;
        this.game.ui.setLobbyWeaponTest(true);
      }
      this.fireMelee();
      return;
    }
    if (!this.game.started) {
      this.game.weaponTestActive = true;
      this.weaponVisual.visible = true;
      this.game.ui.setLobbyWeaponTest(true);
    }
    const now = performance.now();
    if (!this.canFire(now)) return;
    const state = this.inventory[this.currentKey];
    state.ammo -= 1;
    this.lastShotAt = now;
    this.game.setNetworkAction?.('shoot');
    this.game.player?.play('shoot', false, true);
    this.game.audio.gunshot(this.currentKey);
    this.showMuzzle();
    this.game.triggerCameraShake(0.018 + state.config.recoil * 0.35);
    this.game.ui.updateWeapon(this.currentKey, state);
    this.game.controls.pitch -= state.config.recoil;
    this.game.controls.pitch = Math.max(-1.45, this.game.controls.pitch);
    this.recoilKick = -state.config.recoil * 2.2;

    for (let i = 0; i < state.config.pellets; i += 1) {
      this.fireRay(state.config);
    }
  }

  fireMelee() {
    const mode = this.game.activeModeConfig;
    const now = performance.now();
    if (now - this.lastShotAt < mode.meleeCooldown) return;
    this.lastShotAt = now;
    this.game.setNetworkAction?.('shoot');
    const operator = this.game.player || this.game.lobbyCharacterDisplays?.find(
      (display) => display.definition.key === this.game.selectedCharacterKey,
    )?.character;
    operator?.play('shoot', false, true);
    this.game.triggerCameraShake(0.012);

    const origin = this.game.camera.getWorldPosition(new THREE.Vector3());
    const direction = this.game.camera.getWorldDirection(new THREE.Vector3());
    this.raycaster.set(origin, direction);
    this.raycaster.far = 2.4;
    const hits = this.raycaster.intersectObjects(this.game.raycastTargets, true);
    for (const hit of hits) {
      const entity = hit.object.userData.entity;
      if (!entity) break;
      if (entity === this.game.player) continue;
      entity.takeDamage(mode.meleeDamage);
      this.game.ui.showHitMarker(entity.health <= 0);
      this.game.audio.hit();
      break;
    }
  }

  fireRay(config) {
    const spread = this.ads ? config.spread * config.adsMultiplier : config.spread;
    const direction = new THREE.Vector3(
      (Math.random() - 0.5) * spread,
      (Math.random() - 0.5) * spread,
      -1,
    ).normalize();
    this.game.camera.getWorldQuaternion(this.game.tempQuaternion);
    direction.applyQuaternion(this.game.tempQuaternion);

    const origin = this.game.camera.getWorldPosition(this.game.tempVector);
    this.raycaster.set(origin, direction);
    this.raycaster.far = config.range;

    const hits = this.raycaster.intersectObjects(this.game.raycastTargets, true);
    let hitPoint = origin.clone().add(direction.clone().multiplyScalar(config.range));
    let hitEntity = null;
    let hitDistance = config.range;

    for (const hit of hits) {
      if (hit.distance >= hitDistance) continue;
      hitDistance = hit.distance;
      hitPoint = hit.point.clone();
      hitEntity = hit.object.userData.entity || null;
      if (hitEntity && hitEntity !== this.game.player) {
        const damage = hit.object.userData.hitZone === 'head'
          ? config.headDamage
          : config.bodyDamage;
        hitEntity.takeDamage(damage);
        this.game.ui.showHitMarker(hitEntity.health <= 0);
        this.game.audio.hit();
      }
      break;
    }

    this.game.effects.addTracer(origin, hitPoint);
  }

  fireBot(bot, target) {
    const config = bot.weapon.config;
    const now = performance.now();
    if (now - bot.lastShotAt < 1000 / (config.fireRate * 0.55)) return;
    bot.lastShotAt = now;
    bot.play('shoot', false, true);
    bot.weapon.ammo -= 1;
    if (bot.weapon.ammo <= 0) {
      bot.weapon.ammo = config.magazineSize;
    }

    const origin = bot.root.position.clone().add(new THREE.Vector3(0, 1.4, 0));
    this.game.audio.gunshot(bot.weapon.key, origin);
    const targetPoint = target.root.position.clone().add(new THREE.Vector3(0, 1.05, 0));
    const direction = targetPoint.sub(origin).normalize();
    const spread = config.spread * 0.7;
    direction.x += (Math.random() - 0.5) * spread;
    direction.y += (Math.random() - 0.5) * spread;
    direction.z += (Math.random() - 0.5) * spread;
    direction.normalize();

    const raycaster = new THREE.Raycaster(origin, direction, 0, config.range);
    const hits = raycaster.intersectObjects(this.game.raycastTargets, true);
    let hitPoint = origin.clone().add(direction.clone().multiplyScalar(config.range));
    for (const hit of hits) {
      if (hit.distance > config.range) continue;
      hitPoint = hit.point.clone();
      const entity = hit.object.userData.entity;
      if (entity && entity !== bot) {
        const mode = this.game.activeModeConfig;
        const elapsed = GAME_CONFIG.MATCH_DURATION_MINUTES * 60 - this.game.matchRemaining;
        const protectedWindow = entity === this.game.player
          && mode?.hideWindowSeconds > 0
          && elapsed < mode.hideWindowSeconds;
        const multiplier = protectedWindow ? mode.incomingBulletDamageMultiplier : 1;
        entity.takeDamage(config.damage * 0.004 * multiplier);
        break;
      }
      break;
    }
    this.game.effects.addTracer(origin, hitPoint, 0xffa44a);
  }

  showMuzzle() {
    this.muzzleFlash.visible = true;
    this.muzzleFlash.scale.setScalar(0.8 + Math.random() * 0.7);
    this.muzzleLight.intensity = 4;
    this.spawnCasing();
  }

  spawnCasing() {
    const position = this.ejectSocket.getWorldPosition(new THREE.Vector3());
    const casing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.035, 6),
      new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.35, metalness: 0.65 }),
    );
    casing.position.copy(position);
    casing.userData.life = 1.2;
    casing.userData.velocity = new THREE.Vector3(
      (Math.random() - 0.5) * 0.8,
      1.1 + Math.random() * 0.4,
      0.45 + Math.random() * 0.35,
    );
    this.game.scene.add(casing);
    this.casings.push(casing);
  }
}
