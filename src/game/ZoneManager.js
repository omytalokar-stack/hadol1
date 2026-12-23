import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

export class ZoneManager {
  constructor(game) {
    this.game = game;
    this.radius = GAME_CONFIG.ZONE_START_RADIUS;
    this.center = new THREE.Vector2(0, 0);
    this.phase = 0;
    this.phaseElapsed = 0;
    this.damageElapsed = 0;
    this.matchSeconds = GAME_CONFIG.MATCH_DURATION_MINUTES * 60;
    this.phaseCount = Math.max(2, Math.ceil(this.matchSeconds / GAME_CONFIG.ZONE_SHRINK_INTERVAL_SECONDS));
    this.currentTarget = GAME_CONFIG.ZONE_START_RADIUS;
    this.previousTarget = GAME_CONFIG.ZONE_START_RADIUS;
    this.createVisual();
  }

  createVisual() {
    const points = [];
    for (let i = 0; i <= 128; i += 1) {
      const angle = (i / 128) * Math.PI * 2;
      points.push(new THREE.Vector3(Math.cos(angle), 0.08, Math.sin(angle)));
    }
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 });
    this.ring = new THREE.Line(geometry, material);
    this.game.scene.add(this.ring);

    const wallGeometry = new THREE.CylinderGeometry(1, 1, 18, 128, 1, true);
    const wallMaterial = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.07,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.wall = new THREE.Mesh(wallGeometry, wallMaterial);
    this.wall.position.y = 9;
    this.game.scene.add(this.wall);
    this.updateVisual();
  }

  getRadiusAtPhase(phase) {
    const t = THREE.MathUtils.clamp(phase / (this.phaseCount - 1), 0, 1);
    return THREE.MathUtils.lerp(
      GAME_CONFIG.ZONE_START_RADIUS,
      GAME_CONFIG.ZONE_FINAL_RADIUS,
      t * t * (3 - 2 * t),
    );
  }

  update(dt, entities) {
    this.phaseElapsed += dt;
    const duration = GAME_CONFIG.ZONE_SHRINK_INTERVAL_SECONDS;
    const phaseProgress = THREE.MathUtils.clamp(this.phaseElapsed / duration, 0, 1);
    this.previousTarget = this.getRadiusAtPhase(this.phase);
    this.currentTarget = this.getRadiusAtPhase(this.phase + 1);
    this.radius = THREE.MathUtils.lerp(this.previousTarget, this.currentTarget, phaseProgress);
    if (this.phaseElapsed >= duration && this.phase < this.phaseCount - 1) {
      this.phase += 1;
      this.phaseElapsed -= duration;
    }
    this.updateVisual();

    this.damageElapsed += dt;
    if (this.damageElapsed >= GAME_CONFIG.ZONE_DAMAGE_INTERVAL_SECONDS) {
      this.damageElapsed = 0;
      for (const entity of entities) {
        if (entity.dead) continue;
        const dx = entity.root.position.x - this.center.x;
        const dz = entity.root.position.z - this.center.y;
        if (Math.hypot(dx, dz) > this.radius) {
          entity.takeDamage(GAME_CONFIG.ZONE_DAMAGE_PER_SECOND, true);
          if (entity === this.game.player) {
            this.game.ui.showZoneWarning();
            this.game.audio.zone();
          }
        }
      }
    }
  }

  updateVisual() {
    this.ring.scale.setScalar(this.radius);
    this.wall.scale.set(this.radius, 1, this.radius);
  }

  isOutside(entity) {
    const dx = entity.root.position.x - this.center.x;
    const dz = entity.root.position.z - this.center.y;
    return Math.hypot(dx, dz) > this.radius;
  }
}
