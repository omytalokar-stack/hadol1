import { describe, expect, it, vi } from 'vitest';
import { AdaptiveQuality, detectInitialQuality } from './AdaptiveQuality.js';

describe('automatic graphics quality', () => {
  it('starts on low settings for constrained and touch devices', () => {
    expect(detectInitialQuality({ deviceMemory: 4, hardwareConcurrency: 8 })).toBe('low');
    expect(detectInitialQuality({ deviceMemory: 8, hardwareConcurrency: 8, coarsePointer: true }))
      .toBe('low');
  });

  it('selects high settings only when both memory and CPU capacity are strong', () => {
    expect(detectInitialQuality({ deviceMemory: 8, hardwareConcurrency: 8 })).toBe('high');
    expect(detectInitialQuality({ deviceMemory: 8, hardwareConcurrency: 4 })).toBe('low');
  });

  it('reduces quality after sustained low frame rate without oscillating', () => {
    const onTierChange = vi.fn();
    const quality = new AdaptiveQuality({
      initialTier: 'medium',
      onTierChange,
      sampleSeconds: 1,
    });

    for (let i = 0; i < 30; i += 1) quality.observe(1 / 15);
    expect(quality.tier).toBe('medium');
    for (let i = 0; i < 30; i += 1) quality.observe(1 / 15);
    expect(quality.tier).toBe('low');
    expect(onTierChange).toHaveBeenCalledOnce();
  });

  it('does not change user-selected quality or react to background-tab pauses', () => {
    const onTierChange = vi.fn();
    const quality = new AdaptiveQuality({
      initialTier: 'high',
      onTierChange,
      sampleSeconds: 1,
    });
    quality.setAutomatic(false);
    for (let i = 0; i < 60; i += 1) quality.observe(1 / 15);
    quality.setAutomatic(true);
    quality.observe(3);

    expect(quality.tier).toBe('high');
    expect(onTierChange).not.toHaveBeenCalled();
  });
});
