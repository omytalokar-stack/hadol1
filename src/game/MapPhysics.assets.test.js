import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { GAME_CONFIG } from '../config.js';
import { Game } from './Game.js';
import { MapPhysics } from './MapPhysics.js';

const mapCases = [
  ['city_scene.glb', 'city'],
  ['sf_street.glb', 'sf_street'],
  ['urban_park.glb', 'urban_park'],
  ['lobby_cockpit.glb', 'lobby'],
];

it('keeps static arena meshes out of the realtime shadow-caster pass', () => {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(10, 10),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
  );
  floor.rotation.x = -Math.PI / 2;
  root.add(floor);
  const game = {
    scene: new THREE.Scene(),
    activeMapBounds: new THREE.Box3(),
    activeMapCenter: new THREE.Vector3(),
    activeMapSize: new THREE.Vector3(),
    mapCollisionMeshes: [],
    mapPhysics: null,
    raycastTargets: [],
    player: null,
  };

  Game.prototype.buildMap.call(game, { scene: root }, { key: 'sf_street' });

  expect(floor.castShadow).toBe(false);
  expect(floor.receiveShadow).toBe(true);
  expect(floor.geometry.boundsTree).toBeTruthy();
  game.mapPhysics.dispose();
});

async function loadMap(fileName, key) {
  globalThis.self ||= globalThis;
  globalThis.createImageBitmap ||= async () => ({ width: 1, height: 1, close() {} });
  const path = fileURLToPath(new URL(`../../public/assets/maps/${fileName}`, import.meta.url));
  const bytes = readFileSync(path);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const gltf = await new Promise((resolve, reject) => {
    new GLTFLoader().parse(buffer, '', resolve, reject);
  });
  const root = gltf.scene;
  const originalBounds = new THREE.Box3().setFromObject(root);
  const originalSize = originalBounds.getSize(new THREE.Vector3());
  const originalCenter = originalBounds.getCenter(new THREE.Vector3());
  if (key === 'city') {
    root.scale.setScalar(GAME_CONFIG.MAP_SCALE);
  } else if (key === 'lobby') {
    root.position.set(4.5, 0, -17);
    root.scale.setScalar(1.1);
  } else {
    const scale = 150 / Math.max(originalSize.x, originalSize.z, 0.001);
    root.scale.setScalar(scale);
    root.position.set(
      -originalCenter.x * scale,
      -originalBounds.min.y * scale,
      -originalCenter.z * scale,
    );
  }
  root.updateMatrixWorld(true);
  return root;
}

