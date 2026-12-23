import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  ANIMATION_MAP,
  GAME_CONFIG,
  GAME_MODES,
  MAP_CATALOG,
  PLAYABLE_CHARACTERS,
  WEAPON_CONFIG,
} from '../config.js';
import { AssetManager } from './AssetManager.js';
import { AudioManager } from './AudioManager.js';
import { CharacterEntity } from './CharacterEntity.js';
import { Controls } from './Controls.js';
import { Effects } from './Effects.js';
import { MapPhysics } from './MapPhysics.js';
import { UI } from './UI.js';
import { WeaponSystem } from './WeaponSystem.js';
import { ZoneManager } from './ZoneManager.js';
import { WeatherSystem } from './WeatherSystem.js';
import { detectInitialQuality } from './AdaptiveQuality.js';
import {
  clearMatchSession,
  writeMatchSession,
} from './MatchSession.js';
import { LobbyNetworkClient } from '../net/LobbyNetworkClient.js';
import {
  createProfileDraft,
  generateId4,
  readLocalProfile,
  saveLocalProfile,
  validateProfile,
} from '../net/profile.js';

const SPAWN_FLOOR_BELOW_TOLERANCE = 2.5;
const SPAWN_FLOOR_ABOVE_TOLERANCE = 1.1;
const SPAWN_SKY_CLEARANCE = 30;

