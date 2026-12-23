import * as THREE from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';

const COLLISION_MATERIAL = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const RECOVERY_FLOOR_BELOW_TOLERANCE = 2.5;
const RECOVERY_FLOOR_ABOVE_TOLERANCE = 1.1;
const LOCAL_FLOOR_RECOVERY_DISTANCE = 0.65;
const FLOOR_THICKNESS_EPSILON = 2;

function createCollisionMesh(source) {
  const { geometry } = source;
  if (!geometry.boundsTree && geometry.attributes.position?.count) {
    geometry.boundsTree = new MeshBVH(geometry);
  }
  const collider = new THREE.Mesh(geometry, COLLISION_MATERIAL);
  collider.raycast = acceleratedRaycast;
  collider.name = source.name;
  collider.matrixAutoUpdate = false;
  collider.matrix.copy(source.matrixWorld);
  collider.matrixWorld.copy(source.matrixWorld);
  return collider;
}

export class MapPhysics {
  constructor({ cellSize = 4.5, maxGridCells = 10000 } = {}) {
    this.cellSize = cellSize;
    this.maxGridCells = maxGridCells;
    this.bounds = new THREE.Box3();
    this.gridSize = new THREE.Vector2();
    this.buckets = new Map();
    this.globalMeshes = [];
    this.colliders = [];
    this.floorGrid = [];
    this.floorSamples = [];
    this.raycaster = new THREE.Raycaster();
    this.normalMatrix = new THREE.Matrix3();
    this.tempBox = new THREE.Box3();
    this.tempVector = new THREE.Vector3();
    this.tempVector2 = new THREE.Vector3();
    this.tempNormal = new THREE.Vector3();
    this.fullSweepOffsets = [-1, -0.5, 0, 0.5, 1];
    this.clearanceSamples = Array.from({ length: 16 }, (_, index) => {
      const angle = (index / 16) * Math.PI * 2;
      return [Math.cos(angle), Math.sin(angle)];
    });
    this.validFloorCells = 0;
    this.groundReferenceY = 0;
  }

  build(rootOrMeshes, { include = () => true } = {}) {
    const sources = [];
    const roots = Array.isArray(rootOrMeshes) ? rootOrMeshes : [rootOrMeshes];
    for (const root of roots) {
      root.updateMatrixWorld(true);
      root.traverse((object) => {
        if (object.isMesh && object.geometry && include(object)) sources.push(object);
      });
    }

    this.dispose();
    this.bounds.makeEmpty();
    for (const source of sources) {
      const geometry = source.geometry;
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const collider = createCollisionMesh(source);
      const box = geometry.boundingBox.clone().applyMatrix4(source.matrixWorld);
      if (!Number.isFinite(box.min.x) || !Number.isFinite(box.max.x)) continue;
      this.bounds.union(box);
      this.colliders.push({ mesh: collider, box });
    }

    if (this.colliders.length === 0 || this.bounds.isEmpty()) {
      throw new Error('Physics map has no static collision geometry.');
    }

    this.buildSpatialGrid();
    this.buildFloorGrid();
    if (this.validFloorCells === 0) {
      throw new Error('Physics map has no upward-facing floor surfaces.');
    }
    this.groundReferenceY = this.estimateGroundReference();
    return this;
  }

