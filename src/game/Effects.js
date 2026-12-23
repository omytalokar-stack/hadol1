import * as THREE from 'three';

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.tracers = [];
  }

  addTracer(start, end, color = 0xffd27d) {
    const geometry = new THREE.BufferGeometry().setFromPoints([start, end]);
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
    });
    const line = new THREE.Line(geometry, material);
    line.userData.life = 0.08;
    this.scene.add(line);
    this.tracers.push(line);
  }

  update(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i -= 1) {
      const tracer = this.tracers[i];
      tracer.userData.life -= dt;
      tracer.material.opacity = Math.max(0, tracer.userData.life / 0.08);
      if (tracer.userData.life <= 0) {
        this.scene.remove(tracer);
        tracer.geometry.dispose();
        tracer.material.dispose();
        this.tracers.splice(i, 1);
      }
    }
  }
}
