import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { BotAI } from './BotAI.js';

describe('BotAI', () => {
  it('caches line-of-sight raycasts briefly and refreshes when the target changes', () => {
    const mapPhysics = { candidateMeshes: vi.fn(() => []) };
    const bot = { root: { position: new THREE.Vector3(0, 0, 0) } };
    const target = { root: { position: new THREE.Vector3(10, 0, 0) } };
    const nextTarget = { root: { position: new THREE.Vector3(-10, 0, 0) } };
    const ai = new BotAI({ mapPhysics }, bot);

    expect(ai.hasLineOfSight(target, 100)).toBe(true);
    expect(ai.hasLineOfSight(target, 200)).toBe(true);
    expect(mapPhysics.candidateMeshes).toHaveBeenCalledTimes(1);

    expect(ai.hasLineOfSight(nextTarget, 200)).toBe(true);
    expect(mapPhysics.candidateMeshes).toHaveBeenCalledTimes(2);
    expect(ai.hasLineOfSight(nextTarget, 400)).toBe(true);
    expect(mapPhysics.candidateMeshes).toHaveBeenCalledTimes(3);
  });
});