export class Game {
  constructor() {
    this.initialQuality = detectInitialQuality({
      deviceMemory: navigator.deviceMemory || 0,
      hardwareConcurrency: navigator.hardwareConcurrency || 0,
      coarsePointer: matchMedia('(pointer: coarse)').matches,
    });
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    document.querySelector('#app').prepend(this.canvas);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090c12);
    this.scene.fog = new THREE.FogExp2(0x090c12, 0.006);
    this.camera = new THREE.PerspectiveCamera(GAME_CONFIG.NORMAL_FOV, innerWidth / innerHeight, 0.05, 1200);
    this.camera.position.set(0, GAME_CONFIG.PLAYER_HEIGHT, 20);
    this.scene.add(this.camera);
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: this.initialQuality !== 'low',
      powerPreference: this.initialQuality === 'low' ? 'low-power' : 'high-performance',
    });
    const initialPixelRatio = this.initialQuality === 'low' ? 0.72 : this.initialQuality === 'medium' ? 1.05 : 1.5;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, initialPixelRatio));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.clock = new THREE.Clock();
    this.assets = new AssetManager();
    this.audio = new AudioManager(this);
    this.ui = new UI();
    this.ui.setGame(this);
    this.controls = new Controls(this);
    this.effects = new Effects(this.scene);
    this.weaponSystem = new WeaponSystem(this);
    this.weather = new WeatherSystem(this);
    this.entities = [];
    this.pickups = new Map();
    this.medkitCount = 0;
    this.playerLootDropped = false;
    this.raycastTargets = [];
    this.mapCollisionMeshes = [];
    this.mapPhysics = null;
    this.lobbyPhysics = null;
    this.lobbyCollisionObjects = [];
    this.player = null;
    this.zone = null;
    this.tempVector = new THREE.Vector3();
    this.tempVector2 = new THREE.Vector3();
    this.tempDirection = new THREE.Vector3();
    this.tempQuaternion = new THREE.Quaternion();
    this.tempMatrix = new THREE.Matrix4();
    this.started = false;
    this.settingsPaused = false;
    this.quittingToLobby = false;
    this.restoringMatch = false;
    this.pendingMatchSession = null;
    this.matchSaveElapsed = 0;
    this.urbanParkOpenDoorCount = 0;
    this.coverMode = false;
    this.coverPoint = null;
    this.coverNormal = null;
    this.coverYaw = 0;
    this.coverPeek = 0;
    this.coverCameraShoulder = 1.15;
    this.coverShoulderSign = 1;
    this.coverCameraCheckTimer = 0;
    this.coverCollider = null;
    this.coverOverlapTime = 0;
    this.coverRaycaster = new THREE.Raycaster();
    this.cameraRaycaster = new THREE.Raycaster();
    this.coverBounds = new THREE.Box3();
    this.playerBounds = new THREE.Box3();
    this.ended = false;
    this.matchRemaining = GAME_CONFIG.MATCH_DURATION_MINUTES * 60;
    this.playerVelocityY = 0;
    this.playerOnGround = true;
    this.lobbyVelocityY = 0;
    this.lobbyPlayerOnGround = true;
    this.offscreenAnimationInterval = 0.18;
    this.animationViewProbe = new THREE.Vector3();
    this.cameraShake = 0;
    this.cameraShakeTime = 0;
    this.loading = true;
    this.introActive = true;
    this.introComplete = false;
    this.introSkipped = false;
    this.deploying = false;
    this.selectedMapIndex = 0;
    this.selectedWeaponKey = 'pistol';
    this.selectedCharacterKey = PLAYABLE_CHARACTERS[0].key;
    this.selectedModeKey = 'all_guns';
    this.activeModeConfig = GAME_MODES[this.selectedModeKey];
    this.weaponTestActive = false;
    this.mapLoadToken = 0;
    this.lobbyWeaponObjects = [];
    this.lobbyWeaponSlots = [];
    this.lobbyInteractables = [];
    this.lobbyMapMarkers = [];
    this.lobbyCharacterDisplays = [];
    this.lobbyModePods = [];
    this.lobbyDeployPad = null;
    this.lobbyDeployRing = null;
    this.lobbyDialPointer = null;
    this.profile = null;
    this.network = null;
    this.networkUsers = [];
    this.remoteLobbyActors = new Map();
    this.remoteGameActors = new Map();
    this.multiplayerMatch = null;
    this.networkAction = 'idle';
    this.networkActionUntil = 0;
    this.partyStartTimeout = null;
    this.inviteEntry = '';
    this.inviteStatus = 'ENTER A FOUR-DIGIT ID';
    this.inviteTargetId4 = '';
    this.teamUpEnabled = false;
    this.teamUpIds = new Set();
    this.lobbyBoardCanvas = null;
    this.lobbyBoardTexture = null;
    this.tvScreenMaterial = null;
    this.tvScreenCanvas = null;
    this.tvScreenTexture = null;
    this.tvRenderTarget = null;
    this.spectatorCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.1, 1500);
    this.tvChannel = 'live';
    this.tvTargetIndex = 0;
    this.tvFrameAccumulator = 0;
    this.tvAutoCycleElapsed = 0;
    this.tvAutoView = 0;
    this.tvCameraInitialized = false;
    this.spectatorMode = false;
    this.networkStateTimer = 0;
    this.activeMapBounds = new THREE.Box3();
    this.activeMapCenter = new THREE.Vector3();
    this.activeMapSize = new THREE.Vector3();
    this.spawnRaycaster = new THREE.Raycaster();
    this.lobbyRaycaster = new THREE.Raycaster();
    this.surfaceRaycaster = new THREE.Raycaster();
    this.occlusionRaycaster = new THREE.Raycaster();
    this.raycastBounds = new THREE.Box3();
    this.lobbyPointer = new THREE.Vector2();
    this.setupLights();
    this.setupResize();
    this.ui.bind(this);
    window.addEventListener('pagehide', () => this.persistMatchSession());
    this.load();
  }

  useMedkit() {
    if (!this.started || this.spectatorMode || !this.player || this.player.dead) return false;
    if (this.medkitCount <= 0) {
      this.ui.showKillFeed('NO MEDKITS');
      return false;
    }
    if (this.player.health >= GAME_CONFIG.PLAYER_MAX_HEALTH) {
      this.ui.showKillFeed('HEALTH FULL');
      return false;
    }
    this.medkitCount -= 1;
    this.player.health = Math.min(GAME_CONFIG.PLAYER_MAX_HEALTH, this.player.health + 50);
    this.ui.updateMedkits(this.medkitCount);
    this.ui.updateHealth(this.player.health);
    this.ui.showKillFeed('MEDKIT USED · +50 HEALTH');
    this.updateNetworkPresence(0, true);
    return true;
  }

  updateEntityAnimations(dt) {
    if (!this.player) return;
    this.camera.updateMatrixWorld(true);
    for (const entity of this.entities) {
      if (entity.dead && !entity.currentAction) continue;
      if (entity.isPlayer) {
        entity.update(dt);
        continue;
      }

      entity.animationElapsed = (entity.animationElapsed || 0) + dt;
      this.animationViewProbe.copy(entity.root.position).y += 0.9;
      const projected = this.animationViewProbe.project(this.camera);
      const onScreen = projected.z >= -1 && projected.z <= 1
        && Math.abs(projected.x) <= 1.15
        && Math.abs(projected.y) <= 1.15;
      if (onScreen || entity.animationElapsed >= this.offscreenAnimationInterval) {
        entity.update(entity.animationElapsed);
        entity.animationElapsed = 0;
      }
    }
  }

  triggerCameraShake(amount) {
    this.cameraShake = Math.max(this.cameraShake, amount);
  }

  updateSunShadow() {
    if (!this.player || !this.sun) return;
    const player = this.player.root.position;
    this.sunTarget.position.copy(player);
    this.sun.position.set(player.x - 40, player.y + 80, player.z + 30);
    this.sunTarget.updateMatrixWorld();
    this.sun.updateMatrixWorld();
  }

  setupLights() {
    const hemi = new THREE.HemisphereLight(0xb8d8ff, 0x223039, 1.7);
    this.scene.add(hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.8);
    this.sun.position.set(-40, 80, 30);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(512, 512);
    this.sun.shadow.camera.left = -34;
    this.sun.shadow.camera.right = 34;
    this.sun.shadow.camera.top = 34;
    this.sun.shadow.camera.bottom = -34;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 180;
    this.sun.shadow.bias = -0.00035;
    this.sunTarget = new THREE.Object3D();
    this.scene.add(this.sunTarget);
    this.sun.target = this.sunTarget;
    this.scene.add(this.sun);
  }

  setupResize() {
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });
  }

  async load() {
    try {
      this.profile = readLocalProfile();
      this.pendingMatchSession = null;
      const weaponKeys = GAME_CONFIG.STARTING_WEAPONS.slice(0, GAME_CONFIG.PLAYER_WEAPON_SLOTS);
      await this.assets.loadLobbyCore(this.selectedCharacterKey, weaponKeys);
      this.buildLobby();
      this.weaponSystem.initialize();
      this.weaponSystem.weaponVisual.visible = false;
      this.ui.createWeaponBar(this.weaponSystem.inventory);
      this.ui.initializeLobby(
        MAP_CATALOG,
        MAP_CATALOG[this.selectedMapIndex].key,
        WEAPON_CONFIG[this.selectedWeaponKey].label,
        PLAYABLE_CHARACTERS.find((item) => item.key === this.selectedCharacterKey).label,
        this.activeModeConfig.label,
      );
      this.selectLobbyWeapon(this.selectedWeaponKey);
      this.loading = false;
      this.ui.matchStatus.textContent = 'READY';
      this.animate();
      if (this.profile) {
        this.connectLocalProfile(this.profile);
        this.startLobbyIntro();
      } else {
        this.ui.showProfilePrompt(createProfileDraft());
      }
      this.loadDeferredAssets();
    } catch (error) {
      console.error(error);
      this.ui.matchStatus.textContent = 'ASSET LOAD FAILED';
      this.ui.showEnd(false, 'A local GLB asset could not be loaded. Check the browser console.');
    }
  }

  loadDeferredAssets() {
    this.assets.loadGameAssets().then(() => {
      this.refreshLobbyCharacterDisplays();
      this.refreshLobbyWeaponDisplays();
      this.weaponSystem.switchTo(this.weaponSystem.currentKey);
      this.syncRemoteLobbyActors();
    }).catch((error) => {
      console.error('Unable to load additional character and weapon assets.', error);
      this.ui.updateLobbyHint('SOME MODELS FAILED TO LOAD · DEPLOY TO RETRY');
    });
  }

  refreshLobbyCharacterDisplays() {
    for (const display of this.lobbyCharacterDisplays) {
      const asset = this.assets.playableCharacters[display.definition.assetKey];
      if (!asset || display.character.asset === asset) continue;

      const previous = display.character;
      const position = previous.root.position.clone();
      const yaw = previous.root.rotation.y;
      previous.mixer.stopAllAction();
      previous.root.removeFromParent();
      display.character = this.createLobbyCharacterEntity(
        display.definition,
        position,
        yaw,
        asset,
      );
    }
    this.updateLobbySelectionVisuals();
  }

  createLobbyCharacterEntity(definition, position, yaw, asset) {
    const character = new CharacterEntity(this, 0, false, asset);
    for (const hitbox of character.hitboxes) {
      character.root.remove(hitbox);
      hitbox.geometry.dispose();
      hitbox.material.dispose();
    }
    character.model.scale.setScalar(1);
    const size = this.getCharacterGeometryBounds(character.model).getSize(new THREE.Vector3());
    if (size.y > 0) character.model.scale.setScalar(2.05 / size.y);
    character.root.position.copy(position);
    character.root.rotation.y = yaw;
    character.root.userData.lobbyInteraction = { type: 'character', key: definition.key };
    this.lobbyGroup.add(character.root);
    return character;
  }

  refreshLobbyWeaponDisplays() {
    const keys = Object.keys(WEAPON_CONFIG);
    for (const slot of this.lobbyWeaponSlots) {
      const exists = this.lobbyWeaponObjects.some(
        (display) => display.userData.lobbyInteraction?.key === slot.key,
      );
      if (exists) continue;
      const index = keys.indexOf(slot.key);
      this.createLobbyWeaponDisplay(slot.key, 3.5 - index * 1.86);
    }
  }

  buildMap(gltf, definition) {
    const map = gltf.scene;
    const originalBounds = new THREE.Box3().setFromObject(map);
    const originalSize = originalBounds.getSize(new THREE.Vector3());
    const originalCenter = originalBounds.getCenter(new THREE.Vector3());
    const isDefaultMap = definition.key === 'city';
    const scale = isDefaultMap
      ? definition.scale || GAME_CONFIG.MAP_SCALE
      : 150 / Math.max(originalSize.x, originalSize.z, 0.001);
    map.scale.setScalar(scale);
    map.position.set(
      isDefaultMap ? 0 : -originalCenter.x * scale,
      isDefaultMap ? 0 : -originalBounds.min.y * scale,
      isDefaultMap ? 0 : -originalCenter.z * scale,
    );
    map.updateMatrixWorld(true);
    this.scene.add(map);
    this.activeMapRoot = map;
    const previousGround = map.getObjectByName('arena-ground');
    if (previousGround) {
      map.remove(previousGround);
      previousGround.geometry.dispose();
      previousGround.material.dispose();
    }
    if (definition.key === 'urban_park') this.openUrbanParkDoors(map);
    map.updateMatrixWorld(true);
    this.activeMapBounds.setFromObject(map);
    this.activeMapBounds.getCenter(this.activeMapCenter);
    this.activeMapBounds.getSize(this.activeMapSize);
    this.mapCollisionMeshes.length = 0;
    this.mapPhysics?.dispose();
    this.mapPhysics = new MapPhysics().build(map);
    this.arenaGroundLevel = this.mapPhysics.groundReferenceY;
    const fallbackGroundGeometry = this.mapPhysics.createGroundFillGeometry(
      this.arenaGroundLevel,
      map,
    );
    const ground = new THREE.Mesh(
      fallbackGroundGeometry,
      new THREE.MeshStandardMaterial({
        color: 0x657481,
        roughness: 0.96,
        side: THREE.DoubleSide,
      }),
    );
    ground.name = 'arena-ground';
    ground.receiveShadow = true;
    if (fallbackGroundGeometry.attributes.position.count > 0) {
      map.add(ground);
      map.updateMatrixWorld(true);
      this.mapPhysics.addGroundPlane(ground, this.arenaGroundLevel);
    } else {
      fallbackGroundGeometry.dispose();
      ground.material.dispose();
    }
    this.raycastTargets = this.raycastTargets.filter((target) => this.player?.hitboxes.includes(target));
    this.mapCollisionMeshes = this.mapPhysics.colliders
      .filter(({ mesh }) => !mesh.userData.isFallbackGround)
      .map(({ mesh }) => mesh);
    map.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = true;
    });
    this.raycastTargets.push(...this.mapCollisionMeshes);
    this.activeMapFloor = null;
  }

  openUrbanParkDoors(map) {
    map.updateMatrixWorld(true);
    const meshes = [];
    map.traverse((object) => {
      if (!object.isMesh || !object.geometry) return;
      object.updateWorldMatrix(true, false);
      meshes.push({ object, bounds: new THREE.Box3().setFromObject(object) });
    });

    const doors = meshes.filter(({ object, bounds }) => {
      const size = bounds.getSize(new THREE.Vector3());
      const width = Math.max(size.x, size.z);
      const thickness = Math.min(size.x, size.z);
      if (size.y < 2.3 || size.y > 3.2 || width < 0.85 || width > 1.5
        || thickness < 0.2 || thickness > 1.05) return false;
      return meshes.some((sibling) => sibling.object.parent === object.parent
        && sibling.object !== object
        && sibling.bounds.intersectsBox(bounds)
        && sibling.bounds.getSize(new THREE.Vector3()).y > size.y + 0.5);
    });

    this.urbanParkOpenDoorCount = 0;
    for (const { object, bounds } of doors) {
      const parent = object.parent;
      const worldMatrix = object.matrixWorld.clone();
      const size = bounds.getSize(new THREE.Vector3());
      const center = bounds.getCenter(new THREE.Vector3());
      const hingeWorld = center.clone();
      const widthAxis = size.x >= size.z ? 'x' : 'z';
      hingeWorld[widthAxis] = bounds.min[widthAxis];
      parent.updateWorldMatrix(true, false);

      const pivot = new THREE.Group();
      pivot.name = `${object.name || 'urban-door'}-open-hinge`;
      pivot.position.copy(parent.worldToLocal(hingeWorld));
      parent.add(pivot);
      pivot.updateWorldMatrix(true, false);

      parent.remove(object);
      pivot.add(object);
      const localMatrix = pivot.matrixWorld.clone().invert().multiply(worldMatrix);
      localMatrix.decompose(object.position, object.quaternion, object.scale);
      object.updateMatrix();
      pivot.rotation.y = center.x >= 0 ? 1.25 : -1.25;
      this.urbanParkOpenDoorCount += 1;
    }
    map.updateMatrixWorld(true);
  }

  buildPlayer() {
    const character = PLAYABLE_CHARACTERS.find((item) => item.key === this.selectedCharacterKey);
    const partyMember = this.multiplayerMatch?.members.find(
      (member) => member.id4 === this.profile?.id4,
    );
    const team = partyMember?.team ?? 0;
    this.player = new CharacterEntity(this, team, true, this.assets.playableCharacters[character.assetKey]);
    const characterSize = new THREE.Box3().setFromObject(this.player.model).getSize(new THREE.Vector3());
    if (characterSize.y > 0) this.player.model.scale.setScalar(1.8 / characterSize.y);
    const spawn = this.getArenaSpawn(
      partyMember?.spawnIndex ?? 0,
      this.multiplayerMatch?.members.length || GAME_CONFIG.ALLY_COUNT + GAME_CONFIG.BOT_COUNT + 1,
      team,
    );
    this.player.setPosition(spawn.x, spawn.y, spawn.z);
    this.player.model.visible = false;
    this.scene.add(this.player.root);
    this.entities.push(this.player);
    this.raycastTargets.push(...this.player.hitboxes);
  }

  getArenaSpawn(index, count, team = 0, {
    requireOpenSky = true,
    ringOverride = null,
    avoidEntities = true,
  } = {}) {
    const center = this.activeMapCenter;
    const usableX = Math.max(5, this.activeMapSize.x * 0.38);
    const usableZ = Math.max(5, this.activeMapSize.z * 0.38);
    const angle = (index / Math.max(count, 1)) * Math.PI * 2;
    const ring = ringOverride ?? (team > 0 ? 0.84 : index === 0 ? 0.28 : 0.44);
    const x = THREE.MathUtils.clamp(center.x + Math.cos(angle) * usableX * ring, this.activeMapBounds.min.x + 2, this.activeMapBounds.max.x - 2);
    const z = THREE.MathUtils.clamp(center.z + Math.sin(angle) * usableZ * ring, this.activeMapBounds.min.z + 2, this.activeMapBounds.max.z - 2);
    const floorSample = this.mapPhysics.getFloorSample(
      x,
      z,
      this.mapPhysics.groundReferenceY,
      1.1,
    );
    const minSpawnY = this.mapPhysics.groundReferenceY - SPAWN_FLOOR_BELOW_TOLERANCE;
    const maxSpawnY = this.mapPhysics.groundReferenceY + SPAWN_FLOOR_ABOVE_TOLERANCE;
    const groundY = floorSample ? floorSample.y : this.findArenaGround(x, z);
    let candidate = floorSample
      ? new THREE.Vector3(floorSample.x, floorSample.y, floorSample.z)
      : groundY !== null
        ? new THREE.Vector3(x, groundY, z)
        : this.mapPhysics.findNearestFloor(x, z, this.mapPhysics.groundReferenceY, {
          minY: minSpawnY,
          maxY: maxSpawnY,
        });
    if (!candidate) {
      throw new Error(`No valid spawn floor found on "${MAP_CATALOG[this.selectedMapIndex].key}".`);
    }

    const occupied = avoidEntities ? this.entities.map((entity) => entity.root.position) : [];
    const clearanceRadius = requireOpenSky
      ? index === 0 ? 2 : 1
      : GAME_CONFIG.PLAYER_RADIUS;
    const skyClearance = index === 0 ? SPAWN_SKY_CLEARANCE : 2.4;
    const hasClearance = occupied.every((position) => (
      Math.hypot(candidate.x - position.x, candidate.z - position.z) >= 2.2
    )) && this.isArenaSpawnClear(candidate, requireOpenSky, clearanceRadius, skyClearance);
    if (!hasClearance) {
      const separated = this.mapPhysics.findNearestFloor(
        x,
        z,
        this.mapPhysics.groundReferenceY,
        {
          avoid: occupied,
          minDistance: 2.2,
          minY: minSpawnY,
          maxY: maxSpawnY,
          isValid: (position) => this.isArenaSpawnClear(
            position,
            requireOpenSky,
            clearanceRadius,
            skyClearance,
          ),
        },
      );
      if (!separated) {
        throw new Error(
          `Unable to find a clear spawn position on "${MAP_CATALOG[this.selectedMapIndex].key}" `
          + `for entity ${index} near (${x.toFixed(2)}, ${z.toFixed(2)}) `
          + `within ground band ${minSpawnY.toFixed(2)}..${maxSpawnY.toFixed(2)}.`,
        );
      }
      candidate = separated;
    }
    return candidate;
  }

  spawnMatchPickups() {
    for (let index = 0; index < 10; index += 1) {
      for (const [kind, spawnIndex] of [
        ['medkit', index + 1],
        ['ammo', index + 11],
      ]) {
        const position = this.getArenaSpawn(spawnIndex, 21, 1, {
          requireOpenSky: false,
          ringOverride: 0.62,
          avoidEntities: false,
        });
        this.addPickup({
          id: `${this.multiplayerMatch.id}_${kind}_${index}`,
          kind,
          position: { x: position.x, y: position.y, z: position.z },
        });
      }
    }
  }

  addPickup(pickup) {
    if (!this.pickups || this.pickups.has(pickup.id)) return;
    const root = new THREE.Group();
    root.name = `match_pickup_${pickup.kind}`;
    root.position.set(pickup.position.x, pickup.position.y + 0.32, pickup.position.z);
    root.userData.pickupId = pickup.id;
    const color = pickup.kind === 'medkit' ? 0x22c55e
      : pickup.kind === 'ammo' ? 0xf59e0b : 0x38bdf8;
    const beaconMaterial = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.2, 1.8, 8, 1, true),
      beaconMaterial,
    );
    beacon.position.y = 0.9;
    root.add(beacon);
    const groundMarker = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.055, 8, 32),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    );
    groundMarker.rotation.x = Math.PI / 2;
    groundMarker.position.y = -0.27;
    root.add(groundMarker);
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(0.85, 0.65, 0.85),
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: 0.85,
        metalness: 0.28,
        roughness: 0.56,
      }),
    );
    crate.castShadow = true;
    crate.receiveShadow = true;
    root.add(crate);
    if (pickup.kind === 'medkit') {
      const crossMaterial = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
      for (const side of [-1, 1]) {
        const vertical = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.38, 0.05), crossMaterial);
        vertical.position.set(0, 0.02, side * 0.43);
        const horizontal = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.05), crossMaterial);
        horizontal.position.copy(vertical.position);
        root.add(vertical, horizontal);
      }
    } else {
      const roundsMaterial = new THREE.MeshStandardMaterial({
        color: 0xffe08a,
        emissive: 0xf59e0b,
        emissiveIntensity: 0.65,
        metalness: 0.42,
      });
      for (let index = 0; index < 3; index += 1) {
        const round = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, 0.28, 8),
          roundsMaterial,
        );
        round.position.set((index - 1) * 0.17, 0.35, 0);
        root.add(round);
      }
    }
    this.scene.add(root);
    this.pickups.set(pickup.id, {
      ...pickup,
      root,
      baseY: root.position.y,
      elapsed: 0,
      pending: false,
      pendingUntil: 0,
      retryAt: 0,
    });
  }

  removePickup(pickupId) {
    const pickup = this.pickups.get(pickupId);
    if (!pickup) return null;
    pickup.root.removeFromParent();
    pickup.root.traverse((object) => {
      if (!object.isMesh) return;
      object.geometry.dispose();
      if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
      else object.material.dispose();
    });
    this.pickups.delete(pickupId);
    return pickup;
  }

  updatePickups(dt) {
    for (const pickup of this.pickups.values()) {
      pickup.elapsed += dt;
      pickup.root.rotation.y += dt * 1.15;
      pickup.root.position.y = pickup.baseY + Math.sin(pickup.elapsed * 3.2) * 0.05;
      const now = performance.now();
      if (pickup.pending) {
        if (now < pickup.pendingUntil) continue;
        pickup.pending = false;
        pickup.retryAt = now + 500;
      }
      if (!this.started || this.spectatorMode || this.player?.dead
        || now < pickup.retryAt || !this.player) continue;
      if (this.player.root.position.distanceToSquared(pickup.root.position) > 10.24) continue;
      pickup.pending = true;
      pickup.pendingUntil = now + 1500;
      if (!this.network?.collectPickup(this.multiplayerMatch.id, pickup.id)) {
        pickup.pending = false;
        pickup.pendingUntil = 0;
        pickup.retryAt = now + 1000;
        console.warn(`Unable to request pickup ${pickup.id}; network connection is unavailable.`);
      }
    }
  }

  applyPickup(pickup) {
    if (pickup.kind === 'medkit') {
      this.medkitCount = Math.min(10, this.medkitCount + 1);
      this.ui.updateMedkits(this.medkitCount);
      this.ui.showKillFeed('MEDKIT COLLECTED · PRESS 7 TO HEAL');
      return;
    }
    if (pickup.kind === 'ammo') {
      const state = this.weaponSystem.inventory[this.weaponSystem.currentKey];
      if (!state) return;
      const reserveAdded = this.weaponSystem.addReserveAmmo(
        this.weaponSystem.currentKey,
        state.config.magazineSize * 2,
      );
      const needed = state.config.magazineSize - state.ammo;
      let loaded = 0;
      if (needed > 0 && state.reserve > 0) {
        loaded = Math.min(needed, state.reserve);
        state.reserve -= loaded;
        state.ammo += loaded;
        this.ui.updateWeapon(this.weaponSystem.currentKey, state);
      }
      if (!reserveAdded && loaded === 0) return;
      this.ui.showKillFeed(`${state.config.label.toUpperCase()} AMMO COLLECTED`);
      return;
    }
    if (pickup.kind !== 'player_loot') return;

    this.medkitCount = Math.min(10, this.medkitCount + pickup.medkits);
    this.ui.updateMedkits(this.medkitCount);
    for (const weapon of pickup.weapons) {
      if (!this.activeModeConfig.weaponKeys.includes(weapon.key)) continue;
      let state = this.weaponSystem.inventory[weapon.key];
      if (!state) {
        if (!this.weaponSystem.replaceSlot(this.weaponSystem.selectedSlot, weapon.key)) continue;
        state = this.weaponSystem.inventory[weapon.key];
      }
      const loaded = state.ammo + weapon.ammo;
      state.ammo = Math.min(state.config.magazineSize, loaded);
      state.reserve = Math.min(
        2000,
        state.reserve + weapon.reserve + Math.max(0, loaded - state.config.magazineSize),
      );
      if (weapon.key === this.weaponSystem.currentKey) {
        this.ui.updateWeapon(weapon.key, state);
      }
    }
    this.ui.showKillFeed('PLAYER LOOT COLLECTED');
  }

  handlePickupCollected(event) {
    if (event.matchId !== this.multiplayerMatch?.id) return;
    const pickup = this.removePickup(event.pickupId);
    if (pickup && event.collectorId4 === this.profile?.id4) this.applyPickup(pickup);
  }

  dropPlayerLoot() {
    if (this.playerLootDropped || !this.multiplayerMatch || !this.player || !this.profile) return;
    this.playerLootDropped = true;
    const pickup = {
      id: `${this.multiplayerMatch.id}_drop_${this.profile.id4}`,
      kind: 'player_loot',
      position: {
        x: this.player.root.position.x,
        y: this.player.root.position.y,
        z: this.player.root.position.z,
      },
      medkits: this.medkitCount,
      weapons: this.weaponSystem.slotKeys.map((key) => ({
        key,
        ammo: this.weaponSystem.inventory[key]?.ammo || 0,
        reserve: this.weaponSystem.inventory[key]?.reserve || 0,
      })),
    };
    this.addPickup(pickup);
    this.medkitCount = 0;
    this.ui.updateMedkits(this.medkitCount);
    if (!this.network?.dropLoot(this.multiplayerMatch.id, pickup)) {
      console.warn('Player loot could not be announced to the match relay.');
    }
  }

  isArenaSpawnClear(
    position,
    requireOpenSky = true,
    clearanceRadius = requireOpenSky ? 2 : GAME_CONFIG.PLAYER_RADIUS,
    skyClearance = SPAWN_SKY_CLEARANCE,
  ) {
    if (requireOpenSky && (
      position.y < this.mapPhysics.groundReferenceY - SPAWN_FLOOR_BELOW_TOLERANCE
      || position.y > this.mapPhysics.groundReferenceY + SPAWN_FLOOR_ABOVE_TOLERANCE
    )) return false;
    if (requireOpenSky && this.mapPhysics.getCeilingDistance(
      position,
      GAME_CONFIG.PLAYER_HEIGHT,
      GAME_CONFIG.PLAYER_RADIUS,
      skyClearance,
      true,
    ) !== null) return false;
    return this.mapPhysics.isCapsuleClear(
      position,
      clearanceRadius,
      GAME_CONFIG.PLAYER_HEIGHT,
    );
  }

  findArenaGround(x, z) {
    return this.mapPhysics.getFloorY(
      x,
      z,
      this.mapPhysics.groundReferenceY,
      1.1,
    );
  }

  async start() {
    if (this.loading || this.introActive || this.started || this.deploying) return;
    const hasOnlineParty = this.multiplayerMatch?.members?.length >= 2
      && this.multiplayerMatch.members.some((member) => member.id4 === this.profile?.id4);
    if (!hasOnlineParty) {
      this.ui.updateLobbyHint('WAITING FOR ONLINE PLAYERS');
      return;
    }
    this.deploying = true;
    this.ui.setDeploying(true);
    const definition = MAP_CATALOG[this.selectedMapIndex];
    this.ui.updateLobbyHint('DEPLOY SEQUENCE STARTING');
    try {
      const [, gltf] = await Promise.all([
        this.assets.loadGameAssets(),
        this.assets.loadMap(definition.key),
        this.restoringMatch ? Promise.resolve() : this.playLobbyDeployCutscene(),
      ]);
      const startDelay = (this.multiplayerMatch?.startAt || 0) - Date.now();
      if (startDelay > 0) await new Promise((resolve) => setTimeout(resolve, startDelay));
      this.buildMap(gltf, definition);
      this.buildPlayer();
      this.medkitCount = 0;
      this.playerLootDropped = false;
      this.ui.updateMedkits(this.medkitCount);
      if (this.multiplayerMatch) this.spawnMatchPickups();
      this.zone = new ZoneManager(this);
      this.activeModeConfig = GAME_MODES[this.selectedModeKey];
      if (this.activeModeConfig.weaponKeys.length
        && !this.activeModeConfig.weaponKeys.includes(this.selectedWeaponKey)) {
        this.selectedWeaponKey = this.activeModeConfig.weaponKeys[0];
      }
      if (!this.activeModeConfig.fistOnly && this.activeModeConfig.weaponKeys.length) {
        this.weaponSystem.switchTo(this.selectedWeaponKey);
      }
      this.weaponSystem.weaponVisual.visible = !this.activeModeConfig.fistOnly;
      this.ui.applyGameMode(this.activeModeConfig);
      this.controls.yaw = 0;
      this.controls.pitch = 0;
      this.camera.position.set(this.player.root.position.x, this.player.root.position.y + GAME_CONFIG.PLAYER_HEIGHT, this.player.root.position.z + 0.1);
      this.camera.rotation.set(0, 0, 0);
      this.lobbyGroup.visible = false;
      this.spectatorMode = false;
      this.started = true;
      if (this.multiplayerMatch) {
        const elapsed = Math.max(0, (Date.now() - this.multiplayerMatch.startAt) / 1000);
        this.matchRemaining = Math.max(0, GAME_CONFIG.MATCH_DURATION_MINUTES * 60 - elapsed);
      }
      this.settingsPaused = false;
      this.deploying = false;
      this.ui.setDeploying(false);
      this.ui.hideStart();
      this.ui.setMatchActive(true);
      this.ui.setDeployFade(false);
      this.finishLobbyIntro();
      this.ui.matchStatus.textContent = 'LIVE';
      this.audio.resume();
      this.audio.ui();
      this.updateNetworkPresence(0, true);
      this.syncRemoteGameActors();
      if (!this.controls.touchEnabled) this.controls.requestPointerLock();
      if (!this.restoringMatch && !this.multiplayerMatch) this.persistMatchSession();
    } catch (error) {
      this.deploying = false;
      this.ui.setDeploying(false);
      this.ui.setDeployFade(false);
      this.ui.updateLobbyHint('ARENA LOAD FAILED - CHECK CONSOLE');
      if (this.lobbyGroup) this.lobbyGroup.visible = true;
      this.multiplayerMatch = null;
      this.updateNetworkPresence(0, true);
      console.error(`Unable to load arena "${definition.key}"`, error);
    }
  }

  launchPartyMatch() {
    if (this.loading || this.introActive || this.started || this.deploying) return;
    const lobbyUsers = this.networkUsers
      .filter((user) => user.state.state === 'lobby')
      .sort((left, right) => left.profile.id4.localeCompare(right.profile.id4));
    if (lobbyUsers.length === 0) {
      this.ui.updateLobbyHint('WAITING FOR ONLINE PLAYERS');
      return;
    }

    if (lobbyUsers.some((user) => user.source === 'server') && !this.network?.relayReady) {
      this.ui.updateLobbyHint('LOBBY RELAY OFFLINE · RECONNECT BEFORE DEPLOY');
      return;
    }

    const profiles = [this.profile, ...lobbyUsers.map((user) => user.profile)]
      .filter((profile, index, list) => profile
        && list.findIndex((candidate) => candidate.id4 === profile.id4) === index)
      .sort((left, right) => left.id4.localeCompare(right.id4));
    if (profiles.length > 12) {
      this.ui.updateLobbyHint('PARTY LIMIT · 12 PLAYERS');
      return;
    }
    if (!profiles.some((profile) => profile.id4 === this.profile?.id4)) {
      this.ui.updateLobbyHint('SAVE YOUR PLAYER PROFILE BEFORE DEPLOYING');
      return;
    }

    const match = {
      id: crypto.randomUUID(),
      mapKey: MAP_CATALOG[this.selectedMapIndex].key,
      modeKey: this.selectedModeKey,
      startAt: Date.now() + 5000,
      members: profiles.map((profile, spawnIndex) => ({
        id4: profile.id4,
        team: spawnIndex,
        spawnIndex,
      })),
    };
    this.updateNetworkPresence(0, true);
    this.ui.setDeploying(true);
    this.ui.updateLobbyHint('STARTING MATCH FOR EVERY LOBBY PLAYER…');
    this.partyStartTimeout = setTimeout(() => {
      this.partyStartTimeout = null;
      if (this.started || this.deploying) return;
      this.ui.setDeploying(false);
      this.ui.updateLobbyHint('SQUAD DID NOT RESPOND · CHECK RELAY CONNECTION');
    }, 10000);
    if (!this.network?.startMatch(match)) {
      clearTimeout(this.partyStartTimeout);
      this.partyStartTimeout = null;
      this.ui.setDeploying(false);
      this.ui.updateLobbyHint('PARTY START FAILED · CHECK CONNECTION');
    }
  }

  startPartyMatch(match) {
    if (!match || this.started || this.deploying) return;
    clearTimeout(this.partyStartTimeout);
    this.partyStartTimeout = null;
    const mapIndex = MAP_CATALOG.findIndex((map) => map.key === match.mapKey);
    const member = match.members?.find((entry) => entry.id4 === this.profile?.id4);
    if (mapIndex < 0 || !GAME_MODES[match.modeKey] || !member) {
      this.ui.updateLobbyHint('PARTY MATCH DATA INVALID · RETURN TO LOBBY');
      this.ui.setDeploying(false);
      return;
    }
    this.multiplayerMatch = match;
    this.pendingMatchSession = null;
    clearMatchSession();
    this.selectedMapIndex = mapIndex;
    this.ui.updateLobbyMap(MAP_CATALOG, match.mapKey);
    this.selectLobbyMode(match.modeKey);
    this.finishLobbyIntro();
    this.start();
  }

  restoreWeaponLoadout(session) {
    const weapons = {};
    for (const key of session.slotKeys) {
      const state = this.weaponSystem.createInventoryState(key);
      state.ammo = session.weapons[key].ammo;
      state.reserve = session.weapons[key].reserve;
      weapons[key] = state;
    }
    this.weaponSystem.slotKeys = session.slotKeys.slice();
    this.weaponSystem.inventory = weapons;
    this.weaponSystem.selectedSlot = session.selectedSlot;
    this.weaponSystem.currentKey = session.slotKeys[session.selectedSlot];
    this.weaponSystem.switchTo(this.weaponSystem.currentKey);
  }

  async resumeSavedMatch(session) {
    this.restoringMatch = true;
    this.finishLobbyIntro();
    this.ui.updateLobbyHint('RESTORING YOUR ACTIVE MATCH…');
    await this.start();
    this.restoringMatch = false;
    if (!this.started) {
      clearMatchSession();
      this.pendingMatchSession = null;
      this.startLobbyIntro();
      return;
    }

    this.matchRemaining = session.matchRemaining;
    this.player.root.position.fromArray(session.player.position);
    this.player.health = session.player.health;
    this.player.velocityY = session.player.velocityY || 0;
    this.player.onGround = session.player.onGround !== false;
    this.player.dead = session.player.dead === true;
    this.controls.yaw = session.player.yaw;
    this.controls.pitch = session.player.pitch;
    this.camera.position.set(
      this.player.root.position.x,
      this.player.root.position.y + GAME_CONFIG.PLAYER_HEIGHT,
      this.player.root.position.z,
    );
    this.camera.rotation.set(this.controls.pitch, this.controls.yaw, 0, 'YXZ');

    this.zone.radius = session.zone.radius;
    this.zone.phase = session.zone.phase;
    this.zone.phaseElapsed = session.zone.phaseElapsed;
    this.zone.damageElapsed = session.zone.damageElapsed;
    this.zone.center.fromArray(session.zone.center);
    this.zone.updateVisual();
    this.ui.updateMatch(this.matchRemaining);
    this.ui.updateZone(this.zone.radius);
    this.ui.updateHealth(this.player.health);
    this.updateTeamCounts();
    this.pendingMatchSession = null;
    if (this.player.dead) this.enterSpectatorLobby();
    this.persistMatchSession();
  }

  createMatchSession() {
    return {
      version: 1,
      mapKey: MAP_CATALOG[this.selectedMapIndex].key,
      modeKey: this.selectedModeKey,
      characterKey: this.selectedCharacterKey,
      slotKeys: this.weaponSystem.slotKeys.slice(),
      selectedSlot: this.weaponSystem.selectedSlot,
      weapons: Object.fromEntries(this.weaponSystem.slotKeys.map((key) => {
        const state = this.weaponSystem.inventory[key];
        return [key, { ammo: state.ammo, reserve: state.reserve }];
      })),
      matchRemaining: this.matchRemaining,
      player: {
        position: this.player.root.position.toArray(),
        health: this.player.health,
        yaw: this.controls.yaw,
        pitch: this.controls.pitch,
        velocityY: this.player.velocityY,
        onGround: this.player.onGround,
        dead: this.player.dead,
      },
      bots: [],
      zone: {
        radius: this.zone.radius,
        phase: this.zone.phase,
        phaseElapsed: this.zone.phaseElapsed,
        damageElapsed: this.zone.damageElapsed,
        center: this.zone.center.toArray(),
      },
    };
  }

  persistMatchSession() {
    if (this.multiplayerMatch || this.quittingToLobby
      || !this.started || this.ended || !this.player || !this.zone) return;
    try {
      writeMatchSession(this.createMatchSession());
    } catch (error) {
      console.error('Unable to save the active match for reload recovery.', error);
    }
  }

  setSettingsPaused(paused) {
    if (!this.started || this.ended) return;
    this.settingsPaused = paused;
    if (paused) {
      this.controls.clearInput();
      if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    } else if (!this.controls.touchEnabled) {
      this.controls.requestPointerLock();
    }
  }

  quitToLobby() {
    if (!this.started) return;
    if (!window.confirm('Quit this match and return to the lobby? Your operator profile will be kept.')) return;
    this.quittingToLobby = true;
    try {
      clearMatchSession();
    } catch (error) {
      this.quittingToLobby = false;
      console.error('Unable to clear the saved match before returning to the lobby.', error);
      this.ui.updateLobbyHint('COULD NOT QUIT MATCH · CHECK BROWSER STORAGE');
      return;
    }
    this.ui.closeSettings();
    if (document.pointerLockElement) document.exitPointerLock();
    location.reload();
  }

  async playLobbyDeployCutscene() {
    const padPosition = this.lobbyDeployPad.position.clone();
    const startPosition = this.camera.position.clone();
    const targetPosition = padPosition.clone().add(new THREE.Vector3(0, 2.5, 3.5));
    const duration = 1250;
    const startTime = performance.now();
    while (performance.now() - startTime < duration) {
      const progress = THREE.MathUtils.clamp((performance.now() - startTime) / duration, 0, 1);
      const eased = progress * progress * (3 - 2 * progress);
      this.camera.position.lerpVectors(startPosition, targetPosition, eased);
      this.camera.lookAt(padPosition);
      if (progress > 0.68) this.ui.setDeployFade(true);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    this.camera.position.copy(targetPosition);
    this.ui.setDeployFade(true);
  }

  startLobbyIntro() {
    if (this.introComplete) return;
    const display = this.lobbyCharacterDisplays.find(
      (item) => item.definition.key === this.selectedCharacterKey,
    );
    if (!display || this.introSkipped) {
      this.finishLobbyIntro();
      return;
    }

    this.introDisplay = display;
    this.introCharacterTarget = display.character.root.position.clone();
    this.introCharacterRotation = display.character.root.rotation.y;
    this.introCharacterStart = new THREE.Vector3(4.5, this.introCharacterTarget.y, 12);
    display.character.root.position.copy(this.introCharacterStart);
    display.character.root.rotation.y = Math.atan2(
      this.introCharacterTarget.x - this.introCharacterStart.x,
      this.introCharacterTarget.z - this.introCharacterStart.z,
    );
    display.character.play('run', true, true);

    this.introCameraStart = new THREE.Vector3(4.5, 3.2, 26);
    this.introCameraTarget = this.camera.position.clone();
    this.introLookStart = new THREE.Vector3(4.5, 2.2, 9);
    this.introLookTarget = new THREE.Vector3(4.5, 1.35, 0.5);
    this.introStartedAt = performance.now();
    this.introDuration = 4400;
    this.camera.position.copy(this.introCameraStart);
    this.camera.lookAt(this.introLookStart);
    this.controls.clearInput();
    this.ui.showIntro();
  }

  updateLobbyIntro() {
    if (!this.introActive || !this.introStartedAt) return;
    const progress = THREE.MathUtils.clamp(
      (performance.now() - this.introStartedAt) / this.introDuration,
      0,
      1,
    );
    const eased = progress * progress * (3 - 2 * progress);
    this.camera.position.lerpVectors(this.introCameraStart, this.introCameraTarget, eased);
    this.camera.lookAt(this.introLookStart.clone().lerp(this.introLookTarget, eased));
    if (this.introDisplay) {
      this.introDisplay.character.root.position.lerpVectors(
        this.introCharacterStart,
        this.introCharacterTarget,
        eased,
      );
    }
    if (progress >= 1) this.finishLobbyIntro();
  }

  skipIntro() {
    this.introSkipped = true;
    this.finishLobbyIntro();
  }

  finishLobbyIntro() {
    if (this.introComplete) return;
    this.introActive = false;
    this.introComplete = true;
    if (this.introDisplay) {
      this.introDisplay.character.root.position.copy(this.introCharacterTarget);
      this.introDisplay.character.root.rotation.y = this.introCharacterRotation;
      this.introDisplay.character.play('idle', true, true);
    }
    if (this.introCameraTarget) {
      this.camera.position.copy(this.introCameraTarget);
      this.camera.lookAt(this.introLookTarget);
      this.controls.yaw = this.camera.rotation.y;
      this.controls.pitch = this.camera.rotation.x;
    }
    this.controls.clearInput();
    this.ui.hideIntro();
  }

  confirmLobbyDeploy() {
    if (this.loading || this.introActive || this.started || this.deploying) return;
    const padPosition = this.lobbyDeployPad.position;
    const distance = Math.hypot(this.camera.position.x - padPosition.x, this.camera.position.z - padPosition.z);
    if (distance > 2.6) {
      this.ui.updateLobbyHint(`APPROACH DEPLOY PAD · ${Math.ceil(distance - 2.6)}M`);
      return;
    }
    this.launchPartyMatch();
  }

  cycleLobbyWeapon(direction) {
    const keys = Object.keys(WEAPON_CONFIG);
    const index = keys.indexOf(this.selectedWeaponKey);
    const next = (index + direction + keys.length) % keys.length;
    this.selectLobbyWeapon(keys[next]);
  }

  selectLobbyWeapon(key) {
    if (!WEAPON_CONFIG[key]) return;
    const mode = GAME_MODES[this.selectedModeKey];
    if (!mode.weaponKeys.includes(key)) {
      this.ui.updateLobbyHint(mode.weaponKeys.length ? 'PISTOL ONLY MODE · GUN LOCKED' : 'FIST ONLY MODE · GUNS DISABLED');
      return;
    }
    const existingSlot = this.weaponSystem.slotKeys.indexOf(key);
    if (existingSlot >= 0) {
      this.weaponSystem.switchSlot(existingSlot);
    } else if (!this.weaponSystem.replaceSlot(this.weaponSystem.selectedSlot, key)) {
      return;
    }
    this.selectedWeaponKey = key;
    this.ui.updateLobbyWeapon(WEAPON_CONFIG[key].label);
    this.ui.updateLoadout(this.weaponSystem.slotKeys, this.weaponSystem.selectedSlot);
    this.updateLobbyWeaponSelection();
  }

  selectLobbyLoadoutSlot(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.weaponSystem.slotKeys.length) return;
    this.weaponSystem.selectedSlot = slot;
    this.selectedWeaponKey = this.weaponSystem.slotKeys[slot];
    this.weaponSystem.switchTo(this.selectedWeaponKey);
    this.ui.updateLobbyWeapon(WEAPON_CONFIG[this.selectedWeaponKey].label);
    this.ui.updateLoadout(this.weaponSystem.slotKeys, slot);
    this.updateLobbyWeaponSelection();
  }

  selectLobbyCharacter(key) {
    const character = PLAYABLE_CHARACTERS.find((item) => item.key === key);
    if (!character) return;
    this.selectedCharacterKey = key;
    this.ui.updateLobbyCharacter(character.label);
    this.updateLobbySelectionVisuals();
    this.updateNetworkPresence(0, true);
  }

  cycleLobbyCharacter(direction) {
    if (!Number.isInteger(direction) || direction === 0) return;
    const currentIndex = PLAYABLE_CHARACTERS.findIndex(
      (character) => character.key === this.selectedCharacterKey,
    );
    const nextIndex = (currentIndex + direction + PLAYABLE_CHARACTERS.length)
      % PLAYABLE_CHARACTERS.length;
    this.selectLobbyCharacter(PLAYABLE_CHARACTERS[nextIndex].key);
  }

  selectLobbyMode(key) {
    const mode = GAME_MODES[key];
    if (!mode) return;
    this.selectedModeKey = key;
    this.activeModeConfig = mode;
    if (!this.started) {
      this.weaponSystem.weaponVisual.visible = this.weaponTestActive && mode.weaponKeys.length > 0;
    }
    this.ui.applyGameMode(mode);
    if (mode.weaponKeys.length && this.weaponSystem.inventory[this.weaponSystem.currentKey]) {
      this.ui.updateWeapon(
        this.weaponSystem.currentKey,
        this.weaponSystem.inventory[this.weaponSystem.currentKey],
      );
    }
    if (mode.weaponKeys.length
      && !mode.weaponKeys.some((weaponKey) => this.weaponSystem.slotKeys.includes(weaponKey))) {
      this.weaponSystem.replaceSlot(this.weaponSystem.selectedSlot, mode.weaponKeys[0]);
    }
    if (mode.weaponKeys.length && !mode.weaponKeys.includes(this.selectedWeaponKey)) {
      this.selectedWeaponKey = mode.weaponKeys.find(
        (weaponKey) => this.weaponSystem.slotKeys.includes(weaponKey),
      ) || mode.weaponKeys[0];
      this.weaponSystem.switchTo(this.selectedWeaponKey);
    }
    this.ui.updateLobbyMode(mode.label);
    this.ui.updateLobbyWeapon(mode.weaponKeys.length ? WEAPON_CONFIG[this.selectedWeaponKey].label : null);
    this.ui.updateLoadout(this.weaponSystem.slotKeys, this.weaponSystem.selectedSlot);
    this.updateLobbySelectionVisuals();
  }

  cycleLobbyMap(direction) {
    const next = (this.selectedMapIndex + direction + MAP_CATALOG.length) % MAP_CATALOG.length;
    this.selectLobbyMap(next);
  }

  async selectLobbyMap(index) {
    if (!Number.isInteger(index) || index < 0 || index >= MAP_CATALOG.length) return;
    this.selectedMapIndex = index;
    this.updateLobbySelectionVisuals();
    const definition = MAP_CATALOG[index];
    const token = ++this.mapLoadToken;
    this.ui.updateLobbyMap(MAP_CATALOG, definition.key);
    this.ui.updateLobbyHint('LOADING 3D MAP PREVIEW');
    try {
      const gltf = await this.assets.loadMap(definition.key);
      if (token !== this.mapLoadToken || this.started) return;
      this.updateLobbyPreview(gltf);
      this.ui.updateLobbyMap(MAP_CATALOG, definition.key);
      this.ui.updateLobbyHint('CLICK 3D RACKS, TABLE TOKENS, OR MODE PODS');
    } catch (error) {
      if (token !== this.mapLoadToken) return;
      this.ui.updateLobbyHint('MAP PREVIEW FAILED');
      console.error(`Unable to load preview for arena "${definition.key}"`, error);
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());
    const frameSeconds = this.clock.getDelta();
    const dt = Math.min(0.05, frameSeconds);
    this.weather.updatePerformance(frameSeconds);
    this.weather.update(dt);
    this.updateSunShadow();
    if (this.started && !this.ended && !this.settingsPaused) this.update(dt);
    else {
      if (!this.started && !this.spectatorMode) {
        this.weaponSystem.update(performance.now(), dt);
      }
      this.updateEntityAnimations(dt);
      this.updateLobby(dt);
      this.updateLobbyIntro();
    }
    if (this.spectatorMode && this.lobbyGroup?.visible) this.updateLobby(dt);
    this.updateNetworkPresence(dt);
    this.effects.update(dt);
    this.renderSpectatorTV(dt);
    this.renderer.render(this.scene, this.camera);
  }

  generatePlayerId() {
    return generateId4();
  }

  savePlayerProfile(nickname, id4) {
    const result = validateProfile(nickname, id4);
    if (!result.profile) {
      this.ui.showProfileError(result.error);
      return;
    }
    try {
      this.profile = saveLocalProfile(result.profile);
    } catch (error) {
      console.error('Unable to persist the local operator profile.', error);
      this.ui.showProfileError('Profile could not be saved in this browser.');
      return;
    }
    this.ui.hideProfilePrompt();
    this.connectLocalProfile(this.profile);
    this.startLobbyIntro();
  }

  connectLocalProfile(profile) {
    this.ui.updateProfileLabel(profile);
    this.network = new LobbyNetworkClient({
      wsUrl: import.meta.env.VITE_WS_URL
        || (import.meta.env.PROD ? 'wss://hadol1-lobby-relay.onrender.com' : ''),
    });
    this.network.subscribe((event) => this.handleNetworkEvent(event));
    this.network.connect(profile);
    this.updateNetworkPresence(0, true);
    this.refreshLobbyBoard();
  }

  handleNetworkEvent(event) {
    if (event.type === 'roster') {
      this.networkUsers = event.users;
      const onlineIds = new Set(this.networkUsers.map((user) => user.profile.id4));
      let teamListChanged = false;
      for (const id4 of this.teamUpIds) {
        if (!onlineIds.has(id4)) {
          this.teamUpIds.delete(id4);
          teamListChanged = true;
        }
      }
      this.syncRemoteLobbyActors();
      this.syncRemoteGameActors();
      this.updatePartyButton();
      if (teamListChanged) this.updateNetworkPresence(0, true);
      if (!this.inviteTargetId4 && this.networkUsers.length) {
        this.inviteTargetId4 = this.networkUsers[0].profile.id4;
        this.teamUpEnabled = this.teamUpIds.has(this.inviteTargetId4);
      }
    } else if (event.type === 'invitation') {
      this.inviteTargetId4 = event.invitation.profile.id4;
      this.inviteEntry = event.invitation.profile.id4;
      this.teamUpEnabled = this.teamUpIds.has(this.inviteTargetId4);
      this.inviteStatus = `INVITED BY ${event.invitation.profile.nickname}`;
    } else if (event.type === 'invite_resolved') {
      this.inviteTargetId4 = event.profile.id4;
      this.teamUpEnabled = this.teamUpIds.has(this.inviteTargetId4);
      this.inviteStatus = `CONNECTED: ${event.profile.nickname}`;
    } else if (event.type === 'delivery') {
      this.inviteStatus = `PLAYER ${event.targetId4} IS NOT ONLINE`;
    } else if (event.type === 'team' || event.type === 'team_resolved') {
      this.inviteTargetId4 = event.profile.id4;
      this.teamUpEnabled = event.enabled;
      if (event.enabled) this.teamUpIds.add(event.profile.id4);
      else this.teamUpIds.delete(event.profile.id4);
      this.inviteStatus = `GROUP ${event.enabled ? 'ON' : 'OFF'}: ${event.profile.nickname}`;
      this.updatePartyButton();
      this.updateNetworkPresence(0, true);
    } else if (event.type === 'match_start') {
      this.startPartyMatch(event.match);
    } else if (event.type === 'match_start_result' && !event.accepted) {
      this.ui.setDeploying(false);
      this.ui.updateLobbyHint(
        event.reason === 'party-member-unavailable'
          ? 'SQUAD MEMBER OFFLINE · REFRESH THE LOBBY'
          : 'PARTY START FAILED · CHECK CONNECTION',
      );
    } else if (event.type === 'loot_drop'
      && event.matchId === this.multiplayerMatch?.id) {
      this.addPickup(event.pickup);
    } else if (event.type === 'pickup_collected') {
      this.handlePickupCollected(event);
    } else if (event.type === 'damage'
      && event.matchId === this.multiplayerMatch?.id
      && this.player && !this.player.dead) {
      this.player.takeDamage(event.amount);
      this.updateNetworkPresence(0, true);
    }
    this.refreshLobbyBoard();
  }

  updatePartyButton() {
    this.ui.updatePartySize(1 + this.networkUsers.filter(
      (user) => user.state.state === 'lobby',
    ).length);
  }

  syncRemoteLobbyActors() {
    if (!this.lobbyGroup || !this.assets?.playableCharacters) return;
    const remoteUsers = this.networkUsers
      .filter((user) => ['lobby', 'spectating'].includes(user.state.state))
      .sort((left, right) => left.profile.id4.localeCompare(right.profile.id4));
    const activeIds = new Set(remoteUsers.map((user) => user.profile.id4));

    for (const [id4, actor] of this.remoteLobbyActors) {
      if (activeIds.has(id4)) continue;
      this.removeRemoteLobbyActor(actor);
      this.remoteLobbyActors.delete(id4);
    }

    const localPosition = new THREE.Vector3(
      this.camera.position.x,
      this.camera.position.y - 1.6,
      this.camera.position.z,
    );
    for (let index = 0; index < remoteUsers.length; index += 1) {
      const user = remoteUsers[index];
      const character = PLAYABLE_CHARACTERS.find(
        (item) => item.key === user.state.characterKey,
      ) || PLAYABLE_CHARACTERS[0];
      const characterAsset = this.assets.playableCharacters[character.assetKey]
        || this.assets.animatedBase;
      let actor = this.remoteLobbyActors.get(user.profile.id4);
      if (!actor || actor.characterKey !== character.key || actor.entity.asset !== characterAsset) {
        if (actor) this.removeRemoteLobbyActor(actor);
        actor = this.createRemoteLobbyActor(user, character);
        this.remoteLobbyActors.set(user.profile.id4, actor);
      } else if (actor.nickname !== user.profile.nickname) {
        actor.nickname = user.profile.nickname;
        this.setLobbyLabel(actor.label, `${user.profile.nickname} · ${user.profile.id4}`);
      }

      const position = user.state.position;
      const target = position
        ? new THREE.Vector3(position.x, Math.max(0, position.y - 1.6), position.z)
        : new THREE.Vector3();
      if (!position || target.distanceToSquared(localPosition) < 4) {
        const row = Math.floor(index / 5);
        const columns = Math.min(5, remoteUsers.length - row * 5);
        const column = index % 5;
        target.set(
          4.5 + (column - (columns - 1) / 2) * 1.25,
          0,
          12.5 - row * 1.6,
        );
      }
      actor.targetPosition.copy(target);
      actor.targetYaw = user.state.yaw;
      actor.animation = user.state.animation;
      actor.moving = user.state.moving;
      actor.sprinting = user.state.sprinting;
      actor.crouching = user.state.crouching;
      actor.aiming = user.state.aiming;
    }
  }

  syncRemoteGameActors() {
    if (!this.started || !this.multiplayerMatch || !this.assets?.playableCharacters) return;
    const remoteUsers = this.networkUsers.filter((user) => (
      user.state.state === 'game'
      && user.state.matchId === this.multiplayerMatch.id
      && user.state.mapKey === MAP_CATALOG[this.selectedMapIndex].key
    ));
    const activeIds = new Set(remoteUsers.map((user) => user.profile.id4));

    for (const [id4, actor] of this.remoteGameActors) {
      if (activeIds.has(id4)) continue;
      this.removeRemoteGameActor(actor);
      this.remoteGameActors.delete(id4);
    }

    for (const user of remoteUsers) {
      const character = PLAYABLE_CHARACTERS.find(
        (item) => item.key === user.state.characterKey,
      ) || PLAYABLE_CHARACTERS[0];
      let actor = this.remoteGameActors.get(user.profile.id4);
      if (!actor || actor.characterKey !== character.key) {
        if (actor) this.removeRemoteGameActor(actor);
        actor = this.createRemoteGameActor(user, character);
        this.remoteGameActors.set(user.profile.id4, actor);
      }

      if (actor.nickname !== user.profile.nickname) {
        actor.nickname = user.profile.nickname;
        this.setLobbyLabel(actor.label, `${user.profile.nickname} · ${user.profile.id4}`);
      }
      actor.entity.team = user.state.team;
      actor.entity.health = user.state.health;
      actor.targetYaw = user.state.yaw;
      actor.targetPitch = user.state.pitch;
      actor.animation = user.state.animation;
      actor.moving = user.state.moving;
      actor.crouching = user.state.crouching;
      actor.sprinting = user.state.sprinting;
      actor.aiming = user.state.aiming;
      actor.covered = user.state.covered;
      actor.onGround = user.state.onGround;
      if (user.state.position) {
        actor.targetPosition.set(
          user.state.position.x,
          user.state.position.y,
          user.state.position.z,
        );
      }

      if (actor.entity.dead !== user.state.dead) {
        actor.entity.dead = user.state.dead;
        actor.entity.hitbox.visible = !user.state.dead;
        actor.entity.headHitbox.visible = !user.state.dead;
        actor.entity.root.userData.dead = user.state.dead;
        actor.entity.root.visible = true;
        if (user.state.dead) actor.entity.play('death', false, true);
      }
      if (actor.weaponKey !== user.state.weaponKey && WEAPON_CONFIG[user.state.weaponKey]) {
        actor.entity.detachWeapon();
        actor.entity.attachWeapon(this.weaponSystem.createWeaponModel(user.state.weaponKey));
        actor.weaponKey = user.state.weaponKey;
      }
    }
  }

  createRemoteGameActor(user, character) {
    const entity = new CharacterEntity(
      this,
      user.state.team,
      false,
      this.assets.playableCharacters[character.assetKey],
    );
    entity.model.scale.setScalar(1);
    const size = this.getCharacterGeometryBounds(entity.model).getSize(new THREE.Vector3());
    if (size.y > 0) entity.model.scale.setScalar(1.8 / size.y);
    entity.root.name = `remote_game_player_${user.profile.id4}`;
    entity.remoteProfileId = user.profile.id4;
    const weaponKey = WEAPON_CONFIG[user.state.weaponKey] ? user.state.weaponKey : 'pistol';
    entity.attachWeapon(this.weaponSystem.createWeaponModel(weaponKey));
    const label = this.createLobbyLabel(`${user.profile.nickname} · ${user.profile.id4}`, 2.8, 24);
    label.position.y = 2.25;
    entity.root.add(label);

    const member = this.multiplayerMatch.members.find(
      (entry) => entry.id4 === user.profile.id4,
    );
    const spawn = member
      ? this.getArenaSpawn(member.spawnIndex, this.multiplayerMatch.members.length, member.team)
      : new THREE.Vector3();
    const position = user.state.position
      ? new THREE.Vector3(user.state.position.x, user.state.position.y, user.state.position.z)
      : spawn;
    entity.root.position.copy(position);
    entity.root.rotation.y = user.state.yaw;
    entity.health = user.state.health;
    entity.team = user.state.team;
    entity.dead = user.state.dead;
    entity.hitbox.visible = !entity.dead;
    entity.headHitbox.visible = !entity.dead;
    entity.root.userData.dead = entity.dead;
    if (entity.dead) entity.play('death', false, true);
    this.scene.add(entity.root);
    this.raycastTargets.push(...entity.hitboxes);
    return {
      entity,
      label,
      nickname: user.profile.nickname,
      characterKey: character.key,
      weaponKey,
      targetPosition: position.clone(),
      targetYaw: user.state.yaw,
      targetPitch: user.state.pitch,
      animation: user.state.animation,
      moving: user.state.moving,
      crouching: user.state.crouching,
      sprinting: user.state.sprinting,
      aiming: user.state.aiming,
      covered: user.state.covered,
      onGround: user.state.onGround,
      lastAnimation: '',
    };
  }

  removeRemoteGameActor(actor) {
    actor.entity.root.removeFromParent();
    this.raycastTargets = this.raycastTargets.filter(
      (target) => !actor.entity.hitboxes.includes(target),
    );
    for (const hitbox of actor.entity.hitboxes) {
      hitbox.geometry.dispose();
      hitbox.material.dispose();
    }
    actor.label.material.map?.dispose();
    actor.label.material.dispose();
  }

  updateRemoteGameActors(dt) {
    const amount = Math.min(1, dt * 15);
    for (const actor of this.remoteGameActors.values()) {
      actor.entity.root.position.lerp(actor.targetPosition, amount);
      const yawDelta = Math.atan2(
        Math.sin(actor.targetYaw - actor.entity.root.rotation.y),
        Math.cos(actor.targetYaw - actor.entity.root.rotation.y),
      );
      actor.entity.root.rotation.y += yawDelta * amount;
      if (actor.entity.dead) {
        actor.entity.update(dt);
        continue;
      }

      const action = actor.animation;
      if (['shoot', 'reload', 'jump', 'fall', 'land'].includes(action)) {
        if (actor.lastAnimation !== action) actor.entity.play(action, false, true);
      }
      else if (actor.covered) actor.entity.playCover(actor.moving);
      else if (actor.crouching) actor.entity.play('crouch', true);
      else if (action === 'run' || (actor.moving && actor.sprinting)) actor.entity.play('run', true);
      else if (action === 'walk' || actor.moving) actor.entity.play('walk', true);
      else if (action === 'aim' || actor.aiming) actor.entity.playCombat(false, true);
      else actor.entity.playCombat(false, false);
      if (action === 'shoot') this.showRemoteShot(actor);
      actor.lastAnimation = action;
      actor.entity.update(dt);
    }
  }

  showRemoteShot(actor) {
    const now = performance.now();
    const fireRate = WEAPON_CONFIG[actor.weaponKey]?.fireRate || 5;
    if (now - (actor.lastShotEffectAt || 0) < 1000 / fireRate) return;
    actor.lastShotEffectAt = now;

    const yaw = actor.entity.root.rotation.y;
    const pitch = actor.targetPitch || 0;
    const forward = new THREE.Vector3(
      Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      Math.cos(yaw) * Math.cos(pitch),
    );
    const origin = actor.entity.root.position.clone()
      .add(new THREE.Vector3(0, 1.3, 0))
      .addScaledVector(forward, 0.35);
    this.effects.addTracer(
      origin,
      origin.clone().addScaledVector(forward, 24),
      0xffb347,
    );
  }

  createRemoteLobbyActor(user, character) {
    const entity = new CharacterEntity(
      this,
      0,
      false,
      this.assets.playableCharacters[character.assetKey] || this.assets.animatedBase,
    );
    for (const hitbox of entity.hitboxes) {
      entity.root.remove(hitbox);
      hitbox.geometry.dispose();
      hitbox.material.dispose();
    }
    entity.model.scale.setScalar(1);
    const size = this.getCharacterGeometryBounds(entity.model).getSize(new THREE.Vector3());
    if (size.y > 0) entity.model.scale.setScalar(1.8 / size.y);
    entity.root.name = `remote_lobby_player_${user.profile.id4}`;
    const label = this.createLobbyLabel(`${user.profile.nickname} · ${user.profile.id4}`, 2.4, 24);
    label.position.y = 2.25;
    entity.root.add(label);
    this.lobbyGroup.add(entity.root);
    return {
      entity,
      label,
      nickname: user.profile.nickname,
      characterKey: character.key,
      targetPosition: new THREE.Vector3(),
      targetYaw: user.state.yaw,
      animation: user.state.animation,
      moving: user.state.moving,
      sprinting: user.state.sprinting,
      crouching: user.state.crouching,
      aiming: user.state.aiming,
    };
  }

  getCharacterGeometryBounds(model) {
    model.updateMatrixWorld(true);
    const bounds = new THREE.Box3();
    model.traverse((object) => {
      if (!object.isMesh) return;
      if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
      bounds.union(object.geometry.boundingBox.clone().applyMatrix4(object.matrixWorld));
    });
    return bounds;
  }

  removeRemoteLobbyActor(actor) {
    actor.entity.root.removeFromParent();
    actor.label.material.map?.dispose();
    actor.label.material.dispose();
  }

  updateRemoteLobbyActors(dt) {
    const amount = Math.min(1, dt * 12);
    for (const actor of this.remoteLobbyActors.values()) {
      actor.entity.root.position.lerp(actor.targetPosition, amount);
      const yawDelta = Math.atan2(
        Math.sin(actor.targetYaw - actor.entity.root.rotation.y),
        Math.cos(actor.targetYaw - actor.entity.root.rotation.y),
      );
      actor.entity.root.rotation.y += yawDelta * amount;
      if (actor.crouching || actor.animation === 'crouch') actor.entity.play('crouch', true);
      else if (actor.animation === 'run' || (actor.moving && actor.sprinting)) {
        actor.entity.play('run', true);
      } else if (actor.animation === 'walk' || actor.moving) actor.entity.play('walk', true);
      else if (actor.animation === 'aim' || actor.aiming) actor.entity.playCombat(false, true);
      else actor.entity.playCombat(false, false);
      actor.entity.update(dt);
    }
  }

  refreshLobbyBoard() {
    if (!this.lobbyBoardCanvas || !this.profile) return;
    const context = this.lobbyBoardCanvas.getContext('2d');
    const width = this.lobbyBoardCanvas.width;
    const height = this.lobbyBoardCanvas.height;
    const background = context.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, '#071827');
    background.addColorStop(0.55, '#0b2130');
    background.addColorStop(1, '#101927');
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    context.strokeStyle = '#28c6ef';
    context.lineWidth = 5;
    context.strokeRect(14, 14, width - 28, height - 28);
    context.fillStyle = '#0c2b3c';
    context.fillRect(18, 18, width - 36, 82);
    context.fillStyle = '#bdeeff';
    context.font = 'bold 60px sans-serif';
    context.fillText('OM UNIVERSE  /  SQUAD LINK', 44, 57);
    context.fillStyle = this.network?.connected ? '#86efac' : '#fbbf24';
    context.font = 'bold 30px monospace';
    context.textAlign = 'right';
    context.fillText(this.network?.connected ? 'LOCAL LINK ONLINE' : 'LINK OFFLINE', width - 48, 57);
    context.textAlign = 'left';

    context.fillStyle = 'rgba(5, 15, 25, 0.88)';
    context.fillRect(36, 118, 526, 424);
    context.fillRect(582, 118, 662, 424);
    context.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    context.lineWidth = 2;
    context.strokeRect(36, 118, 526, 424);
    context.strokeRect(582, 118, 662, 424);

    context.fillStyle = '#6bdcf6';
    context.font = 'bold 32px sans-serif';
    context.fillText('OPERATOR', 62, 157);
    context.fillStyle = '#f4faff';
    context.font = 'bold 48px sans-serif';
    context.fillText(this.profile.nickname, 62, 202, 350);
    context.fillStyle = '#a8bed0';
    context.font = '28px monospace';
    context.fillText(`PLAYER ID  ${this.profile.id4}`, 62, 234);
    context.fillStyle = '#6bdcf6';
    context.font = 'bold 34px sans-serif';
    context.fillText('INVITE BY FOUR-DIGIT ID', 62, 287);

    const target = this.inviteEntry.padEnd(4, '_');
    for (let index = 0; index < 4; index += 1) {
      const boxX = 62 + index * 112;
      context.fillStyle = '#102b3c';
      context.fillRect(boxX, 307, 94, 88);
      context.strokeStyle = index < this.inviteEntry.length ? '#55e6bd' : '#3183a0';
      context.lineWidth = 3;
      context.strokeRect(boxX, 307, 94, 88);
      context.fillStyle = index < this.inviteEntry.length ? '#f5ffff' : '#668295';
      context.font = 'bold 62px monospace';
      context.textAlign = 'center';
      context.fillText(target[index], boxX + 47, 367);
    }
    context.textAlign = 'left';
    context.fillStyle = '#92a9ba';
    context.font = '26px sans-serif';
    context.fillText('USE THE 3D KEYPAD BELOW TO ENTER A PLAYER ID', 62, 426, 470);
    context.fillStyle = '#9cf2c3';
    context.font = 'bold 30px sans-serif';
    context.fillText(this.inviteStatus.slice(0, 52), 62, 475, 470);
    context.fillStyle = this.teamUpEnabled ? '#86efac' : '#b5c3ce';
    context.font = 'bold 30px sans-serif';
    context.fillText(`TEAM-UP  /  ${this.teamUpEnabled ? 'ACTIVE' : 'INACTIVE'}`, 62, 514);

    context.fillStyle = '#6bdcf6';
    context.font = 'bold 34px sans-serif';
    context.fillText('AVAILABLE OPERATORS', 612, 158);
    context.textAlign = 'right';
    context.fillStyle = '#d7e8f4';
    context.font = 'bold 28px monospace';
    context.fillText(`${this.networkUsers.length} ONLINE`, 1214, 158);
    context.textAlign = 'left';
    const online = this.networkUsers.slice(0, 4);
    online.forEach((user, index) => {
      const rowY = 184 + index * 82;
      context.fillStyle = index === 0 ? '#103344' : '#0b1c29';
      context.fillRect(610, rowY, 604, 68);
      context.fillStyle = '#52e1ad';
      context.fillRect(626, rowY + 18, 10, 32);
      context.fillStyle = '#f4faff';
      context.font = 'bold 38px sans-serif';
      context.fillText(user.profile.nickname, 656, rowY + 31, 360);
      context.fillStyle = '#92a9ba';
      context.font = '26px monospace';
      context.fillText(`ID ${user.profile.id4}`, 656, rowY + 55);
      context.textAlign = 'right';
      context.fillStyle = '#7ce4ff';
      context.font = 'bold 22px monospace';
      context.fillText(user.state?.state?.toUpperCase() || 'LOBBY', 1196, rowY + 40);
      context.textAlign = 'left';
    });
    if (!online.length) {
      context.fillStyle = '#a8bed0';
      context.font = 'bold 34px sans-serif';
      context.fillText('NO OPERATORS ONLINE', 628, 244);
      context.font = '26px sans-serif';
      context.fillStyle = '#70899b';
      context.fillText('INVITE A FRIEND USING THEIR FOUR-DIGIT ID', 628, 284);
    }

    context.fillStyle = '#7f9caf';
    context.font = '26px monospace';
    context.fillText('INVITE  ·  SEND A SQUAD REQUEST     GROUP  ·  TOGGLE TEAM-UP', 42, 594);
    context.fillStyle = '#28c6ef';
    context.fillRect(42, 610, width - 84, 3);
    this.lobbyBoardTexture.needsUpdate = true;
  }

  updateNetworkPresence(dt = 0, force = false) {
    if (!this.network || !this.profile) return;
    this.networkStateTimer -= dt;
    if (!force && this.networkStateTimer > 0) return;
    this.networkStateTimer = this.multiplayerMatch ? 0.05 : 0.2;
    const position = this.started
      ? this.player?.root.position
      : this.camera.position;
    const now = performance.now();
    const moving = Boolean(this.controls.moveForward || this.controls.moveRight);
    const characterYaw = !this.started
      ? this.controls.yaw
      : this.coverMode && this.player
        ? this.player.root.rotation.y
        : this.controls.yaw + Math.PI;
    const airborne = !this.playerOnGround
      || (this.activeModeConfig?.flight && (this.controls.flyUp || this.controls.flyDown));
    const animation = this.player?.dead
      ? 'idle'
      : now < this.networkActionUntil
        ? this.networkAction
        : airborne
          ? this.playerVelocityY > 0 ? 'jump' : 'fall'
          : this.controls.crouch || this.coverMode
            ? 'crouch'
            : moving ? this.controls.sprint ? 'run' : 'walk'
              : this.controls.ads ? 'aim' : 'idle';
    this.network.setState({
      state: this.started ? this.spectatorMode ? 'spectating' : 'game' : 'lobby',
      mapKey: this.started ? MAP_CATALOG[this.selectedMapIndex].key : null,
      position: position ? { x: position.x, y: position.y, z: position.z } : null,
      yaw: Math.atan2(Math.sin(characterYaw), Math.cos(characterYaw)),
      pitch: this.controls.pitch,
      teamUp: this.teamUpIds.size > 0,
      characterKey: this.selectedCharacterKey,
      matchId: this.started ? this.multiplayerMatch?.id || null : null,
      team: this.player?.team ?? 0,
      health: this.player?.health ?? GAME_CONFIG.PLAYER_MAX_HEALTH,
      dead: Boolean(this.player?.dead),
      moving,
      crouching: this.controls.crouch || this.coverMode,
      sprinting: this.controls.sprint,
      aiming: this.controls.ads,
      covered: this.coverMode,
      onGround: !airborne,
      weaponKey: this.weaponSystem.currentKey,
      animation,
    });
  }

  setNetworkAction(action, duration = 220) {
    this.networkAction = action;
    this.networkActionUntil = performance.now() + duration;
  }

  buildLobby() {
    this.scene.background.set(0x080e17);
    this.lobbyGroup = new THREE.Group();
    this.lobbyGroup.name = '3d_loadout_lobby';
    this.scene.add(this.lobbyGroup);

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(44, 38),
      new THREE.MeshStandardMaterial({ color: 0x111a25, roughness: 0.74, metalness: 0.3 }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(3, -0.03, -1);
    floor.receiveShadow = true;
    this.lobbyGroup.add(floor);
    this.lobbyCollisionObjects = [floor];
    const grid = new THREE.GridHelper(40, 40, 0x1e7993, 0x172b3b);
    grid.position.set(3, 0.01, -1);
    this.lobbyGroup.add(grid);

    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x111923, roughness: 0.86, metalness: 0.25 });
    const backWallSegments = [
      { width: 16.7, x: -10.65 },
      { width: 13.7, x: 18.15 },
    ];
    for (const segment of backWallSegments) {
      const backWall = new THREE.Mesh(
        new THREE.BoxGeometry(segment.width, 12, 0.55),
        wallMaterial,
      );
      backWall.position.set(segment.x, 6, -11);
      this.lobbyGroup.add(backWall);
      this.lobbyCollisionObjects.push(backWall);
    }
    const importedRoom = this.assets.lobbyRoom.scene.clone(true);
    importedRoom.name = 'poly-pizza-cockpit-lobby-interior';
    importedRoom.position.set(4.5, 0, -17);
    importedRoom.scale.setScalar(1.1);
    importedRoom.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    this.lobbyGroup.add(importedRoom);
    this.lobbyCollisionObjects.push(importedRoom);
    const cockpitKeyLight = new THREE.PointLight(0xbde8ff, 18, 22, 2);
    cockpitKeyLight.position.set(4.5, 6, -9.2);
    this.lobbyGroup.add(cockpitKeyLight);
    const cockpitFillLight = new THREE.PointLight(0xffc981, 10, 16, 2);
    cockpitFillLight.position.set(4.5, 3.2, -13.5);
    this.lobbyGroup.add(cockpitFillLight);
    for (const x of [-19, 25]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.55, 12, 22), wallMaterial);
      sideWall.position.set(x, 6, -1);
      this.lobbyGroup.add(sideWall);
      this.lobbyCollisionObjects.push(sideWall);
    }

    const cyanMaterial = new THREE.MeshStandardMaterial({
      color: 0x0d3345,
      emissive: 0x0b7ba2,
      emissiveIntensity: 1.35,
      metalness: 0.55,
      roughness: 0.32,
    });
    const orangeMaterial = new THREE.MeshStandardMaterial({
      color: 0x3a2411,
      emissive: 0x9a4c10,
      emissiveIntensity: 0.7,
      metalness: 0.4,
      roughness: 0.42,
    });
    for (const [x, material] of [[-13, cyanMaterial], [19, orangeMaterial]]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 10, 0.16), material);
      strip.position.set(x, 5, -10.62);
      this.lobbyGroup.add(strip);
    }

    const rackTop = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.14, 1.2), cyanMaterial);
    rackTop.rotation.y = Math.PI / 2;
    rackTop.position.set(21.3, 1.0, -1.15);
    this.lobbyGroup.add(rackTop);
    this.lobbyCollisionObjects.push(rackTop);
    const rackBack = new THREE.Mesh(new THREE.BoxGeometry(12.4, 2.4, 0.12), wallMaterial);
    rackBack.rotation.y = Math.PI / 2;
    rackBack.position.set(22.15, 2.2, -1.15);
    this.lobbyGroup.add(rackBack);
    this.lobbyCollisionObjects.push(rackBack);

    const keys = Object.keys(WEAPON_CONFIG);
    for (let i = 0; i < keys.length; i += 1) {
      const key = keys[i];
      const z = 3.5 - i * 1.86;
      const base = new THREE.Mesh(
        new THREE.BoxGeometry(1.05, 0.28, 1.58),
        new THREE.MeshStandardMaterial({ color: 0x172432, roughness: 0.46, metalness: 0.52 }),
      );
      base.position.set(21.3, 1.2, z);
      this.lobbyGroup.add(base);
      this.lobbyCollisionObjects.push(base);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, 1.32), cyanMaterial.clone());
      accent.position.set(20.74, 1.35, z);
      this.lobbyGroup.add(accent);

      this.createLobbyWeaponDisplay(key, z);
      this.lobbyWeaponSlots.push({ key, base, accent });
      const label = this.createLobbyLabel(WEAPON_CONFIG[key].label.toUpperCase(), 1.55, 27);
      label.position.set(20.55, 2.62, z + 0.7);
      this.lobbyGroup.add(label);
    }

    const tableBase = new THREE.Mesh(
      new THREE.CylinderGeometry(2.35, 2.7, 1.12, 48),
      new THREE.MeshStandardMaterial({ color: 0x111c29, roughness: 0.38, metalness: 0.68 }),
    );
    tableBase.position.set(4.5, 0.68, 0.5);
    this.lobbyGroup.add(tableBase);
    this.lobbyCollisionObjects.push(tableBase);
    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(4.0, 3.9, 0.2, 64),
      new THREE.MeshStandardMaterial({
        color: 0x172936,
        emissive: 0x062b3c,
        emissiveIntensity: 0.62,
        roughness: 0.24,
        metalness: 0.72,
      }),
    );
    tableTop.position.set(4.5, 1.28, 0.5);
    tableTop.receiveShadow = true;
    this.lobbyGroup.add(tableTop);
    this.lobbyCollisionObjects.push(tableTop);

    this.lobbyDial = new THREE.Group();
    this.lobbyDial.position.set(4.5, 1.43, 0.5);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(3.55, 0.075, 12, 120), cyanMaterial);
    ring.rotation.x = Math.PI / 2;
    this.lobbyDial.add(ring);
    const dialMarkers = new THREE.Group();
    for (let i = 0; i < MAP_CATALOG.length; i += 1) {
      const marker = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.12, 0.9),
        i === 0 ? new THREE.MeshStandardMaterial({ color: 0x46f2a0, emissive: 0x19b969, emissiveIntensity: 1.4 }) : cyanMaterial,
      );
      const angle = (i / MAP_CATALOG.length) * Math.PI * 2;
      marker.position.set(Math.sin(angle) * 3.52, 0, Math.cos(angle) * 3.52);
      marker.rotation.y = angle;
      marker.userData.lobbyInteraction = { type: 'map', key: MAP_CATALOG[i].key };
      dialMarkers.add(marker);
      this.lobbyInteractables.push(marker);
      this.lobbyMapMarkers.push({ key: MAP_CATALOG[i].key, marker });
      const label = this.createLobbyLabel(MAP_CATALOG[i].label, 2.8);
      label.position.set(Math.sin(angle) * 2.72, 0.18, Math.cos(angle) * 2.72);
      dialMarkers.add(label);
    }
    this.lobbyDial.add(dialMarkers);
    this.lobbyGroup.add(this.lobbyDial);

    for (let i = 0; i < PLAYABLE_CHARACTERS.length; i += 1) {
      const definition = PLAYABLE_CHARACTERS[i];
      const position = new THREE.Vector3(
        3.3 + (i - (PLAYABLE_CHARACTERS.length - 1) / 2) * 1.65,
        0,
        7.5,
      );
      const stand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.72, 0.34, 32),
        new THREE.MeshStandardMaterial({ color: 0x162635, emissive: 0x07121b, metalness: 0.64, roughness: 0.34 }),
      );
      stand.position.set(position.x, 0.17, position.z);
      stand.userData.lobbyInteraction = { type: 'character', key: definition.key };
      this.lobbyGroup.add(stand);
      this.lobbyCollisionObjects.push(stand);
      const standRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.6, 0.045, 10, 48),
        cyanMaterial.clone(),
      );
      standRing.rotation.x = Math.PI / 2;
      standRing.position.set(position.x, 0.37, position.z);
      this.lobbyGroup.add(standRing);

      const characterPosition = new THREE.Vector3(position.x, 0.36, position.z);
      const characterYaw = Math.atan2(
        this.camera.position.x - position.x,
        this.camera.position.z - position.z,
      );
      const characterAsset = this.assets.playableCharacters[definition.assetKey]
        || this.assets.animatedBase;
      const character = this.createLobbyCharacterEntity(
        definition,
        characterPosition,
        characterYaw,
        characterAsset,
      );
      this.lobbyInteractables.push(character.root, stand);
      const label = this.createLobbyLabel(definition.label, 1.5);
      label.position.set(position.x, 2.7, position.z);
      this.lobbyGroup.add(label);
      this.lobbyCharacterDisplays.push({
        definition,
        character,
        stand,
        standRing,
        position: characterPosition,
      });
    }

    const modeHub = new THREE.Vector3(12, 0, 0.5);
    const modeKeys = Object.keys(GAME_MODES);
    for (let i = 0; i < modeKeys.length; i += 1) {
      const key = modeKeys[i];
      const angle = -Math.PI / 2 + i * (Math.PI * 2 / modeKeys.length);
      const position = new THREE.Vector3(
        modeHub.x + Math.cos(angle) * 3.2,
        0,
        modeHub.z + Math.sin(angle) * 3.2,
      );
      const material = new THREE.MeshStandardMaterial({
        color: 0x172b3b,
        emissive: 0x062536,
        emissiveIntensity: 0.45,
        metalness: 0.55,
        roughness: 0.3,
      });
      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.88, 0.36, 28), material);
      pod.position.set(position.x, 0.18, position.z);
      pod.userData.lobbyInteraction = { type: 'mode', key };
      this.lobbyGroup.add(pod);
      this.lobbyCollisionObjects.push(pod);
      const stem = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075, 0.11, 0.54, 12),
        cyanMaterial.clone(),
      );
      stem.position.set(position.x, 0.61, position.z);
      this.lobbyGroup.add(stem);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 0),
        new THREE.MeshStandardMaterial({ color: 0x6ee7b7, emissive: 0x0b755b, emissiveIntensity: 0.75, metalness: 0.4 }),
      );
      crystal.position.set(position.x, 1.03, position.z);
      crystal.userData.lobbyInteraction = { type: 'mode', key };
      this.lobbyGroup.add(crystal);
      const label = this.createLobbyLabel(GAME_MODES[key].label, 1.9);
      label.position.set(position.x, 1.75, position.z);
      this.lobbyGroup.add(label);
      this.lobbyModePods.push({ key, pod, crystal });
      this.lobbyInteractables.push(pod, crystal);
    }

    const deployBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.3, 0.42, 48),
      new THREE.MeshStandardMaterial({ color: 0x203321, emissive: 0x15803d, emissiveIntensity: 0.9, metalness: 0.58, roughness: 0.28 }),
    );
    deployBase.position.set(9, 0.21, 7);
    deployBase.userData.lobbyInteraction = { type: 'deploy' };
    this.lobbyGroup.add(deployBase);
    this.lobbyCollisionObjects.push(deployBase);
    this.lobbyDeployPad = deployBase;
    this.lobbyDeployRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.075, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0x86efac, emissive: 0x22c55e, emissiveIntensity: 1.4, metalness: 0.48 }),
    );
    this.lobbyDeployRing.rotation.x = Math.PI / 2;
    this.lobbyDeployRing.position.set(9, 0.46, 7);
    this.lobbyDeployRing.userData.lobbyInteraction = { type: 'deploy' };
    this.lobbyGroup.add(this.lobbyDeployRing);
    const deployLabel = this.createLobbyLabel('DEPLOY · CLICK OR E', 1.8);
    deployLabel.position.set(9, 1.3, 7);
    this.lobbyGroup.add(deployLabel);
    this.lobbyInteractables.push(deployBase, this.lobbyDeployRing);

    const tableLights = new THREE.PointLight(0x38bdf8, 9, 12, 2);
    tableLights.position.set(4.5, 3.0, 0.5);
    this.lobbyGroup.add(tableLights);
    const rackLight = new THREE.PointLight(0x4ade80, 20, 20, 2);
    rackLight.position.set(18.9, 4.5, -1.15);
    this.lobbyGroup.add(rackLight);
    const rackFill = new THREE.PointLight(0xc9f2ff, 14, 15, 2);
    rackFill.position.set(19.2, 2.4, -1.15);
    this.lobbyGroup.add(rackFill);

    this.buildLobbySocialStation();
    this.buildLobbySpectatorTV();
    this.buildLobbySpectatorSeats();
    this.camera.position.set(4.5, 2.2, 17);
    this.camera.lookAt(4.5, 1.35, 0.5);
    this.lobbyCameraTarget = new THREE.Vector3(4.5, 1.35, 0.5);
    this.controls.yaw = this.camera.rotation.y;
    this.controls.pitch = this.camera.rotation.x;
    this.camera.rotation.order = 'YXZ';
    this.camera.fov = 58;
    this.camera.updateProjectionMatrix();
    this.lobbyPointerDown = null;
    this.canvas.addEventListener('pointerdown', (event) => {
      if (this.loading || this.introActive || (this.started && !this.spectatorMode)
        || event.target !== this.canvas) return;
      this.lobbyPointerDown = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
        type: event.pointerType,
      };
      this.canvas.setPointerCapture(event.pointerId);
      const interaction = this.getLobbyInteractionAt(event.clientX, event.clientY);
      if (interaction?.type === 'map') {
        this.lobbyDialPointer = { id: event.pointerId, x: event.clientX };
        if (event.pointerType === 'touch') this.controls.touchLookPointer = null;
      }
    });
    this.canvas.addEventListener('pointermove', (event) => {
      const gesture = this.lobbyPointerDown;
      if (!gesture || gesture.id !== event.pointerId) return;
      const dx = event.clientX - gesture.lastX;
      const dy = event.clientY - gesture.lastY;
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 5) {
        gesture.moved = true;
      }
      if (!gesture.moved) return;
      if (this.lobbyDialPointer?.id === event.pointerId) {
        this.lobbyDial.rotation.y += dx * 0.012;
        this.lobbyDialPointer.x = event.clientX;
      } else if (gesture.type !== 'touch') {
        this.controls.yaw -= dx * 0.004;
        this.controls.pitch = THREE.MathUtils.clamp(this.controls.pitch - dy * 0.004, -1.2, 1.2);
      }
      gesture.lastX = event.clientX;
      gesture.lastY = event.clientY;
    });
    const releaseLobbyPointer = (event) => {
      const gesture = this.lobbyPointerDown;
      if (gesture?.id === event.pointerId && !gesture.moved) {
        const interaction = this.getLobbyInteractionAt(event.clientX, event.clientY);
        this.handleLobbyInteraction(interaction);
      }
      if (gesture?.id === event.pointerId) this.lobbyPointerDown = null;
      if (this.lobbyDialPointer?.id === event.pointerId) this.lobbyDialPointer = null;
    };
    this.canvas.addEventListener('pointerup', releaseLobbyPointer);
    this.canvas.addEventListener('pointercancel', releaseLobbyPointer);
    this.updateLobbySelectionVisuals();
    this.lobbyPhysics?.dispose();
    this.lobbyPhysics = new MapPhysics().build(this.lobbyCollisionObjects);
    this.mapCollisionMeshes = this.lobbyPhysics.colliders.map(({ mesh }) => mesh);
    const lobbyMeshes = [];
    this.lobbyGroup.traverse((object) => {
      if (object.isMesh) lobbyMeshes.push(object);
    });
    this.raycastTargets = [...this.mapCollisionMeshes, ...lobbyMeshes];
    const lobbyFloor = this.lobbyPhysics.getFloorY(
      this.camera.position.x,
      this.camera.position.z,
      this.lobbyPhysics.groundReferenceY,
      1.2,
    );
    if (lobbyFloor === null) throw new Error('Lobby spawn has no valid floor hit.');
    this.camera.position.y = lobbyFloor + 1.6;
  }

  getLobbyInteractionAt(clientX, clientY) {
    const bounds = this.canvas.getBoundingClientRect();
    this.lobbyPointer.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    this.lobbyRaycaster.setFromCamera(this.lobbyPointer, this.camera);
    const hit = this.lobbyRaycaster.intersectObjects(this.lobbyInteractables, true)[0];
    let target = hit?.object;
    while (target && !target.userData.lobbyInteraction) target = target.parent;
    return target?.userData.lobbyInteraction || null;
  }

  handleLobbyInteraction(interaction) {
    if (!interaction) return;
    if (interaction.type === 'weapon') this.selectLobbyWeapon(interaction.key);
    else if (interaction.type === 'map') {
      this.selectLobbyMap(MAP_CATALOG.findIndex((item) => item.key === interaction.key));
    } else if (interaction.type === 'character') this.selectLobbyCharacter(interaction.key);
    else if (interaction.type === 'mode') this.selectLobbyMode(interaction.key);
    else if (interaction.type === 'deploy') this.launchPartyMatch();
    else if (interaction.type === 'board-key') this.handleLobbyBoardKey(interaction.key);
    else if (interaction.type === 'tv-channel') this.selectTVChannel(interaction.key);
    else if (interaction.type === 'tv-next') this.cycleTVTarget();
  }

  buildLobbySocialStation() {
    const station = new THREE.Group();
    station.name = 'lobby_3d_invite_board';
    station.position.set(-4.2, 3.9, 2);
    station.rotation.y = Math.atan2(
      4.5 - station.position.x,
      17 - station.position.z,
    );
    this.lobbyGroup.add(station);

    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(10, 7.8, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x0b1722, emissive: 0x061b29, emissiveIntensity: 0.55, metalness: 0.72, roughness: 0.28 }),
    );
    station.add(frame);
    const boardLight = new THREE.PointLight(0x55dfff, 8, 14, 2);
    boardLight.position.set(0, 0.6, 1.25);
    station.add(boardLight);

    this.lobbyBoardCanvas = document.createElement('canvas');
    this.lobbyBoardCanvas.width = 1280;
    this.lobbyBoardCanvas.height = 640;
    this.lobbyBoardTexture = new THREE.CanvasTexture(this.lobbyBoardCanvas);
    this.lobbyBoardTexture.colorSpace = THREE.SRGBColorSpace;
    this.lobbyBoardTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 4.5),
      new THREE.MeshBasicMaterial({ map: this.lobbyBoardTexture, toneMapped: false }),
    );
    screen.position.set(0, 1.65, 0.17);
    screen.userData.lobbyInteraction = { type: 'board-key', key: 'focus' };
    station.add(screen);
    this.lobbyInteractables.push(screen);

    const keyLayout = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['0', 'DEL', 'INVITE'],
    ];
    for (let row = 0; row < keyLayout.length; row += 1) {
      for (let column = 0; column < keyLayout[row].length; column += 1) {
        const key = keyLayout[row][column];
        const button = new THREE.Mesh(
          new THREE.BoxGeometry(key === 'INVITE' ? 1.85 : 1.48, 0.5, 0.16),
          new THREE.MeshStandardMaterial({
            color: key === 'INVITE' ? 0x14532d : 0x1b3444,
            emissive: key === 'INVITE' ? 0x166534 : 0x07506a,
            emissiveIntensity: 0.45,
            metalness: 0.5,
            roughness: 0.35,
          }),
        );
        button.position.set(-2.45 + column * 2.45, -0.92 - row * 0.59, 0.2);
        button.userData.lobbyInteraction = { type: 'board-key', key };
        station.add(button);
        this.lobbyInteractables.push(button);
        const label = this.createLobbyLabel(key, 1.0, 72);
        label.position.set(button.position.x, button.position.y, 0.3);
        label.scale.set(1.45, 0.32, 1);
        station.add(label);
      }
    }

    const groupButton = new THREE.Mesh(
      new THREE.BoxGeometry(5.8, 0.46, 0.16),
      new THREE.MeshStandardMaterial({
        color: 0x173b4d,
        emissive: 0x08627a,
        emissiveIntensity: 0.65,
        metalness: 0.45,
        roughness: 0.32,
      }),
    );
    groupButton.position.set(0, -3.35, 0.2);
    groupButton.userData.lobbyInteraction = { type: 'board-key', key: 'group' };
    station.add(groupButton);
    const groupLabel = this.createLobbyLabel('GROUP / TEAM-UP', 1.8, 56);
    groupLabel.position.set(0, -3.35, 0.3);
    groupLabel.scale.set(2.6, 0.42, 1);
    station.add(groupLabel);
    this.lobbyInteractables.push(groupButton);

    this.refreshLobbyBoard();
  }

  handleLobbyBoardKey(key) {
    if (key === 'focus') return;
    if (/^\d$/.test(key) && this.inviteEntry.length < 4) {
      this.inviteEntry += key;
      this.inviteStatus = 'TARGET ID READY';
    } else if (key === 'DEL') {
      this.inviteEntry = this.inviteEntry.slice(0, -1);
      this.inviteStatus = 'ENTER A FOUR-DIGIT ID';
    } else if (key === 'INVITE') {
      if (this.inviteEntry.length !== 4) {
        this.inviteStatus = 'ENTER EXACTLY FOUR DIGITS';
      } else if (this.inviteEntry === this.profile?.id4) {
        this.inviteStatus = 'THAT IS YOUR OWN ID';
      } else if (!this.network?.invite(this.inviteEntry)) {
        this.inviteStatus = 'INVITE COULD NOT BE SENT';
      } else {
        this.inviteTargetId4 = this.inviteEntry;
        const user = this.networkUsers.find((item) => item.profile.id4 === this.inviteEntry);
        this.inviteStatus = user
          ? `INVITE SENT: ${user.profile.nickname}`
          : `INVITE SENT TO ${this.inviteEntry}`;
      }
    } else if (key === 'group') {
      if (!this.inviteTargetId4) {
        this.inviteStatus = 'INVITE A PLAYER BEFORE GROUPING';
      } else {
        this.teamUpEnabled = !this.teamUpEnabled;
        if (this.teamUpEnabled) this.teamUpIds.add(this.inviteTargetId4);
        else this.teamUpIds.delete(this.inviteTargetId4);
        this.updatePartyButton();
        this.network?.setTeamUp(this.inviteTargetId4, this.teamUpEnabled);
        this.updateNetworkPresence(0, true);
        this.inviteStatus = `GROUP ${this.teamUpEnabled ? 'ON' : 'OFF'}`;
      }
    }
    this.refreshLobbyBoard();
  }

  buildLobbySpectatorTV() {
    const television = new THREE.Group();
    television.name = 'lobby_spectator_tv';
    television.position.set(4.5, 4.95, -10.15);
    this.lobbyGroup.add(television);

    const casing = new THREE.Mesh(
      new THREE.BoxGeometry(9.5, 5.6, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x090e14, metalness: 0.72, roughness: 0.28 }),
    );
    television.add(casing);

    this.tvScreenCanvas = document.createElement('canvas');
    this.tvScreenCanvas.width = 640;
    this.tvScreenCanvas.height = 360;
    this.tvScreenTexture = new THREE.CanvasTexture(this.tvScreenCanvas);
    this.tvScreenTexture.colorSpace = THREE.SRGBColorSpace;
    this.tvScreenMaterial = new THREE.MeshBasicMaterial({
      map: this.tvScreenTexture,
      toneMapped: false,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(8.85, 4.8), this.tvScreenMaterial);
    screen.position.z = 0.22;
    television.add(screen);
    this.tvRenderTarget = new THREE.WebGLRenderTarget(512, 288, {
      depthBuffer: true,
      stencilBuffer: false,
    });
    this.tvRenderTarget.texture.colorSpace = THREE.SRGBColorSpace;

    const channelKeys = ['auto', 'live', 'tactical', 'trailer'];
    const channelLabels = ['AUTO', 'LIVE', 'TOP', 'CINEMA'];
    for (let index = 0; index < channelKeys.length; index += 1) {
      const button = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.18, 0.12),
        new THREE.MeshStandardMaterial({
          color: 0x142638,
          emissive: 0x07506a,
          emissiveIntensity: 0.7,
          metalness: 0.45,
          roughness: 0.34,
        }),
      );
      button.position.set(-1.875 + index * 1.25, -2.7, 0.2);
      button.userData.lobbyInteraction = { type: 'tv-channel', key: channelKeys[index] };
      television.add(button);
      const label = this.createLobbyLabel(channelLabels[index], 0.92);
      label.position.set(button.position.x, button.position.y - 0.13, 0.29);
      television.add(label);
      this.lobbyInteractables.push(button);
    }

    const remoteStand = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.18, 0.76),
      new THREE.MeshStandardMaterial({ color: 0x172b3b, metalness: 0.62, roughness: 0.35 }),
    );
    remoteStand.position.set(9.4, 0.62, -5.3);
    this.lobbyGroup.add(remoteStand);
    const remote = new THREE.Group();
    remote.name = 'lobby_tv_remote';
    remote.position.set(9.4, 0.78, -5.3);
    remote.rotation.x = -0.22;
    this.lobbyGroup.add(remote);
    const remoteBody = new THREE.Mesh(
      new THREE.BoxGeometry(1.58, 0.13, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x111820, metalness: 0.55, roughness: 0.4 }),
    );
    remote.add(remoteBody);
    for (let index = 0; index < channelKeys.length; index += 1) {
      const key = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 12, 8),
        new THREE.MeshStandardMaterial({
          color: [0x22d3ee, 0xfbbf24, 0xfb7185, 0x4ade80][index],
          emissive: [0x0e7490, 0x92400e, 0x9f1239, 0x166534][index],
          emissiveIntensity: 0.8,
        }),
      );
      key.position.set(-0.49 + index * 0.29, 0.13, -0.02);
      key.userData.lobbyInteraction = { type: 'tv-channel', key: channelKeys[index] };
      remote.add(key);
      this.lobbyInteractables.push(key);
    }
    const nextButton = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.11, 0.28),
      new THREE.MeshStandardMaterial({ color: 0x334155, emissive: 0x38bdf8, emissiveIntensity: 0.6 }),
    );
    nextButton.position.set(0.61, 0.13, -0.02);
    nextButton.userData.lobbyInteraction = { type: 'tv-next' };
    remote.add(nextButton);
    this.lobbyInteractables.push(nextButton);
    this.updateTVStandby();
  }

  buildLobbySpectatorSeats() {
    const shellMaterial = new THREE.MeshStandardMaterial({
      color: 0x101b28,
      metalness: 0.58,
      roughness: 0.34,
    });
    const cushionMaterial = new THREE.MeshStandardMaterial({
      color: 0x123044,
      emissive: 0x032b40,
      emissiveIntensity: 0.3,
      roughness: 0.7,
    });
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: 0x18b9dd,
      emissive: 0x0b7ba2,
      emissiveIntensity: 0.75,
      metalness: 0.42,
      roughness: 0.3,
    });

    for (const x of [1.5, 4.5, 7.5]) {
      const seat = new THREE.Group();
      seat.name = 'lobby_spectator_seat';
      seat.position.set(x, 0, -5.1);
      const parts = [
        [new THREE.BoxGeometry(1.9, 0.44, 1.55), cushionMaterial, 0, 0.82, 0],
        [new THREE.BoxGeometry(1.9, 1.58, 0.3), shellMaterial, 0, 1.75, -0.62],
        [new THREE.BoxGeometry(0.24, 0.52, 1.5), shellMaterial, -0.82, 1.15, 0.02],
        [new THREE.BoxGeometry(0.24, 0.52, 1.5), shellMaterial, 0.82, 1.15, 0.02],
        [new THREE.BoxGeometry(0.14, 0.62, 0.14), shellMaterial, -0.7, 0.31, -0.54],
        [new THREE.BoxGeometry(0.14, 0.62, 0.14), shellMaterial, 0.7, 0.31, -0.54],
        [new THREE.BoxGeometry(0.14, 0.62, 0.14), shellMaterial, -0.7, 0.31, 0.54],
        [new THREE.BoxGeometry(0.14, 0.62, 0.14), shellMaterial, 0.7, 0.31, 0.54],
        [new THREE.BoxGeometry(1.1, 0.07, 0.08), accentMaterial, 0, 2.42, -0.79],
      ];
      for (const [geometry, material, px, py, pz] of parts) {
        const part = new THREE.Mesh(geometry, material);
        part.position.set(px, py, pz);
        part.castShadow = true;
        part.receiveShadow = true;
        seat.add(part);
      }
      this.lobbyGroup.add(seat);
    }
  }

  updateTVStandby() {
    if (!this.tvScreenCanvas || this.started) return;
    const context = this.tvScreenCanvas.getContext('2d');
    context.fillStyle = '#07121d';
    context.fillRect(0, 0, this.tvScreenCanvas.width, this.tvScreenCanvas.height);
    context.fillStyle = '#76e5ff';
    context.font = 'bold 27px sans-serif';
    context.fillText('OM UNIVERSE  /  LOBBY BROADCAST', 30, 58);
    context.fillStyle = '#e2e8f0';
    context.font = 'bold 22px sans-serif';
    context.fillText('AWAITING DEPLOYMENT', 30, 118);
    context.font = '18px sans-serif';
    context.fillText('AUTO  ·  LIVE  ·  TOP  ·  CINEMA', 30, 164);
    context.fillText(`CHANNEL: ${this.tvChannel.toUpperCase()}`, 30, 210);
    this.tvScreenTexture.needsUpdate = true;
  }

  selectTVChannel(key) {
    if (!['auto', 'live', 'tactical', 'trailer'].includes(key)) return;
    this.tvChannel = key;
    this.tvAutoCycleElapsed = 0;
    this.tvAutoView = 0;
    this.tvCameraInitialized = false;
    this.tvFrameAccumulator = 1;
    if (!this.started || !this.activeMapRoot) this.updateTVStandby();
  }

  cycleTVTarget() {
    const targets = this.getTVTargets();
    this.tvTargetIndex = targets.length ? (this.tvTargetIndex + 1) % targets.length : 0;
    this.tvChannel = 'live';
    this.tvCameraInitialized = false;
    this.tvFrameAccumulator = 1;
  }

  getTVTargets() {
    return [
      ...this.entities,
      ...[...(this.remoteGameActors?.values() || [])].map((actor) => actor.entity),
    ]
      .filter((entity) => entity && entity !== this.player && !entity.dead)
      .map((entity) => ({
        position: entity.root.position.clone(),
        yaw: entity.root.rotation.y,
      }));
  }

  renderSpectatorTV(dt) {
    if (!this.lobbyGroup?.visible || !this.tvRenderTarget || !this.tvScreenMaterial) return;
    this.tvFrameAccumulator -= dt;
    if (this.tvFrameAccumulator > 0) return;
    this.tvFrameAccumulator = 0.12;
    if (!this.started || !this.activeMapRoot) {
      this.updateTVStandby();
      return;
    }

    const center = this.activeMapCenter;
    const liveTargets = this.getTVTargets();
    const time = performance.now() * 0.001;
    let viewChannel = this.tvChannel;
    if (viewChannel === 'auto') {
      this.tvAutoCycleElapsed += dt;
      if (this.tvAutoCycleElapsed >= 7) {
        this.tvAutoCycleElapsed -= 7;
        this.tvAutoView = (this.tvAutoView + 1) % 3;
        if (this.tvAutoView === 0 && liveTargets.length) {
          this.tvTargetIndex = (this.tvTargetIndex + 1) % liveTargets.length;
        }
      }
      viewChannel = ['live', 'tactical', 'trailer'][this.tvAutoView];
    }

    let targetPosition;
    let targetLookAt;
    if (viewChannel === 'live' && liveTargets.length) {
      const target = liveTargets[this.tvTargetIndex % liveTargets.length];
      const forward = new THREE.Vector3(Math.sin(target.yaw), 0, Math.cos(target.yaw));
      const focus = target.position.clone().add(new THREE.Vector3(0, 1.15, 0));
      targetPosition = focus.clone().addScaledVector(forward, -3.4);
      targetPosition.y += 1.1;
      targetLookAt = focus.clone().addScaledVector(forward, 4);
    } else if (viewChannel === 'tactical') {
      targetPosition = new THREE.Vector3(
        center.x,
        center.y + Math.max(this.activeMapSize.x, this.activeMapSize.z) * 0.9 + 12,
        center.z,
      );
      targetLookAt = center.clone();
    } else {
      const radius = Math.max(24, Math.min(this.activeMapSize.x, this.activeMapSize.z) * 0.32);
      targetPosition = new THREE.Vector3(
        center.x + Math.cos(time * 0.22) * radius,
        center.y + Math.max(14, radius * 0.5),
        center.z + Math.sin(time * 0.22) * radius,
      );
      targetLookAt = center.clone();
    }
    if (!this.tvCameraInitialized) {
      this.spectatorCamera.position.copy(targetPosition);
      this.tvCameraInitialized = true;
    } else {
      this.spectatorCamera.position.lerp(targetPosition, Math.min(1, dt * 5));
    }
    this.spectatorCamera.lookAt(targetLookAt);
    this.spectatorCamera.aspect = 16 / 9;
    this.spectatorCamera.updateProjectionMatrix();

    const lobbyVisible = this.lobbyGroup.visible;
    const mapVisible = this.activeMapRoot.visible;
    const entityVisibility = this.entities.map((entity) => entity.root.visible);
    const remoteVisibility = [...(this.remoteGameActors?.values() || [])]
      .map((actor) => actor.entity.root.visible);
    const pickupVisibility = [...this.pickups.values()].map((pickup) => pickup.root.visible);
    this.lobbyGroup.visible = false;
    this.activeMapRoot.visible = true;
    this.entities.forEach((entity) => { entity.root.visible = !entity.dead; });
    for (const actor of this.remoteGameActors?.values() || []) {
      actor.entity.root.visible = true;
    }
    for (const pickup of this.pickups.values()) pickup.root.visible = !pickup.pending;
    this.renderer.setRenderTarget(this.tvRenderTarget);
    this.renderer.render(this.scene, this.spectatorCamera);
    this.renderer.setRenderTarget(null);
    this.lobbyGroup.visible = lobbyVisible;
    this.activeMapRoot.visible = mapVisible;
    this.entities.forEach((entity, index) => { entity.root.visible = entityVisibility[index]; });
    [...(this.remoteGameActors?.values() || [])].forEach((actor, index) => {
      actor.entity.root.visible = remoteVisibility[index];
    });
    [...this.pickups.values()].forEach((pickup, index) => {
      pickup.root.visible = pickupVisibility[index];
    });
    this.tvScreenMaterial.map = this.tvRenderTarget.texture;
    this.tvScreenMaterial.needsUpdate = true;
  }

  enterSpectatorLobby() {
    this.spectatorMode = true;
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.player.root.visible = false;
    if (this.activeMapRoot) this.activeMapRoot.visible = false;
    for (const entity of this.entities) entity.root.visible = false;
    for (const actor of this.remoteGameActors?.values() || []) actor.entity.root.visible = false;
    for (const pickup of this.pickups.values()) pickup.root.visible = false;
    this.lobbyGroup.visible = true;
    this.ui.hideStart();
    this.ui.showSpectatorLobby();
    this.camera.position.set(4.5, 1.6, -5.1);
    this.camera.rotation.order = 'YXZ';
    this.camera.lookAt(4.5, 4.95, -10.15);
    this.controls.clearInput();
    this.controls.yaw = this.camera.rotation.y;
    this.controls.pitch = this.camera.rotation.x;
    this.lobbyVelocityY = 0;
    this.lobbyPlayerOnGround = true;
    this.tvChannel = 'auto';
    this.tvAutoCycleElapsed = 0;
    this.tvAutoView = 0;
    this.tvCameraInitialized = false;
    this.updateNetworkPresence(0, true);
    this.dropPlayerLoot();
  }

  createLobbyLabel(text, width = 2.8, fontSize = 34) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
    sprite.userData.lobbyLabel = { canvas, fontSize };
    sprite.scale.set(width, width * 0.22, 1);
    this.setLobbyLabel(sprite, text);
    return sprite;
  }

  setLobbyLabel(sprite, text) {
    const { canvas, fontSize } = sprite.userData.lobbyLabel;
    const context = canvas.getContext('2d');
    context.fillStyle = 'rgba(4, 12, 22, 0.76)';
    context.fillRect(4, 10, 504, 92);
    context.strokeStyle = 'rgba(56, 189, 248, 0.7)';
    context.lineWidth = 3;
    context.strokeRect(4, 10, 504, 92);
    context.fillStyle = '#e2e8f0';
    context.font = `bold ${fontSize}px system-ui, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 256, 57, 480);
    sprite.material.map.needsUpdate = true;
  }

  updateLobbyPreview(gltf) {
    if (this.lobbyPreviewRoot) {
      this.lobbyPreviewRoot.removeFromParent();
      this.lobbyInteractables = this.lobbyInteractables.filter((object) => object !== this.lobbyPreviewRoot);
    }
    const bounds = new THREE.Box3().setFromObject(gltf.scene);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const maxDimension = Math.max(size.x, size.y, size.z, 0.001);
    const scale = 5.2 / maxDimension;
    const previewModel = gltf.scene.clone(true);
    previewModel.scale.setScalar(scale);
    previewModel.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    previewModel.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = false;
        object.receiveShadow = false;
      }
    });
    this.lobbyPreviewRoot = new THREE.Group();
    this.lobbyPreviewRoot.name = 'lobby_live_map_preview';
    this.lobbyPreviewRoot.position.set(4.5, 1.5, 0.5);
    this.lobbyPreviewRoot.add(previewModel);
    this.lobbyGroup.add(this.lobbyPreviewRoot);
  }

  createLobbyWeaponDisplay(key, z) {
    const model = this.weaponSystem.createWeaponModel(key);
    if (!model) return null;
    model.scale.multiplyScalar(1.2);
    const display = new THREE.Group();
    display.position.set(21.3, 1.58, z);
    display.add(model);
    model.traverse((object) => {
      if (!object.isMesh) return;
      object.userData.lobbyWeaponKey = key;
      object.castShadow = true;
      object.receiveShadow = true;
      object.material = Array.isArray(object.material)
        ? object.material.map((material) => material.clone())
        : object.material.clone();
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (!material.emissive) continue;
        material.emissive.setHex(0x263e50);
        material.emissiveIntensity = 0.55;
      }
    });
    display.userData.lobbyInteraction = { type: 'weapon', key };
    this.lobbyGroup.add(display);
    this.lobbyWeaponObjects.push(display);
    this.lobbyInteractables.push(display);
    return display;
  }

  updateLobbyWeaponSelection() {
    this.updateLobbySelectionVisuals();
  }

  updateLobbySelectionVisuals() {
    const currentMode = GAME_MODES[this.selectedModeKey];
    for (const slot of this.lobbyWeaponSlots) {
      const active = slot.key === this.selectedWeaponKey;
      const allowed = currentMode.weaponKeys.includes(slot.key);
      slot.base.material.emissive.setHex(active ? 0x075d73 : allowed ? 0x000000 : 0x170b0b);
      slot.base.material.emissiveIntensity = active ? 0.8 : allowed ? 0 : 0.38;
      slot.accent.material.color.setHex(active ? 0x4ade80 : allowed ? 0x0d3345 : 0x4a2626);
    }
    for (const display of this.lobbyCharacterDisplays) {
      const active = display.definition.key === this.selectedCharacterKey;
      display.stand.material.emissive.setHex(active ? 0x0b755b : 0x07121b);
      display.stand.material.emissiveIntensity = active ? 0.95 : 0.3;
      display.standRing.material.emissive.setHex(active ? 0x22c55e : 0x0b7ba2);
      display.standRing.material.emissiveIntensity = active ? 1.8 : 0.55;
    }
    for (const pod of this.lobbyModePods) {
      const active = pod.key === this.selectedModeKey;
      pod.pod.material.emissive.setHex(active ? 0x15803d : 0x062536);
      pod.pod.material.emissiveIntensity = active ? 1.2 : 0.45;
      pod.crystal.material.emissive.setHex(active ? 0x22c55e : 0x0b755b);
      pod.crystal.material.emissiveIntensity = active ? 1.8 : 0.75;
    }
    for (const item of this.lobbyMapMarkers) {
      const active = MAP_CATALOG[this.selectedMapIndex].key === item.key;
      item.marker.material.emissive.setHex(active ? 0x19b969 : 0x0b7ba2);
      item.marker.material.emissiveIntensity = active ? 1.6 : 0.48;
    }
  }

  updateLobby(dt) {
    if (!this.lobbyGroup || !this.lobbyGroup.visible) return;
    if (!this.deploying && !this.introActive) this.updateLobbyControls(dt);
    if (this.lobbyDial) this.lobbyDial.rotation.y += dt * 0.18;
    if (this.lobbyPreviewRoot) this.lobbyPreviewRoot.rotation.y += dt * 0.1;
    if (this.lobbyDeployRing) {
      this.lobbyDeployRing.rotation.z += dt * 0.65;
      this.lobbyDeployRing.material.emissiveIntensity = 1.2 + Math.sin(performance.now() * 0.004) * 0.35;
    }
    for (let i = 0; i < this.lobbyWeaponObjects.length; i += 1) {
      const model = this.lobbyWeaponObjects[i];
      model.rotation.y = Math.sin(performance.now() * 0.0007 + i) * 0.025;
    }
    for (const display of this.lobbyCharacterDisplays) {
      display.character.update(dt);
      const targetScale = display.definition.key === this.selectedCharacterKey ? 1.12 : 1;
      display.character.root.scale.lerp(
        this.tempVector.set(targetScale, targetScale, targetScale),
        Math.min(1, dt * 5),
      );
      if (!this.introActive || display !== this.introDisplay) {
        display.character.root.rotation.y += dt * (display.definition.key === this.selectedCharacterKey ? 0.14 : 0.035);
      }
    }
    this.updateRemoteLobbyActors(dt);
    for (const pod of this.lobbyModePods) {
      if (pod.key === this.selectedModeKey) pod.crystal.rotation.y += dt * 1.4;
    }
  }

  updateLobbyControls(dt) {
    this.controls.update(dt);
    const mode = this.activeModeConfig || GAME_MODES[this.selectedModeKey];
    const input = new THREE.Vector2(this.controls.moveRight, this.controls.moveForward);
    if (input.lengthSq() > 1) input.normalize();
    const sin = Math.sin(this.controls.yaw);
    const cos = Math.cos(this.controls.yaw);
    const sprintMultiplier = this.controls.sprint ? 1.45 : 1;
    const speed = 5.4 * mode.movementMultiplier * sprintMultiplier * dt;
    const feet = this.tempVector.set(
      this.camera.position.x,
      this.camera.position.y - 1.6,
      this.camera.position.z,
    );
    const movement = this.tempVector2.set(
      (input.x * cos - input.y * sin) * speed,
      0,
      (-input.y * cos - input.x * sin) * speed,
    );
    let verticalDelta;
    if (mode.flight) {
      const verticalInput = Number(this.controls.flyUp) - Number(this.controls.flyDown);
      this.lobbyVelocityY = verticalInput * mode.flightSpeed;
      verticalDelta = this.lobbyVelocityY * dt;
    } else {
      if (this.controls.consumeJump() && this.lobbyPlayerOnGround) {
        this.lobbyVelocityY = GAME_CONFIG.PLAYER_JUMP_SPEED * mode.jumpMultiplier;
        this.lobbyPlayerOnGround = false;
        this.audio.jump();
      }
      this.lobbyVelocityY -= GAME_CONFIG.PLAYER_GRAVITY * mode.gravityMultiplier * dt;
      verticalDelta = this.lobbyVelocityY * dt;
    }
    const wasOnGround = this.lobbyPlayerOnGround;
    movement.y = verticalDelta;
    const resolved = this.lobbyPhysics.resolveMovement(feet, movement, {
      radius: GAME_CONFIG.PLAYER_RADIUS,
      height: GAME_CONFIG.PLAYER_HEIGHT,
      grounded: this.lobbyPlayerOnGround,
      velocityY: this.lobbyVelocityY,
    });
    this.lobbyVelocityY = resolved.velocityY;
    this.lobbyPlayerOnGround = resolved.onGround;
    if (!wasOnGround && resolved.onGround) this.audio.land();
    this.camera.position.set(resolved.position.x, resolved.position.y + 1.6, resolved.position.z);
    this.camera.rotation.set(this.controls.pitch, this.controls.yaw, 0, 'YXZ');
    this.camera.fov = THREE.MathUtils.lerp(
      this.camera.fov,
      this.controls.ads ? GAME_CONFIG.AIM_FOV : 58,
      Math.min(1, dt * 12),
    );
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.matchRemaining -= dt;
    this.controls.update(dt);
    this.updatePlayer(dt);
    this.weaponSystem.update(performance.now(), dt);
    this.updatePickups(dt);
    this.updateEntityAnimations(dt);
    this.updateRemoteGameActors(dt);
    this.zone.update(dt, this.entities);
    this.ui.updateMatch(this.matchRemaining);
    this.ui.updateZone(this.zone.radius);
    this.ui.updateHealth(this.player.health);
    this.updateTeamCounts();
    this.checkMatchEnd();
    if (!this.ended) {
      this.matchSaveElapsed += dt;
      if (this.matchSaveElapsed >= 1) {
        this.matchSaveElapsed %= 1;
        this.persistMatchSession();
      }
    }
  }

  updatePlayer(dt) {
    if (this.player.dead) return;
    const mode = this.activeModeConfig || GAME_MODES[this.selectedModeKey];
    const forward = this.controls.moveForward;
    const right = this.controls.moveRight;
    const input = new THREE.Vector2(right, forward);
    if (input.lengthSq() > 1) input.normalize();
    const speed = this.controls.crouch
      ? GAME_CONFIG.PLAYER_CROUCH_SPEED
      : this.controls.sprint
        ? GAME_CONFIG.PLAYER_SPRINT_SPEED
        : GAME_CONFIG.PLAYER_WALK_SPEED;
    const sin = Math.sin(this.controls.yaw);
    const cos = Math.cos(this.controls.yaw);
    const move = new THREE.Vector3(
      input.x * cos - input.y * sin,
      0,
      -input.y * cos - input.x * sin,
    ).multiplyScalar(speed * mode.movementMultiplier * dt);
    if (this.coverMode && this.coverNormal) {
      const coverRight = new THREE.Vector3(Math.cos(this.coverYaw), 0, -Math.sin(this.coverYaw));
      move.copy(coverRight).multiplyScalar(this.controls.moveRight * speed * dt);
    }

    const wasOnGround = this.playerOnGround;
    let verticalDelta;
    if (mode.flight) {
      const verticalInput = Number(this.controls.flyUp) - Number(this.controls.flyDown);
      this.playerVelocityY = verticalInput * mode.flightSpeed;
      verticalDelta = this.playerVelocityY * dt;
      if (wasOnGround && verticalInput > 0) {
        this.audio.jump();
        this.setNetworkAction('jump');
      }
      if (verticalInput !== 0) this.player.play(verticalInput > 0 ? 'jump' : 'fall', true);
      else if (!this.playerOnGround) this.player.play('idle', true);
    } else {
      if (this.controls.consumeJump() && this.playerOnGround) {
        this.playerVelocityY = GAME_CONFIG.PLAYER_JUMP_SPEED * mode.jumpMultiplier;
        this.playerOnGround = false;
        this.audio.jump();
        this.player.play('jump', false);
        this.setNetworkAction('jump', 420);
      }
      this.playerVelocityY -= GAME_CONFIG.PLAYER_GRAVITY * mode.gravityMultiplier * dt;
      verticalDelta = this.playerVelocityY * dt;
    }
    const previousPosition = this.player.root.position.clone();
    const resolved = this.mapPhysics.resolveMovement(
      this.player.root.position,
      new THREE.Vector3(move.x, verticalDelta, move.z),
      {
        radius: GAME_CONFIG.PLAYER_RADIUS,
        height: this.controls.crouch ? 1.15 : GAME_CONFIG.PLAYER_HEIGHT,
        stepHeight: 0.42,
        grounded: this.playerOnGround,
        velocityY: this.playerVelocityY,
      },
    );
    this.player.root.position.copy(resolved.position);
    move.copy(resolved.position).sub(previousPosition);
    this.playerVelocityY = resolved.velocityY;
    this.playerOnGround = resolved.onGround;
    if (this.coverMode) this.resolveCoverOverlap(dt);
    if (!wasOnGround && this.playerOnGround) {
      this.audio.land();
      this.player.play('land', false);
      this.setNetworkAction('land', 280);
    }

    if (this.controls.consumeCover()) this.toggleCover();
    if (this.controls.ads && this.coverMode) this.exitCover(false);
    this.updateCamera(dt);
    this.audio.updateListener();

    const moving = move.lengthSq() > 0.0001;
    this.player.footstepTimer -= dt;
    if (moving && this.playerOnGround && this.player.footstepTimer <= 0) {
      this.audio.footstep(this.getSurfaceAt(this.player.root.position));
      this.player.footstepTimer = this.controls.sprint ? 0.34 : 0.52;
    }
    if (this.coverMode && this.playerOnGround) {
      this.player.playCover(moving);
    } else if (this.controls.crouch && this.playerOnGround) {
      this.player.play('crouch', true);
    } else if (this.playerOnGround && moving) {
      this.player.play(this.controls.sprint ? 'run' : 'walk', true);
    } else if (this.playerOnGround) {
      this.player.play(this.controls.ads ? 'aim' : 'idle', true);
    }
    this.player.crouching = this.controls.crouch;

  }

  toggleCover() {
    if (this.coverMode) {
      this.exitCover(false);
      return;
    }
    const cover = this.detectCover();
    if (!cover) {
      this.ui.updateCoverStatus('NO COVER');
      return;
    }
    const previousPosition = this.player.root.position.clone();
    this.coverMode = true;
    this.coverCollider = cover.object;
    this.coverOverlapTime = 0;
    this.coverNormal = cover.normal;
    this.coverYaw = Math.atan2(cover.normal.x, cover.normal.z);
    this.controls.crouch = true;
    this.controls.ads = false;
    this.controls.yaw = this.coverYaw;
    this.controls.pitch = 0;
    this.player.model.visible = true;
    this.player.root.position.copy(cover.point).addScaledVector(cover.normal, 0.55);
    this.player.root.position.y = previousPosition.y;
    this.resolveCoverOverlap(0, true);
    if (!this.coverMode) return;
    this.camera.position.add(this.player.root.position.clone().sub(previousPosition));
    this.player.root.rotation.y = this.coverYaw;
    this.selectCoverCameraShoulder();
    this.weaponSystem.setCoverMode(true);
    this.ui.updateCoverStatus('IN COVER');
  }

  exitCover(crouch) {
    this.coverMode = false;
    this.coverPoint = null;
    this.coverNormal = null;
    this.coverCollider = null;
    this.coverOverlapTime = 0;
    this.coverPeek = 0;
    this.controls.crouch = crouch;
    this.weaponSystem.setCoverMode(false);
    this.player.model.visible = false;
    this.ui.updateCoverStatus('FIRST PERSON');
  }

  detectCover() {
    const position = this.player.root.position;
    const forward = new THREE.Vector3(-Math.sin(this.controls.yaw), 0, -Math.cos(this.controls.yaw));
    const directions = [forward];
    for (let i = 1; i <= 4; i += 1) {
      const angle = (i * Math.PI * 2) / 5;
      directions.push(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
    }
    let candidate = null;
    for (const direction of directions) {
      direction.normalize();
      const origin = position.clone().add(new THREE.Vector3(0, 0.72, 0));
      this.coverRaycaster.set(origin, direction);
      this.coverRaycaster.far = 2.5;
      const hit = this.coverRaycaster.intersectObjects(this.mapCollisionMeshes, true)[0];
      if (!hit) continue;
      const upperOrigin = position.clone().add(new THREE.Vector3(0, 1.55, 0));
      this.coverRaycaster.set(upperOrigin, direction);
      this.coverRaycaster.far = Math.min(2.5, hit.distance + 0.35);
      const upperHit = this.coverRaycaster.intersectObjects(this.mapCollisionMeshes, true)[0];
      if (upperHit && Math.abs(upperHit.distance - hit.distance) < 0.35) continue;

      const normal = hit.face
        ? hit.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld))
        : direction.clone().negate();
      normal.y = 0;
      if (normal.lengthSq() < 0.01) normal.copy(direction).negate();
      normal.normalize();
      if (normal.dot(direction) > 0) normal.negate();
      if (!candidate || hit.distance < candidate.distance) {
        candidate = { point: hit.point.clone(), normal, distance: hit.distance, object: hit.object };
      }
    }
    return candidate;
  }

  resolveCoverOverlap(dt, snap = false) {
    if (!this.coverCollider || !this.coverNormal) return false;
    this.coverBounds.setFromObject(this.coverCollider);
    const position = this.player.root.position;
    const radius = GAME_CONFIG.PLAYER_RADIUS;
    this.playerBounds.min.set(position.x - radius, position.y, position.z - radius);
    this.playerBounds.max.set(position.x + radius, position.y + GAME_CONFIG.PLAYER_HEIGHT, position.z + radius);
    if (!this.coverBounds.intersectsBox(this.playerBounds)) {
      this.coverOverlapTime = 0;
      return false;
    }

    const safe = position.clone();
    if (Math.abs(this.coverNormal.x) > Math.abs(this.coverNormal.z)) {
      safe.x = this.coverNormal.x > 0
        ? this.coverBounds.max.x + radius + 0.08
        : this.coverBounds.min.x - radius - 0.08;
    } else {
      safe.z = this.coverNormal.z > 0
        ? this.coverBounds.max.z + radius + 0.08
        : this.coverBounds.min.z - radius - 0.08;
    }
    this.coverOverlapTime += dt;
    if (snap || this.coverOverlapTime > 0.45) {
      position.copy(safe);
      this.playerBounds.min.set(position.x - radius, position.y, position.z - radius);
      this.playerBounds.max.set(position.x + radius, position.y + GAME_CONFIG.PLAYER_HEIGHT, position.z + radius);
      if (this.coverBounds.intersectsBox(this.playerBounds)) this.exitCover(false);
    } else {
      position.lerp(safe, Math.min(1, dt * 12));
    }
    return true;
  }

  getSafeCoverCameraPosition(playerPosition, desiredPosition) {
    const direction = desiredPosition.clone().sub(playerPosition);
    const distance = direction.length();
    if (distance < 0.001) return desiredPosition;
    direction.normalize();

    const origin = playerPosition.clone()
      .addScaledVector(this.coverNormal, 0.35)
      .add(new THREE.Vector3(0, 1.25, 0));
    const cameraRight = direction.clone().cross(new THREE.Vector3(0, 1, 0)).normalize();
    const cameraUp = cameraRight.clone().cross(direction).normalize();
    const radius = 0.28;
    const offsets = [
      new THREE.Vector3(),
      cameraRight.clone().multiplyScalar(radius),
      cameraRight.clone().multiplyScalar(-radius),
      cameraUp.clone().multiplyScalar(radius),
      cameraUp.clone().multiplyScalar(-radius),
    ];
    let safeDistance = origin.distanceTo(desiredPosition);
    for (const offset of offsets) {
      this.cameraRaycaster.set(origin.clone().add(offset), direction);
      this.cameraRaycaster.near = 0.05;
      this.cameraRaycaster.far = safeDistance;
      const hit = this.cameraRaycaster.intersectObjects(this.mapCollisionMeshes, true)[0];
      if (hit) safeDistance = Math.min(safeDistance, Math.max(0.05, hit.distance - radius));
    }
    if (safeDistance >= origin.distanceTo(desiredPosition) - 0.001) return desiredPosition;
    return origin.addScaledVector(direction, safeDistance);
  }

  selectCoverCameraShoulder() {
    const playerPosition = this.player.root.position;
    const right = new THREE.Vector3(Math.cos(this.coverYaw), 0, -Math.sin(this.coverYaw));
    let bestOffset = 1.15;
    let bestScore = -Infinity;
    for (const offset of [1.15, -1.15, 0, 0.55, -0.55]) {
      const desired = playerPosition.clone()
        .addScaledVector(this.coverNormal, 3.2)
        .addScaledVector(right, offset)
        .add(new THREE.Vector3(0, 1.65, 0));
      const safe = this.getSafeCoverCameraPosition(playerPosition, desired);
      const score = safe.distanceTo(playerPosition) - Math.abs(offset - 1.15) * 0.04;
      if (score > bestScore) {
        bestScore = score;
        bestOffset = offset;
      }
    }
    this.coverCameraShoulder = bestOffset;
    this.coverShoulderSign = bestOffset < 0 ? -1 : 1;
    this.coverCameraCheckTimer = 0.35;
  }

  updateCamera(dt) {
    const playerPosition = this.player.root.position;
    const targetPosition = new THREE.Vector3();
    const lookAt = new THREE.Vector3();
    let targetFov = this.controls.ads ? GAME_CONFIG.AIM_FOV : GAME_CONFIG.NORMAL_FOV;
    if (this.coverMode && this.coverNormal) {
      const pitch = THREE.MathUtils.clamp(this.controls.pitch, -1.05, 1.05);
      const forward = new THREE.Vector3(
        -Math.sin(this.controls.yaw) * Math.cos(pitch),
        Math.sin(pitch),
        -Math.cos(this.controls.yaw) * Math.cos(pitch),
      );
      const right = new THREE.Vector3(Math.cos(this.controls.yaw), 0, -Math.sin(this.controls.yaw));
      const coverRight = new THREE.Vector3(Math.cos(this.coverYaw), 0, -Math.sin(this.coverYaw));
      const peek = THREE.MathUtils.lerp(this.coverPeek, this.controls.moveRight, Math.min(1, dt * 7));
      this.coverPeek = peek;
      const pivot = playerPosition.clone().add(new THREE.Vector3(0, 1.3, 0));
      targetPosition.copy(pivot)
        .addScaledVector(forward, -3.2)
        .addScaledVector(right, this.coverCameraShoulder + peek * 0.85 * this.coverShoulderSign);
      targetPosition.y = Math.max(0.45, targetPosition.y);
      lookAt.copy(pivot)
        .addScaledVector(forward, 10)
        .addScaledVector(coverRight, peek * 0.55 * this.coverShoulderSign);
      targetFov = 72;
      this.coverCameraCheckTimer -= dt;
      if (this.coverCameraCheckTimer <= 0) {
        const preferredCamera = this.getSafeCoverCameraPosition(playerPosition, targetPosition);
        if (preferredCamera.distanceTo(playerPosition) < 2.5) {
          this.selectCoverCameraShoulder();
          targetPosition.copy(pivot)
            .addScaledVector(forward, -3.2)
            .addScaledVector(right, this.coverCameraShoulder + peek * 0.85 * this.coverShoulderSign);
          targetPosition.y = Math.max(0.45, targetPosition.y);
        }
        this.coverCameraCheckTimer = 0.35;
      }
      targetPosition.copy(this.getSafeCoverCameraPosition(playerPosition, targetPosition));
      const nextCameraPosition = this.camera.position.clone().lerp(targetPosition, Math.min(1, dt * 8));
      this.camera.position.copy(this.getSafeCoverCameraPosition(playerPosition, nextCameraPosition));
      this.camera.lookAt(lookAt);
    } else {
      targetPosition.copy(playerPosition);
      targetPosition.y += this.controls.crouch ? 1.15 : GAME_CONFIG.PLAYER_HEIGHT;
      this.camera.position.lerp(targetPosition, Math.min(1, dt * 12));
      this.camera.rotation.set(this.controls.pitch, this.controls.yaw, 0, 'YXZ');
    }
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 18, dt);
    this.cameraShakeTime += dt;
    if (this.cameraShake > 0.001) {
      this.camera.rotation.x += Math.sin(this.cameraShakeTime * 43) * this.cameraShake;
      this.camera.rotation.y += Math.cos(this.cameraShakeTime * 31) * this.cameraShake * 0.55;
    }
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 12));
    this.camera.updateProjectionMatrix();
  }

  canMove(next, current) {
    const delta = next.clone().sub(current);
    if (delta.lengthSq() < 0.00001) return true;
    const result = this.mapPhysics.sweepHorizontal(
      current,
      new THREE.Vector3(delta.x, 0, delta.z),
      GAME_CONFIG.PLAYER_RADIUS,
      GAME_CONFIG.PLAYER_HEIGHT,
    );
    return !result.blocked;
  }

  moveEntity(entity, delta, dt) {
    const previousPosition = entity.root.position.clone();
    entity.velocityY -= GAME_CONFIG.PLAYER_GRAVITY * dt;
    const result = this.mapPhysics.resolveMovement(
      entity.root.position,
      new THREE.Vector3(delta.x, entity.velocityY * dt, delta.z),
      {
        radius: GAME_CONFIG.PLAYER_RADIUS,
        height: GAME_CONFIG.PLAYER_HEIGHT,
        stepHeight: 0.42,
        grounded: entity.onGround,
        velocityY: entity.velocityY,
      },
    );
    entity.root.position.copy(result.position);
    entity.velocityY = result.velocityY;
    entity.onGround = result.onGround;
    entity.moveAmount = Math.hypot(
      result.position.x - previousPosition.x,
      result.position.z - previousPosition.z,
    );
    return result;
  }

  getSurfaceAt(position) {
    const origin = position.clone().add(new THREE.Vector3(0, 2.2, 0));
    this.surfaceRaycaster.set(origin, new THREE.Vector3(0, -1, 0));
    this.surfaceRaycaster.near = 0;
    this.surfaceRaycaster.far = 4;
    this.raycastBounds.min.set(origin.x - 0.01, origin.y - 4, origin.z - 0.01);
    this.raycastBounds.max.set(origin.x + 0.01, origin.y, origin.z + 0.01);
    const candidates = this.mapPhysics.candidateMeshes(this.raycastBounds);
    const hit = this.surfaceRaycaster.intersectObjects(candidates, false)[0];
    const name = hit?.object.name?.toLowerCase() || '';
    if (name.includes('grass') || name.includes('dirt')) return 'grass';
    if (name.includes('metal') || name.includes('steel')) return 'metal';
    return 'concrete';
  }

  isOccludedFromPlayer(position) {
    const origin = this.player.root.position.clone().add(new THREE.Vector3(0, 1.1, 0));
    const direction = position.clone().add(new THREE.Vector3(0, 0.7, 0)).sub(origin);
    const distance = direction.length();
    direction.normalize();
    this.occlusionRaycaster.set(origin, direction);
    this.occlusionRaycaster.near = 0;
    this.occlusionRaycaster.far = distance;
    this.raycastBounds.setFromPoints([origin, origin.clone().addScaledVector(direction, distance)]);
    this.raycastBounds.expandByScalar(0.1);
    const candidates = this.mapPhysics.candidateMeshes(this.raycastBounds);
    const hit = this.occlusionRaycaster.intersectObjects(candidates, false)[0];
    return Boolean(hit && hit.distance < distance - 0.35);
  }

  onEntityDied(entity) {
    const killerTeam = entity.team === 0 ? 'ENEMY' : 'ALLY';
    this.ui.showKillFeed(`${killerTeam} eliminated ${entity.name || 'operator'}`);
    if (entity === this.player) {
      this.enterSpectatorLobby();
    }
  }

  updateTeamCounts() {
    let allies = 0;
    let enemies = 0;
    for (const entity of this.getMatchEntities()) {
      if (entity.dead) continue;
      if (entity.team === this.player.team) allies += 1;
      else enemies += 1;
    }
    this.ui.updateTeams(allies, enemies);
  }

  checkMatchEnd() {
    if (this.multiplayerMatch) {
      const activePartyMembers = 1 + this.remoteGameActors.size;
      if (activePartyMembers < this.multiplayerMatch.members.length
        && Date.now() < this.multiplayerMatch.startAt + 15000) return;
    }
    let allies = 0;
    let enemies = 0;
    for (const entity of this.getMatchEntities()) {
      if (entity.dead) continue;
      if (entity.team === this.player.team) allies += 1;
      else enemies += 1;
    }
    if (allies === 0 && enemies === 0) this.end(false, 'No team survived the match.');
    else if (enemies === 0) this.end(true, 'Enemy team eliminated.');
    else if (this.matchRemaining <= 0) {
      if (allies >= enemies) this.end(true, 'Your team controlled the final zone.');
      else this.end(false, 'The enemy team controlled the final zone.');
    }
  }

  getMatchEntities() {
    return [
      ...this.entities,
      ...[...this.remoteGameActors.values()].map((actor) => actor.entity),
    ];
  }

  end(win, detail) {
    if (this.ended) return;
    this.ended = true;
    clearMatchSession();
    this.ui.showEnd(win, detail);
    if (document.pointerLockElement) document.exitPointerLock();
  }
}