describe.each(mapCases)('runtime physics for %s', (fileName, key) => {
  it('finds floor hits and keeps a falling bot above the map', async () => {
    const root = await loadMap(fileName, key);
    if (key === 'urban_park') {
      const doorState = { urbanParkOpenDoorCount: 0 };
      Game.prototype.openUrbanParkDoors.call(doorState, root);
      expect(doorState.urbanParkOpenDoorCount).toBe(2);
      const hinges = [];
      root.traverse((object) => {
        if (object.name.endsWith('-open-hinge')) hinges.push(object.rotation.y);
      });
      expect(hinges).toHaveLength(2);
      expect(hinges.every((rotation) => Math.abs(rotation) > 1)).toBe(true);
    }
    const initialPhysics = new MapPhysics().build(root);
    let sourceMeshCount = 0;
    root.traverse((object) => {
      if (object.isMesh && object.geometry) sourceMeshCount += 1;
    });
    expect(initialPhysics.colliders).toHaveLength(sourceMeshCount);
    expect(initialPhysics.colliders.every(({ mesh }) => mesh.geometry.boundsTree)).toBe(true);
    const groundLevel = initialPhysics.groundReferenceY;
    const center = initialPhysics.bounds.getCenter(new THREE.Vector3());
    const size = initialPhysics.bounds.getSize(new THREE.Vector3());
    const groundGeometry = initialPhysics.createGroundFillGeometry(groundLevel, root);
    const ground = new THREE.Mesh(
      groundGeometry,
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    ground.name = 'arena-ground';
    root.add(ground);
    root.updateMatrixWorld(true);
    const physics = initialPhysics.addGroundPlane(ground, groundLevel);
    expect(physics.bounds.isEmpty()).toBe(false);
    expect(physics.validFloorCells).toBeGreaterThan(0);

    const game = {
      activeMapBounds: initialPhysics.bounds,
      activeMapCenter: center,
      activeMapSize: size,
      entities: [],
      findArenaGround: Game.prototype.findArenaGround,
      isArenaSpawnClear: Game.prototype.isArenaSpawnClear,
      mapPhysics: physics,
      selectedMapIndex: ['city', 'sf_street', 'urban_park'].indexOf(key),
    };
    if (game.selectedMapIndex < 0) game.selectedMapIndex = 0;
    const groundFillMesh = physics.colliders.find(({ mesh }) => mesh.userData.isFallbackGround)?.mesh;
    if (key === 'urban_park') {
      const lowerCell = physics.floorGrid.findIndex((floors) => (
        floors?.some((floor) => floor < groundLevel - 5)
        && !floors.some((floor) => Math.abs(floor - groundLevel) < 0.12)
      ));
      expect(lowerCell).toBeGreaterThanOrEqual(0);
      const lowerSample = physics.floorSamples[lowerCell]
        .find((sample) => sample.y < groundLevel - 5);
      expect(lowerSample).toBeTruthy();
      expect(groundFillMesh).toBeTruthy();
      expect(physics.castFloor(lowerSample.x, lowerSample.z)
        .some((floor) => Math.abs(floor - groundLevel) < 0.12)).toBe(false);
    }
    const spawnCount = key === 'lobby' ? 1 : 16;
    for (let index = 0; index < spawnCount; index += 1) {
      const position = Game.prototype.getArenaSpawn.call(
        game,
        index,
        spawnCount,
        index <= GAME_CONFIG.ALLY_COUNT ? 0 : 1,
        { requireOpenSky: key !== 'lobby' },
      );
      expect(position.x).toBeGreaterThanOrEqual(physics.bounds.min.x);
      expect(position.x).toBeLessThanOrEqual(physics.bounds.max.x);
      expect(position.z).toBeGreaterThanOrEqual(physics.bounds.min.z);
      expect(position.z).toBeLessThanOrEqual(physics.bounds.max.z);
      expect(physics.getFloorY(position.x, position.z, position.y, 0.1)).toBeCloseTo(position.y, 1);
      if (key !== 'lobby') {
        expect(position.y).toBeGreaterThanOrEqual(physics.groundReferenceY - 2.5);
        expect(position.y).toBeLessThanOrEqual(physics.groundReferenceY + 1.1);
      }
      expect(physics.isCapsuleClear(position, GAME_CONFIG.PLAYER_RADIUS, GAME_CONFIG.PLAYER_HEIGHT)).toBe(true);
      if (key !== 'lobby') {
        expect(physics.isCapsuleClear(
          position,
          index === 0 ? 2 : 1,
          GAME_CONFIG.PLAYER_HEIGHT,
        )).toBe(true);
        expect(physics.getCeilingDistance(
          position,
          GAME_CONFIG.PLAYER_HEIGHT,
          GAME_CONFIG.PLAYER_RADIUS,
          index === 0 ? 30 : 2.4,
          true,
        )).toBeNull();
      }
      for (const entity of game.entities) {
        expect(Math.hypot(
          position.x - entity.root.position.x,
          position.z - entity.root.position.z,
        )).toBeGreaterThanOrEqual(2.2);
      }
      game.entities.push({ root: { position } });
    }

    const spawn = physics.findNearestFloor(center.x, center.z, physics.groundReferenceY);
    expect(spawn).toBeInstanceOf(THREE.Vector3);
    const sampledFloor = physics.getFloorY(spawn.x, spawn.z, spawn.y, 0.1);
    expect(sampledFloor).not.toBeNull();
    const centerFloor = physics.getFloorY(center.x, center.z, groundLevel + 0.42, 0.42);
    expect(centerFloor).not.toBeNull();
    expect(centerFloor).toBeGreaterThanOrEqual(groundLevel - 0.05);
    expect(centerFloor).toBeLessThanOrEqual(groundLevel + 1.1);
    const buriedPosition = new THREE.Vector3(center.x, physics.bounds.min.y - 20, center.z);
    expect(physics.recoverIfInvalid(buriedPosition, GAME_CONFIG.PLAYER_RADIUS)).toBe(true);
    expect(buriedPosition.y).toBeGreaterThan(physics.bounds.min.y - 10);

    const bot = {
      root: { position: spawn.clone() },
      velocityY: -10,
      onGround: false,
      moveAmount: 0,
    };
    Game.prototype.moveEntity.call({ mapPhysics: physics }, bot, new THREE.Vector3(), 1);
    expect(bot.root.position.y).toBeGreaterThanOrEqual(sampledFloor - 0.1);

    let wallProbes = 0;
    const vertexA = new THREE.Vector3();
    const vertexB = new THREE.Vector3();
    const vertexC = new THREE.Vector3();
    const wallNormal = new THREE.Vector3();
    wallSearch: for (const { mesh } of physics.colliders) {
      const positions = mesh.geometry.attributes.position;
      const indices = mesh.geometry.index;
      const triangleCount = indices ? indices.count / 3 : positions.count / 3;
      const stride = Math.max(1, Math.floor(triangleCount / 500));
      for (let triangle = 0; triangle < triangleCount; triangle += stride) {
        const indexA = indices ? indices.getX(triangle * 3) : triangle * 3;
        const indexB = indices ? indices.getX(triangle * 3 + 1) : triangle * 3 + 1;
        const indexC = indices ? indices.getX(triangle * 3 + 2) : triangle * 3 + 2;
        vertexA.fromBufferAttribute(positions, indexA).applyMatrix4(mesh.matrixWorld);
        vertexB.fromBufferAttribute(positions, indexB).applyMatrix4(mesh.matrixWorld);
        vertexC.fromBufferAttribute(positions, indexC).applyMatrix4(mesh.matrixWorld);
        wallNormal.subVectors(vertexB, vertexA)
          .cross(new THREE.Vector3().subVectors(vertexC, vertexA))
          .normalize();
        if (Math.abs(wallNormal.y) > 0.25 || vertexA.distanceTo(vertexB) * vertexB.distanceTo(vertexC) < 0.05) continue;

        const surfacePoint = vertexA.clone().add(vertexB).add(vertexC).multiplyScalar(1 / 3);
        const floor = physics.getFloorY(surfacePoint.x, surfacePoint.z, surfacePoint.y, 0.1);
        if (floor === null || surfacePoint.y - floor < 0.1 || surfacePoint.y - floor > 1.65) continue;
        const horizontalNormal = wallNormal.clone().setY(0).normalize();
        const start = surfacePoint.clone().addScaledVector(horizontalNormal, 1.5);
        start.y = floor;
        const result = physics.resolveMovement(
          start,
          horizontalNormal.clone().multiplyScalar(-3),
          {
            radius: GAME_CONFIG.PLAYER_RADIUS,
            height: GAME_CONFIG.PLAYER_HEIGHT,
            grounded: true,
          },
        );
        expect(result.blocked).toBe(true);
        expect(result.position.clone().sub(surfacePoint).dot(horizontalNormal)).toBeGreaterThan(-0.05);
        wallProbes += 1;
        if (wallProbes >= 8) break wallSearch;
      }
    }
    expect(wallProbes).toBeGreaterThanOrEqual(8);

    const probeRoot = new THREE.Group();
    probeRoot.add(root);
    const wallX = physics.bounds.max.x + 5;
    const probeWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 2.2, 3),
      new THREE.MeshBasicMaterial(),
    );
    probeWall.position.set(wallX, spawn.y + 1.1, spawn.z);
    probeRoot.add(probeWall);
    const probePhysics = new MapPhysics().build(probeRoot);
    const wallProbe = probePhysics.resolveMovement(
      new THREE.Vector3(wallX - 1, spawn.y, spawn.z),
      new THREE.Vector3(3, 0, 0),
      {
        radius: GAME_CONFIG.PLAYER_RADIUS,
        height: GAME_CONFIG.PLAYER_HEIGHT,
        grounded: true,
      },
    );
    expect(wallProbe.blocked).toBe(true);
    expect(wallProbe.position.x).toBeLessThan(wallX - GAME_CONFIG.PLAYER_RADIUS);
  }, 30000);
});
