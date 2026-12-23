import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ASSET_PATHS } from '../config.js';
import { AssetManager } from './AssetManager.js';

const createGltf = () => ({
  scene: new THREE.Group(),
  animations: [],
});

describe('AssetManager lobby loading', () => {
  it('loads the cockpit, active operator, and starting weapons without waiting for maps', async () => {
    const assets = new AssetManager();
    const loadGLTF = vi.spyOn(assets, 'loadGLTF').mockImplementation(async () => createGltf());

    await assets.loadLobbyCore('animated_base', ['pistol', 'assault_rifle']);

    expect(loadGLTF).toHaveBeenCalledTimes(4);
    expect(loadGLTF).toHaveBeenCalledWith(ASSET_PATHS.lobbyRoom);
    expect(loadGLTF).toHaveBeenCalledWith(ASSET_PATHS.animatedBase);
    expect(loadGLTF).toHaveBeenCalledWith(ASSET_PATHS.weapons.pistol);
    expect(loadGLTF).toHaveBeenCalledWith(ASSET_PATHS.weapons.assault_rifle);
    expect(assets.maps.city).toBeUndefined();
    expect(assets.playableCharacters.animated_base).toBe(assets.animatedBase);
  });

  it('shares an in-flight map load between preview and deploy requests', async () => {
    const assets = new AssetManager();
    let resolveLoad;
    const gltf = createGltf();
    const loadGLTF = vi.spyOn(assets, 'loadGLTF').mockImplementation(
      () => new Promise((resolve) => { resolveLoad = resolve; }),
    );

    const preview = assets.loadMap('city');
    const deploy = assets.loadMap('city');
    expect(loadGLTF).toHaveBeenCalledTimes(1);

    resolveLoad(gltf);
    await expect(preview).resolves.toBe(gltf);
    await expect(deploy).resolves.toBe(gltf);
  });
});
