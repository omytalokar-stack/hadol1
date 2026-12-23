import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

const LINE_OF_SIGHT_CACHE_MS = 180;

export class BotAI {
  constructor(game, bot) {
    this.game = game;
    this.bot = bot;
    this.target = null;
    this.wanderAngle = Math.random() * Math.PI * 2;
    this.repathAt = 0;
    this.strafeDirection = Math.random() > 0.5 ? 1 : -1;
    this.lineOfSightTarget = null;
    this.lineOfSightNextCheck = 0;
    this.lineOfSightVisible = false;
    this.lineOfSightRaycaster = new THREE.Raycaster();
    this.lineOfSightBounds = new THREE.Box3();
  }

  update(dt, now) {
    if (this.bot.dead) return;
    this.bot.footstepTimer -= dt;
    this.target = this.findTarget();
    if (this.target) {
      this.engage(dt, now);
    } else {
      this.wander(dt);
    }
    if (this.bot.moveAmount > 0.1 && this.bot.footstepTimer <= 0) {
      const position = this.bot.root.position;
      if (position.distanceToSquared(this.game.camera.position) <= 28 ** 2) {
        const occluded = this.game.isOccludedFromPlayer(position);
        this.game.audio.footstep(this.game.getSurfaceAt(position), position, occluded);
      }
      this.bot.footstepTimer = 0.48;
    }
  }

  findTarget() {
    let nearest = null;
    let nearestDistance = 80;
    for (const entity of this.game.entities) {
      if (entity.dead || entity.team === this.bot.team) continue;
      const distance = entity.root.position.distanceTo(this.bot.root.position);
      if (distance < nearestDistance) {
        nearest = entity;
        nearestDistance = distance;
      }
    }
    return nearest;
  }

  engage(dt, now) {
    const from = this.bot.root.position;
    const to = this.target.root.position;
    const distance = from.distanceTo(to);
    const direction = to.clone().sub(from);
    direction.y = 0;
    direction.normalize();
    const desiredYaw = Math.atan2(direction.x, direction.z);
    this.bot.root.rotation.y = THREE.MathUtils.lerp(
      this.bot.root.rotation.y,
      desiredYaw,
      Math.min(1, dt * 6),
    );

    const move = direction.clone();
    if (distance > 22) {
      this.move(move.multiplyScalar(dt * 4.2), dt);
    } else if (distance < 11) {
      this.move(move.multiplyScalar(-dt * 2.8), dt);
    } else {
      const strafe = new THREE.Vector3(-direction.z, 0, direction.x).multiplyScalar(this.strafeDirection);
      this.move(strafe.multiplyScalar(dt * 2.2), dt);
    }

    if (distance < 78 && this.hasLineOfSight(this.target, now)) {
      this.bot.playCombat(this.bot.moveAmount > 0.1, true);
      if (distance < 55) this.game.weaponSystem.fireBot(this.bot, this.target);
    } else {
      this.bot.play(this.bot.moveAmount > 0.1 ? 'run' : 'idle', true);
    }
  }

  wander(dt) {
    if (performance.now() > this.repathAt) {
      this.wanderAngle += (Math.random() - 0.5) * 2.2;
      this.repathAt = performance.now() + 1800 + Math.random() * 2200;
    }
    const direction = new THREE.Vector3(Math.sin(this.wanderAngle), 0, Math.cos(this.wanderAngle));
    this.bot.root.rotation.y = THREE.MathUtils.lerp(
      this.bot.root.rotation.y,
      Math.atan2(direction.x, direction.z),
      Math.min(1, dt * 3),
    );
    this.move(direction.multiplyScalar(dt * 2.8), dt);
    this.bot.play(this.bot.moveAmount > 0.1 ? 'walk' : 'idle', true);
  }

  move(delta, dt) {
    const result = this.game.moveEntity(this.bot, delta, dt);
    if (result.blocked && this.bot.moveAmount < 0.02) {
      this.wanderAngle += Math.PI * (0.5 + Math.random());
    }
  }

  hasLineOfSight(target, now = performance.now()) {
    if (target === this.lineOfSightTarget && now < this.lineOfSightNextCheck) {
      return this.lineOfSightVisible;
    }

    this.lineOfSightTarget = target;
    this.lineOfSightNextCheck = now + LINE_OF_SIGHT_CACHE_MS;
    const origin = this.bot.root.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    const end = target.root.position.clone().add(new THREE.Vector3(0, 1.1, 0));
    const direction = end.clone().sub(origin);
    const distance = direction.length();
    direction.normalize();
    this.lineOfSightRaycaster.set(origin, direction);
    this.lineOfSightRaycaster.near = 0;
    this.lineOfSightRaycaster.far = distance;
    this.lineOfSightBounds.setFromPoints([origin, end]).expandByScalar(0.1);
    const candidates = this.game.mapPhysics.candidateMeshes(this.lineOfSightBounds);
    const hits = this.lineOfSightRaycaster.intersectObjects(candidates, false);
    this.lineOfSightVisible = hits.length === 0 || hits[0].distance > distance - 1;
    return this.lineOfSightVisible;
  }
}