  createGroundFillGeometry(groundY, root) {
    if (!Number.isFinite(groundY) || !root) {
      throw new Error('A finite ground height and transformed map root are required.');
    }

    const positions = [];
    const indices = [];
    const worldPoint = new THREE.Vector3();
    for (let x = 0; x < this.gridSize.x; x += 1) {
      const minX = this.bounds.min.x + x * this.cellSize;
      const maxX = Math.min(this.bounds.min.x + (x + 1) * this.cellSize, this.bounds.max.x);
      for (let z = 0; z < this.gridSize.y; z += 1) {
        const floors = this.floorGrid[this.gridIndex(x, z)] || [];
        if (floors.some((floor) => floor < groundY - 0.5)) continue;
        const minZ = this.bounds.min.z + z * this.cellSize;
        const maxZ = Math.min(this.bounds.min.z + (z + 1) * this.cellSize, this.bounds.max.z);
        const base = positions.length / 3;
        for (const [worldX, worldZ] of [
          [minX, minZ],
          [maxX, minZ],
          [maxX, maxZ],
          [minX, maxZ],
        ]) {
          worldPoint.set(worldX, groundY, worldZ);
          root.worldToLocal(worldPoint);
          positions.push(worldPoint.x, worldPoint.y, worldPoint.z);
        }
        indices.push(base, base + 3, base + 2, base, base + 2, base + 1);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    if (indices.length) geometry.setIndex(indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    return geometry;
  }

  addGroundPlane(source, groundY = this.groundReferenceY) {
    if (!source?.isMesh || !source.geometry || !Number.isFinite(groundY)) {
      throw new Error('A ground plane mesh and finite floor height are required.');
    }

    source.updateWorldMatrix(true, false);
    if (!source.geometry.boundingBox) source.geometry.computeBoundingBox();
    const collider = createCollisionMesh(source);
    collider.userData.isFallbackGround = true;
    this.colliders.push({
      mesh: collider,
      box: source.geometry.boundingBox.clone().applyMatrix4(source.matrixWorld),
    });
    this.globalMeshes.push(collider);

    for (let x = 0; x < this.gridSize.x; x += 1) {
      for (let z = 0; z < this.gridSize.y; z += 1) {
        const index = this.gridIndex(x, z);
        const floors = this.floorGrid[index] || [];
        if (floors.some((floor) => Math.abs(floor - groundY) < 0.12)
          || floors.some((floor) => floor < groundY - 0.5)) continue;
        const samples = this.floorSamples[index] || [];
        const entries = floors.map((floor, sampleIndex) => ({
          floor,
          sample: samples[sampleIndex],
        }));
        entries.push({
          floor: groundY,
          sample: {
            x: this.bounds.min.x + (x + 0.5) * this.cellSize,
            y: groundY,
            z: this.bounds.min.z + (z + 0.5) * this.cellSize,
          },
        });
        entries.sort((a, b) => b.floor - a.floor);
        this.floorGrid[index] = entries.map((entry) => entry.floor);
        this.floorSamples[index] = entries.map((entry) => entry.sample);
        if (!floors.length) this.validFloorCells += 1;
      }
    }
    this.groundReferenceY = groundY;
    return this;
  }

  dispose() {
    this.buckets.clear();
    this.globalMeshes.length = 0;
    this.colliders.length = 0;
    this.floorGrid.length = 0;
    this.floorSamples.length = 0;
    this.validFloorCells = 0;
    this.groundReferenceY = 0;
  }

  buildSpatialGrid() {
    const width = Math.max(1, this.bounds.max.x - this.bounds.min.x);
    const depth = Math.max(1, this.bounds.max.z - this.bounds.min.z);
    this.cellSize = Math.max(this.cellSize, Math.sqrt((width * depth) / this.maxGridCells));
    this.gridSize.set(
      Math.max(1, Math.ceil(width / this.cellSize)),
      Math.max(1, Math.ceil(depth / this.cellSize)),
    );
    this.floorGrid = new Array(this.gridSize.x * this.gridSize.y);
    this.floorSamples = new Array(this.gridSize.x * this.gridSize.y);

    const globalThreshold = Math.max(80, this.floorGrid.length * 0.3);
    for (const collider of this.colliders) {
      const range = this.cellRange(collider.box);
      const count = (range.maxX - range.minX + 1) * (range.maxZ - range.minZ + 1);
      if (count > globalThreshold) {
        this.globalMeshes.push(collider.mesh);
        continue;
      }
      for (let x = range.minX; x <= range.maxX; x += 1) {
        for (let z = range.minZ; z <= range.maxZ; z += 1) {
          const index = this.gridIndex(x, z);
          let bucket = this.buckets.get(index);
          if (!bucket) {
            bucket = [];
            this.buckets.set(index, bucket);
          }
          bucket.push(collider.mesh);
        }
      }
    }
  }

  buildFloorGrid() {
    const above = this.bounds.max.y + Math.max(1, this.bounds.getSize(this.tempVector).y * 0.02);
    const below = this.bounds.min.y - 0.1;
    for (let x = 0; x < this.gridSize.x; x += 1) {
      for (let z = 0; z < this.gridSize.y; z += 1) {
        const centerX = this.bounds.min.x + (x + 0.5) * this.cellSize;
        const centerZ = this.bounds.min.z + (z + 0.5) * this.cellSize;
        const offsets = [
          [0, 0],
          [this.cellSize * 0.28, 0],
          [-this.cellSize * 0.28, 0],
          [0, this.cellSize * 0.28],
          [0, -this.cellSize * 0.28],
        ];
        const samples = [];
        for (const [offsetX, offsetZ] of offsets) {
          const sampleX = centerX + offsetX;
          const sampleZ = centerZ + offsetZ;
          for (const y of this.castFloor(sampleX, sampleZ, above, below)) {
            samples.push({ x: sampleX, y, z: sampleZ });
          }
        }

        const unique = [];
        const uniqueSamples = [];
        for (const sample of samples.sort((a, b) => b.y - a.y)) {
          if (!unique.some((existing) => Math.abs(existing - sample.y) < 0.12)) {
            unique.push(sample.y);
            uniqueSamples.push(sample);
          }
        }
        const index = this.gridIndex(x, z);
        this.floorGrid[index] = unique;
        this.floorSamples[index] = uniqueSamples;
        if (unique.length) this.validFloorCells += 1;
      }
    }
  }

  estimateGroundReference() {
    const lowestFloors = this.floorGrid
      .filter((floors) => floors?.length)
      .map((floors) => floors[floors.length - 1]);
    if (!lowestFloors.length) return this.bounds.min.y;
    const bins = new Map();
    for (const floor of lowestFloors) {
      const bin = Math.round(floor / 2) * 2;
      const values = bins.get(bin) || [];
      values.push(floor);
      bins.set(bin, values);
    }
    const selected = [...bins.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0] - b[0])[0][1];
    return selected.reduce((sum, floor) => sum + floor, 0) / selected.length;
  }

  cellRange(box) {
    const minX = Math.floor((box.min.x - this.bounds.min.x) / this.cellSize);
    const maxX = Math.floor((box.max.x - this.bounds.min.x) / this.cellSize);
    const minZ = Math.floor((box.min.z - this.bounds.min.z) / this.cellSize);
    const maxZ = Math.floor((box.max.z - this.bounds.min.z) / this.cellSize);
    return {
      minX: THREE.MathUtils.clamp(minX, 0, this.gridSize.x - 1),
      maxX: THREE.MathUtils.clamp(maxX, 0, this.gridSize.x - 1),
      minZ: THREE.MathUtils.clamp(minZ, 0, this.gridSize.y - 1),
      maxZ: THREE.MathUtils.clamp(maxZ, 0, this.gridSize.y - 1),
    };
  }

  gridIndex(x, z) {
    return z * this.gridSize.x + x;
  }

  indexAt(x, z) {
    const cellX = THREE.MathUtils.clamp(
      Math.floor((x - this.bounds.min.x) / this.cellSize),
      0,
      this.gridSize.x - 1,
    );
    const cellZ = THREE.MathUtils.clamp(
      Math.floor((z - this.bounds.min.z) / this.cellSize),
      0,
      this.gridSize.y - 1,
    );
    return this.gridIndex(cellX, cellZ);
  }

  candidateMeshes(box) {
    const range = this.cellRange(box);
    const meshes = new Set(this.globalMeshes);
    for (let x = range.minX; x <= range.maxX; x += 1) {
      for (let z = range.minZ; z <= range.maxZ; z += 1) {
        for (const mesh of this.buckets.get(this.gridIndex(x, z)) || []) meshes.add(mesh);
      }
    }
    return [...meshes];
  }

  castFloor(x, z, above = this.bounds.max.y + 1, below = this.bounds.min.y - 1) {
    if (!this.colliders.length) return [];
    const origin = this.tempVector.set(x, above, z);
    this.raycaster.set(origin, this.tempVector2.set(0, -1, 0));
    this.raycaster.near = 0;
    this.raycaster.far = Math.max(0, above - below);
    this.tempBox.min.set(x - 0.01, below, z - 0.01);
    this.tempBox.max.set(x + 0.01, above, z + 0.01);
    const hits = this.raycaster.intersectObjects(this.candidateMeshes(this.tempBox), false);
    const upwardFloors = [];
    const reversedFloors = [];
    for (const hit of hits) {
      if (!hit.face) continue;
      if (this.shouldIgnoreFallbackGround(hit.object, x, z)) continue;
      this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
      const normal = hit.face.normal.clone().applyMatrix3(this.normalMatrix).normalize();
      if (normal.y > 0.55) upwardFloors.push(hit.point.y);
      else if (normal.y < -0.55) reversedFloors.push(hit.point.y);
    }
    return [
      ...upwardFloors,
      ...reversedFloors.filter((floor) => !upwardFloors.some(
        (upwardFloor) => upwardFloor > floor + 0.05
          && upwardFloor - floor <= FLOOR_THICKNESS_EPSILON,
      )),
    ];
  }

  getFloorY(x, z, referenceY = Infinity, stepHeight = 0.42) {
    return this.getFloorSample(x, z, referenceY, stepHeight)?.y ?? null;
  }

  shouldIgnoreFallbackGround(mesh, x, z) {
    if (!mesh.userData.isFallbackGround) return false;
    const localFloors = this.floorGrid[this.indexAt(x, z)] || [];
    return localFloors.some((floor) => floor < this.groundReferenceY - 0.5);
  }

  getFloorSample(x, z, referenceY = Infinity, stepHeight = 0.42) {
    const exact = this.castFloor(x, z);
    const floor = this.chooseFloor(exact, referenceY, stepHeight);
    if (floor !== null) return { x, y: floor, z };

    const index = this.indexAt(x, z);
    const cellX = index % this.gridSize.x;
    const cellZ = Math.floor(index / this.gridSize.x);
    let nearest = null;
    let nearestDistance = Infinity;
    for (let radius = 0; radius <= 2; radius += 1) {
      for (let xOffset = -radius; xOffset <= radius; xOffset += 1) {
        for (let zOffset = -radius; zOffset <= radius; zOffset += 1) {
          const gridX = cellX + xOffset;
          const gridZ = cellZ + zOffset;
          if (gridX < 0 || gridX >= this.gridSize.x || gridZ < 0 || gridZ >= this.gridSize.y) continue;
          const floors = this.floorGrid[this.gridIndex(gridX, gridZ)] || [];
          const candidate = this.chooseFloor(floors, referenceY, stepHeight);
          if (candidate === null) continue;
          const sample = (this.floorSamples[this.gridIndex(gridX, gridZ)] || [])
            .filter((entry) => Math.abs(entry.y - candidate) < 0.12)
            .sort((a, b) => ((a.x - x) ** 2 + (a.z - z) ** 2) - ((b.x - x) ** 2 + (b.z - z) ** 2))[0];
          if (!sample) continue;
          const distance = (sample.x - x) ** 2 + (sample.z - z) ** 2;
          if (distance < nearestDistance) {
            nearest = sample;
            nearestDistance = distance;
          }
        }
      }
    }
    return nearest;
  }

  isCapsuleClear(position, radius = 0.42, height = 1.7) {
    const levels = [0.12, Math.min(height * 0.5, height - 0.2), Math.max(0.15, height - 0.12)];
    this.tempBox.min.set(position.x - radius, position.y, position.z - radius);
    this.tempBox.max.set(position.x + radius, position.y + height, position.z + radius);
    const candidates = this.candidateMeshes(this.tempBox);
    for (const level of levels) {
      for (const [directionX, directionZ] of this.clearanceSamples) {
        this.raycaster.set(
          this.tempVector.set(position.x, position.y + level, position.z),
          this.tempVector2.set(directionX, 0, directionZ),
        );
        this.raycaster.near = 0.02;
        this.raycaster.far = radius - 0.02;
        const hits = this.raycaster.intersectObjects(candidates, false);
        for (const hit of hits) {
          if (!hit.face) continue;
          this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
          const normalY = hit.face.normal.clone().applyMatrix3(this.normalMatrix).normalize().y;
          if (Math.abs(normalY) < 0.7) return false;
        }
      }
    }
    return true;
  }

  chooseFloor(floors, referenceY, stepHeight) {
    const limit = Number.isFinite(referenceY) ? referenceY + stepHeight : Infinity;
    for (const floor of floors) {
      if (floor <= limit) return floor;
    }
    return null;
  }

  findNearestFloor(x, z, referenceY = Infinity, {
    avoid = [],
    minDistance = 0,
    isValid = null,
    minY = -Infinity,
    maxY = Infinity,
  } = {}) {
    let best = null;
    let bestDistance = Infinity;
    const candidates = isValid ? [] : null;
    for (let cellX = 0; cellX < this.gridSize.x; cellX += 1) {
      for (let cellZ = 0; cellZ < this.gridSize.y; cellZ += 1) {
        const floors = this.floorGrid[this.gridIndex(cellX, cellZ)] || [];
        const floor = (Number.isFinite(referenceY)
          ? this.chooseFloor(floors, referenceY, Math.max(0, maxY - referenceY))
          : floors.find((candidate) => candidate <= maxY) ?? null);
        if (floor === null || floor < minY || floor > maxY) continue;
        const sampleIndex = this.gridIndex(cellX, cellZ);
        const sample = (this.floorSamples[sampleIndex] || [])
          .filter((entry) => Math.abs(entry.y - floor) < 0.12)
          .sort((a, b) => ((a.x - x) ** 2 + (a.z - z) ** 2) - ((b.x - x) ** 2 + (b.z - z) ** 2))[0];
        const point = sample
          ? new THREE.Vector3(sample.x, sample.y, sample.z)
          : new THREE.Vector3(
            this.bounds.min.x + (cellX + 0.5) * this.cellSize,
            floor,
            this.bounds.min.z + (cellZ + 0.5) * this.cellSize,
          );
        if (avoid.some((other) => (
          (point.x - other.x) ** 2 + (point.z - other.z) ** 2 < minDistance ** 2
        ))) continue;
        const distance = (point.x - x) ** 2 + (point.z - z) ** 2;
        if (candidates) {
          candidates.push({ point, distance });
        } else if (distance < bestDistance) {
          best = point;
          bestDistance = distance;
        }
      }
    }
    if (candidates) {
      candidates.sort((a, b) => a.distance - b.distance);
      return candidates.find(({ point }) => isValid(point))?.point || null;
    }
    return best;
  }

  resolveMovement(position, delta, {
    radius = 0.42,
    height = 1.7,
    stepHeight = 0.42,
    grounded = false,
    velocityY = 0,
    maxSubstep = Math.max(0.1, radius * 0.4),
  } = {}) {
    const start = position.clone();
    const horizontal = new THREE.Vector3(delta.x, 0, delta.z);
    const distance = horizontal.length();
    const count = Math.max(1, Math.ceil(distance / maxSubstep));
    const substep = horizontal.multiplyScalar(1 / count);
    let result = start.clone();
    let blocked = false;

    for (let index = 0; index < count; index += 1) {
      const next = this.sweepHorizontal(result, substep, radius, height);
      if (next.blocked && grounded) {
        const stepped = this.tryStep(result, substep, radius, height, stepHeight);
        if (stepped) {
          result.copy(stepped);
          continue;
        }
      }
      result.copy(next.position);
      blocked ||= next.blocked;
    }

    let nextVelocityY = velocityY;
    let onGround = grounded;
    if (delta.y > 0) {
      const ceiling = this.getCeilingDistance(result, height, radius, delta.y);
      const allowed = ceiling === null ? delta.y : Math.max(0, ceiling - 0.025);
      result.y += Math.min(delta.y, allowed);
      if (allowed < delta.y) nextVelocityY = Math.min(0, nextVelocityY);
      onGround = false;
    } else if (delta.y < 0) {
      const floor = this.getFloorY(result.x, result.z, start.y + stepHeight);
      const nextY = start.y + delta.y;
      if (floor !== null && start.y >= floor - stepHeight - 0.08 && nextY <= floor + 0.02) {
        result.y = floor;
        nextVelocityY = 0;
        onGround = true;
      } else {
        result.y = nextY;
        onGround = false;
      }
    } else if (grounded) {
      const floor = this.getFloorY(result.x, result.z, start.y + stepHeight);
      if (floor !== null && Math.abs(floor - start.y) <= stepHeight + 0.08) {
        result.y = floor;
        onGround = true;
      }
    }

    const recovered = this.recoverIfInvalid(result, radius, {
      falling: delta.y <= 0 && nextVelocityY <= 0,
    });
    if (recovered) {
      nextVelocityY = 0;
      onGround = true;
    }
    return { position: result, velocityY: nextVelocityY, onGround, blocked, recovered };
  }

  sweepHorizontal(start, delta, radius, height) {
    const end = start.clone().add(delta);
    this.tempBox.min.set(
      Math.min(start.x, end.x) - radius,
      start.y - 0.02,
      Math.min(start.z, end.z) - radius,
    );
    this.tempBox.max.set(
      Math.max(start.x, end.x) + radius,
      start.y + height + 0.02,
      Math.max(start.z, end.z) + radius,
    );
    const candidates = this.candidateMeshes(this.tempBox);
    if (!candidates.length || delta.lengthSq() < 1e-10) {
      return { position: end, blocked: false };
    }

    let position = start.clone();
    let remaining = delta.clone();
    let blocked = false;
    for (let iteration = 0; iteration < 3 && remaining.lengthSq() > 1e-8; iteration += 1) {
      const direction = remaining.clone().normalize();
      const lower = Math.min(height * 0.27, height - 0.2);
      const middle = Math.min(height * 0.5, height - 0.2);
      const upper = Math.min(height * 0.75, height - 0.35);
      const top = Math.max(0.15, height - 0.12);
      const levels = [...new Set([0.12, lower, middle, upper, top])];
      const sideProbeLevels = new Set([middle, upper]);
      const side = this.tempNormal.set(-direction.z, 0, direction.x);
      let nearest = null;
      for (const level of levels) {
        const probeOffsets = sideProbeLevels.has(level) ? this.fullSweepOffsets : [0];
        for (const offset of probeOffsets) {
          const offsetX = side.x * radius * offset;
          const offsetZ = side.z * radius * offset;
          this.raycaster.set(
            this.tempVector.set(
              position.x + offsetX,
              position.y + level,
              position.z + offsetZ,
            ),
            direction,
          );
          this.raycaster.near = 0;
          this.raycaster.far = remaining.length() + radius;
          const hits = this.raycaster.intersectObjects(candidates, false);
          for (const hit of hits) {
            if (!hit.face) continue;
            this.normalMatrix.getNormalMatrix(hit.object.matrixWorld);
            const normal = hit.face.normal.clone().applyMatrix3(this.normalMatrix).normalize();
            if (Math.abs(normal.y) > 0.7) continue;
            normal.y = 0;
            if (normal.lengthSq() < 0.25) continue;
            normal.normalize();
            if (normal.dot(direction) > 0) normal.negate();
            if (normal.dot(direction) > -0.01) continue;
            if (!nearest || hit.distance < nearest.distance) {
              nearest = {
                distance: hit.distance,
                normal,
                offsetNormal: offsetX * normal.x + offsetZ * normal.z,
              };
            }
          }
        }
      }

      if (!nearest) {
        position.add(remaining);
        remaining.set(0, 0, 0);
        break;
      }

      blocked = true;
      const approach = Math.max(0.01, -nearest.normal.dot(direction));
      const distanceToContact = (
        nearest.distance - nearest.offsetNormal - radius - 0.025
      ) / approach;
      const travel = Math.max(0, Math.min(remaining.length(), distanceToContact));
      position.addScaledVector(direction, travel);
      remaining.addScaledVector(direction, -travel);
      const intoWall = remaining.dot(nearest.normal);
      if (intoWall < 0) remaining.addScaledVector(nearest.normal, -intoWall);
      if (travel === 0 && Math.abs(intoWall) < 1e-6) break;
    }
    return { position, blocked };
  }

  tryStep(start, delta, radius, height, stepHeight) {
    if (stepHeight <= 0.02) return null;
    const raisedStart = start.clone();
    raisedStart.y += stepHeight;
    const moved = this.sweepHorizontal(raisedStart, delta, radius, height);
    if (moved.blocked && moved.position.distanceTo(raisedStart) < delta.length() * 0.2) return null;
    const floor = this.getFloorY(
      moved.position.x,
      moved.position.z,
      start.y + stepHeight + 0.08,
      0.08,
    );
    if (floor === null || floor < start.y - 0.05 || floor > start.y + stepHeight + 0.08) return null;
    const rise = floor - start.y;
    if (rise > 0 && this.getCeilingDistance(start, height, radius, rise + 0.06) !== null) return null;
    moved.position.y = floor;
    return moved.position;
  }

  getCeilingDistance(position, height, radius, maxDistance, centerOnly = false) {
    const offsets = centerOnly ? [[0, 0]] : [
      [0, 0],
      [radius * 0.65, 0],
      [-radius * 0.65, 0],
      [0, radius * 0.65],
      [0, -radius * 0.65],
    ];
    let nearest = null;
    const top = position.y + height - 0.08;
    for (const [offsetX, offsetZ] of offsets) {
      this.tempBox.min.set(position.x + offsetX - 0.01, top, position.z + offsetZ - 0.01);
      this.tempBox.max.set(position.x + offsetX + 0.01, top + maxDistance, position.z + offsetZ + 0.01);
      this.raycaster.set(
        this.tempVector.set(position.x + offsetX, top, position.z + offsetZ),
        WORLD_UP,
      );
      this.raycaster.near = 0;
      this.raycaster.far = maxDistance;
      const hits = this.raycaster.intersectObjects(this.candidateMeshes(this.tempBox), false);
      for (const hit of hits) {
        if (hit.distance < 0.01) continue;
        if (this.shouldIgnoreFallbackGround(hit.object, position.x + offsetX, position.z + offsetZ)) continue;
        if (nearest === null || hit.distance < nearest) nearest = hit.distance;
      }
    }
    return nearest;
  }

  recoverIfInvalid(position, radius, { falling = true } = {}) {
    const margin = Math.max(2, radius * 4);
    const outside = position.x < this.bounds.min.x - margin
      || position.x > this.bounds.max.x + margin
      || position.z < this.bounds.min.z - margin
      || position.z > this.bounds.max.z + margin;
    const minGroundY = this.groundReferenceY - RECOVERY_FLOOR_BELOW_TOLERANCE;
    const maxGroundY = this.groundReferenceY + RECOVERY_FLOOR_ABOVE_TOLERANCE;
    const floorHits = this.castFloor(position.x, position.z);
    const floorAbove = floorHits
      .filter((floor) => floor > position.y + 0.12)
      .sort((a, b) => a - b)[0] ?? null;
    const floorBelow = this.chooseFloor(floorHits, position.y, 0);
    const hasLocalSupport = floorBelow !== null
      && position.y - floorBelow >= -0.08
      && position.y - floorBelow <= 1.5;
    const belowGlobalFloor = position.y < Math.max(this.bounds.min.y - 0.5, minGroundY);
    const underFloor = falling && !hasLocalSupport && floorAbove !== null
      && (belowGlobalFloor || floorAbove - position.y > LOCAL_FLOOR_RECOVERY_DISTANCE);
    if (!outside && !underFloor) return false;

    const target = !outside && underFloor && floorAbove !== null
      ? new THREE.Vector3(position.x, floorAbove, position.z)
      : this.findNearestFloor(position.x, position.z, this.groundReferenceY, {
        minY: minGroundY,
        maxY: maxGroundY,
      }) || this.findNearestFloor(position.x, position.z, Infinity);
    if (!target) throw new Error('Physics recovery failed: no valid floor cell exists.');
    position.copy(target);
    position.x = THREE.MathUtils.clamp(position.x, this.bounds.min.x + radius, this.bounds.max.x - radius);
    position.z = THREE.MathUtils.clamp(position.z, this.bounds.min.z + radius, this.bounds.max.z - radius);
    return true;
  }
}
