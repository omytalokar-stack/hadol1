import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS } from '../config.js';

export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.map = null;
    this.maps = {};
    this.lobbyRoom = null;
    this.animatedBase = null;
    this.playableCharacters = {};
    this.weapons = {};
    this.mapPromises = {};
    this.gameAssetsPromise = null;
  }

  async loadLobbyCore(characterKey, weaponKeys) {
    const requiredCharacters = new Set(['animated_base', characterKey]);
    await Promise.all([
      this.loadGLTF(ASSET_PATHS.lobbyRoom).then((gltf) => {
        this.lobbyRoom = gltf;
      }),
      ...[...requiredCharacters].map((key) => this.loadPlayableCharacter(key)),
      ...weaponKeys.map((key) => this.loadWeapon(key)),
    ]);
  }

  loadGameAssets() {
    if (!this.gameAssetsPromise) {
      this.gameAssetsPromise = this.loadGameAssetsOnce().catch((error) => {
        this.gameAssetsPromise = null;
        throw error;
      });
    }
    return this.gameAssetsPromise;
  }

  async loadGameAssetsOnce() {
    await Promise.all([
      ...Object.keys(ASSET_PATHS.characters).map((key) => this.loadPlayableCharacter(key)),
      ...Object.keys(ASSET_PATHS.weapons).map((key) => this.loadWeapon(key)),
    ]);
    this.prepare();
  }

  async load() {
    await this.loadLobbyCore('animated_base', ['pistol', 'assault_rifle']);
    await this.loadGameAssets();
  }

  async loadPlayableCharacter(key) {
    if (this.playableCharacters[key]) return this.playableCharacters[key];
    const path = key === 'animated_base'
      ? ASSET_PATHS.animatedBase
      : ASSET_PATHS.characters[key];
    if (!path) throw new Error(`Unknown playable character asset key: ${key}`);
    const gltf = await this.loadGLTF(path);
    this.playableCharacters[key] = gltf;
    if (key === 'animated_base') this.animatedBase = gltf;
    return gltf;
  }

  async loadWeapon(key) {
    if (this.weapons[key]) return this.weapons[key];
    const path = ASSET_PATHS.weapons[key];
    if (!path) throw new Error(`Unknown weapon asset key: ${key}`);
    const gltf = await this.loadGLTF(path);
    this.weapons[key] = gltf;
    return gltf;
  }

  async loadGLTF(path, onProgress) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await new Promise((resolve, reject) => {
          this.loader.load(path, resolve, (event) => {
            if (event.total) onProgress?.(event.loaded / event.total);
          }, reject);
        });
      } catch (error) {
        if (attempt === 1) throw error;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    throw new Error(`Unable to load GLTF asset: ${path}`);
  }

  async loadMap(key) {
    if (this.maps[key]) return this.maps[key];
    const path = ASSET_PATHS.maps[key];
    if (!path) throw new Error(`Unknown map asset key: ${key}`);
    if (!this.mapPromises[key]) {
      this.mapPromises[key] = this.loadGLTF(path).then((gltf) => {
        gltf.scene.traverse((object) => {
          if (!object.isMesh) return;
          object.castShadow = false;
          object.receiveShadow = true;
          object.frustumCulled = true;
        });
        this.maps[key] = gltf;
        return gltf;
      }).finally(() => {
        delete this.mapPromises[key];
      });
    }
    return this.mapPromises[key];
  }

  prepare() {
    for (const gltf of Object.values(this.maps)) {
      gltf.scene.traverse((object) => {
        if (!object.isMesh) return;
        object.castShadow = false;
        object.receiveShadow = true;
        object.frustumCulled = true;
      });
    }
    for (const gltf of Object.values(this.playableCharacters)) {
      gltf.scene.traverse((object) => {
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
      });
    }
    for (const gltf of Object.values(this.weapons)) {
      gltf.scene.traverse((object) => {
        if (object.isMesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
    }
  }
}
