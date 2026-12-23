import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MapPhysics } from './MapPhysics.js';

function createTestPhysics() {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 24),
    new THREE.MeshBasicMaterial(),
  );
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);

  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 4, 8),
    new THREE.MeshBasicMaterial(),
  );
  wall.position.set(2, 2, 0);
  root.add(wall);

  return new MapPhysics({ cellSize: 1.5 }).build(root);
}

describe('MapPhysics', () => {
  it('samples upward-facing floors and stops a swept player capsule at a wall', () => {
    const physics = createTestPhysics();
    expect(physics.getFloorY(0, 0, 1)).toBeCloseTo(0);
    const firstSpawn = physics.findNearestFloor(0, 0, 0);
    const separatedSpawn = physics.findNearestFloor(0, 0, 0, {
      avoid: [firstSpawn],
      minDistance: 2,
    });
    expect(separatedSpawn).not.toBeNull();
    expect(Math.hypot(firstSpawn.x - separatedSpawn.x, firstSpawn.z - separatedSpawn.z)).toBeGreaterThanOrEqual(2);

    const result = physics.resolveMovement(
      new THREE.Vector3(-2, 0, 0),
      new THREE.Vector3(5, 0, 0),
      { grounded: true },
    );
    expect(result.blocked).toBe(true);
    expect(result.position.x).toBeLessThan(1.6);
    expect(result.position.y).toBeCloseTo(0);
  });

  it('slides along walls and recovers an entity that has fallen below the map', () => {
    const physics = createTestPhysics();
    const slide = physics.resolveMovement(
      new THREE.Vector3(-2, 0, 2.2),
      new THREE.Vector3(5, 0, -1.5),
      { grounded: true },
    );
    expect(slide.position.x).toBeLessThan(1.6);
    expect(slide.position.z).toBeLessThan(2.2);

    const fallen = physics.resolveMovement(
      new THREE.Vector3(0, -20, 0),
      new THREE.Vector3(0, 0, 0),
    );
    expect(fallen.recovered).toBe(true);
    expect(fallen.position.y).toBeCloseTo(0);
  });

  it('recovers a player promptly after dropping slightly below the ground layer', () => {
    const physics = createTestPhysics();
    const fallen = new THREE.Vector3(0, -0.8, 0);

    expect(physics.recoverIfInvalid(fallen, 0.42)).toBe(true);
    expect(fallen.y).toBeCloseTo(0);
  });

  it('blocks capsule corners at wall ends and recovers small floor penetrations', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 4), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1.5, 2);
    root.add(wall);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const corner = physics.sweepHorizontal(
      new THREE.Vector3(-1, 0, -0.35),
      new THREE.Vector3(2, 0, 0),
      0.42,
      1.7,
    );
    expect(corner.blocked).toBe(true);
    expect(corner.position.x).toBeLessThan(0);

    const penetration = physics.resolveMovement(
      new THREE.Vector3(0, -0.2, 0),
      new THREE.Vector3(0, -0.2, 0),
    );
    expect(penetration.position.y).toBeCloseTo(0);
    expect(penetration.onGround).toBe(true);

    const escape = createTestPhysics().sweepHorizontal(
      new THREE.Vector3(1.55, 0, 0),
      new THREE.Vector3(-1, 0, 0),
      0.42,
      1.7,
    );
    expect(escape.position.x).toBeLessThan(0.7);
  });

  it('stops at thin walls before perimeter probes enter the collider', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2, 4), new THREE.MeshBasicMaterial());
    wall.position.y = 1;
    root.add(wall);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const result = physics.sweepHorizontal(
      new THREE.Vector3(-0.46, 0, 0),
      new THREE.Vector3(0.18, 0, 0),
      0.42,
      1.7,
    );
    expect(result.blocked).toBe(true);
    expect(result.position.x).toBeLessThan(-0.42);
  });

  it('prevents a speed-mode-sized movement sweep from tunneling through a thin wall', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3, 8), new THREE.MeshBasicMaterial());
    wall.position.y = 1.5;
    root.add(wall);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const result = physics.resolveMovement(
      new THREE.Vector3(-3, 0, 0),
      new THREE.Vector3(6, 0, 0),
      { grounded: true },
    );

    expect(result.blocked).toBe(true);
    expect(result.position.x).toBeLessThan(-0.42);
  });

  it('collides with waist-high props even when sprinting through a narrow gap', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    for (const x of [-0.93, 0.93]) {
      const prop = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.28, 1.05), new THREE.MeshBasicMaterial());
      prop.position.set(x, 1.2, -7.25);
      root.add(prop);
    }
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const result = physics.resolveMovement(
      new THREE.Vector3(0, 0, -4.5),
      new THREE.Vector3(0, 0, -4),
      { grounded: true },
    );

    expect(result.blocked).toBe(true);
    expect(result.position.z).toBeGreaterThan(-6.35);
  });

  it('lands on horizontal floors whose triangle winding faces downward', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial());
    floor.rotation.x = Math.PI / 2;
    root.add(floor);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const result = physics.resolveMovement(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, -1.2, 0),
      { grounded: false, velocityY: -8 },
    );
    expect(result.position.y).toBeCloseTo(0);
    expect(result.onGround).toBe(true);
  });

  it('does not treat the underside of a thick slab as a walkable floor', () => {
    const root = new THREE.Group();
    const underside = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial());
    underside.rotation.x = Math.PI / 2;
    root.add(underside);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshBasicMaterial());
    top.rotation.x = -Math.PI / 2;
    top.position.y = 1;
    root.add(top);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    expect(physics.castFloor(0, 0)).not.toContain(0);
    expect(physics.castFloor(0, 0)).toContain(1);
  });

  it('recovers below a local floor without treating higher fallback ground as a ceiling', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 24), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    root.updateMatrixWorld(true);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);
    const fallback = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 24),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    fallback.rotation.x = -Math.PI / 2;
    fallback.position.y = 10;
    fallback.name = 'arena-ground';
    root.add(fallback);
    root.updateMatrixWorld(true);
    physics.addGroundPlane(fallback, 10);

    const grounded = new THREE.Vector3(0, 0, 0);
    expect(physics.recoverIfInvalid(grounded, 0.42)).toBe(false);
    expect(physics.getCeilingDistance(grounded, 1.7, 0.42, 20)).toBeNull();
    const jump = physics.resolveMovement(
      grounded,
      new THREE.Vector3(0, 6, 0),
      { grounded: false, velocityY: 10 },
    );
    expect(jump.position.y).toBeCloseTo(6);

    const fallen = new THREE.Vector3(0, -3, 0);
    expect(physics.recoverIfInvalid(fallen, 0.42)).toBe(true);
    expect(fallen.y).toBeCloseTo(0);
  });

  it('steps onto low surfaces and clamps upward movement at ceilings', () => {
    const root = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial());
    floor.rotation.x = -Math.PI / 2;
    root.add(floor);
    const step = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 2), new THREE.MeshBasicMaterial());
    step.position.set(0, 0.15, 0);
    root.add(step);
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 2), new THREE.MeshBasicMaterial());
    ceiling.position.set(4, 2.2, 0);
    root.add(ceiling);
    const physics = new MapPhysics({ cellSize: 1.5 }).build(root);

    const stepped = physics.resolveMovement(
      new THREE.Vector3(-0.9, 0, 0),
      new THREE.Vector3(0.9, 0, 0),
      { grounded: true },
    );
    expect(stepped.position.y).toBeCloseTo(0.3);

    const jump = physics.resolveMovement(
      new THREE.Vector3(4, 0, 0),
      new THREE.Vector3(0, 0.8, 0),
      { grounded: false, velocityY: 8 },
    );
    expect(jump.position.y).toBeLessThan(0.6);
    expect(jump.velocityY).toBe(0);
  });
});
