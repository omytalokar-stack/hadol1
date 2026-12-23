import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { AudioManager } from './AudioManager.js';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('gunshot playback', () => {
  it('cuts the multi-shot pistol recording after its first shot', async () => {
    const copy = {
      volume: 0,
      play: vi.fn().mockResolvedValue(),
      pause: vi.fn(),
    };
    let stopPlayback;
    const timeout = vi.spyOn(globalThis, 'setTimeout').mockImplementation((callback, duration) => {
      expect(duration).toBe(1450);
      stopPlayback = callback;
      return 0;
    });
    const audio = {
      enabled: true,
      volume: 0.16,
      samples: { pistol: { cloneNode: () => copy } },
    };

    AudioManager.prototype.playSample.call(audio, 'pistol', 0.85, 1.45);
    await Promise.resolve();

    expect(timeout).toHaveBeenCalledOnce();
    stopPlayback();
    expect(copy.pause).toHaveBeenCalledOnce();
  });

  it('limits positional gunshots to one shot', () => {
    const source = { connect: vi.fn(), start: vi.fn() };
    const panner = {
      connect: vi.fn(),
      positionX: { value: 0 },
      positionY: { value: 0 },
      positionZ: { value: 0 },
    };
    const gain = { connect: vi.fn(), gain: { value: 0 } };
    const audio = {
      enabled: true,
      volume: 0.16,
      master: {},
      buffers: { pistol: { duration: 6.8 } },
      context: {
        createBufferSource: () => source,
        createPanner: () => panner,
        createGain: () => gain,
      },
      resume: vi.fn(),
      updateGunfireMeter: vi.fn(),
    };

    AudioManager.prototype.playPositionalSample.call(
      audio,
      'pistol',
      new THREE.Vector3(1, 2, 3),
      1,
      true,
      1.45,
    );

    expect(source.start).toHaveBeenCalledWith(0, 0, 1.45);
  });

  it('normalizes weapon keys before selecting the shot sample', () => {
    const audio = {
      enabled: true,
      resume: vi.fn(),
      playSample: vi.fn(),
      playPositionalSample: vi.fn(),
    };

    AudioManager.prototype.gunshot.call(audio, 'Pistol');

    expect(audio.playSample).toHaveBeenCalledWith('pistol', 0.85, 1.45);
  });
});
