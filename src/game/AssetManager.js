import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ASSET_PATHS } from '../config.js';

export class AssetManager {
  constructor() {
    this.loader = new GLTFLoader();
    this.map = null;
    this.maps = {};
    this.lobbyRoom = null;
    this.character = null;
    this.cc0Character = null;
    this.motionCharacter = null;
    this.animatedBase = null;
    this.botVariants = {};
    this.playableCharacters = {};
    this.weapons = {};
  }

  async load(onProgress) {
    this.maps.city = await this.loadGLTF(ASSET_PATHS.map, onProgress);
    this.map = this.maps.city;
    this.lobbyRoom = await this.loadGLTF(ASSET_PATHS.lobbyRoom, onProgress);
    this.character = await this.loadGLTF(ASSET_PATHS.character, onProgress);
    this.cc0Character = await this.loadGLTF(ASSET_PATHS.cc0Character, onProgress);
    this.motionCharacter = await this.loadGLTF(ASSET_PATHS.motionCharacter, onProgress);
    this.animatedBase = await this.loadGLTF(ASSET_PATHS.animatedBase, onProgress);
    this.character.animations.push(...this.motionCharacter.animations);
    for (const [key, path] of Object.entries(ASSET_PATHS.botVariants)) {
      this.botVariants[key] = await this.loadGLTF(path, onProgress);
    }
    this.playableCharacters = {
      animated_base: this.animatedBase,
      ...this.botVariants,
    };
    for (const [key, path] of Object.entries(ASSET_PATHS.characters)) {
      this.playableCharacters[key] = await this.loadGLTF(path, onProgress);
    }
    for (const [key, path] of Object.entries(ASSET_PATHS.weapons)) {
      this.weapons[key] = await this.loadGLTF(path, onProgress);
    }
    this.prepare();
  }

  loadGLTF(path, onProgress) {
    return new Promise((resolve, reject) => {
      this.loader.load(path, resolve, (event) => {
        if (event.total) onProgress?.(event.loaded / event.total);
      }, reject);
    });
  }

  async loadMap(key) {
    if (this.maps[key]) return this.maps[key];
    const path = ASSET_PATHS.maps[key];
    if (!path) throw new Error(`Unknown map asset key: ${key}`);
    const gltf = await this.loadGLTF(path);
    gltf.scene.traverse((object) => {
      if (!object.isMesh) return;
      object.castShadow = false;
      object.receiveShadow = true;
      object.frustumCulled = true;
    });
    this.maps[key] = gltf;
    return gltf;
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
    this.character.scene.traverse((object) => {
      if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    for (const gltf of [...Object.values(this.botVariants), ...Object.values(this.playableCharacters), this.cc0Character]) {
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
