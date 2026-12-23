const QUALITY_ORDER = ['low', 'medium', 'high'];

export function detectInitialQuality({
  deviceMemory = 0,
  hardwareConcurrency = 0,
  coarsePointer = false,
} = {}) {
  if (coarsePointer || (deviceMemory > 0 && deviceMemory <= 4)
    || (hardwareConcurrency > 0 && hardwareConcurrency <= 4)) return 'low';
  if (deviceMemory >= 8 && hardwareConcurrency >= 8) return 'high';
  return 'medium';
}

export class AdaptiveQuality {
  constructor({ initialTier, onTierChange, sampleSeconds = 3 }) {
    this.tier = initialTier;
    this.onTierChange = onTierChange;
    this.sampleSeconds = sampleSeconds;
    this.elapsed = 0;
    this.frames = 0;
    this.slowSamples = 0;
    this.fastSamples = 0;
    this.automatic = true;
  }

  setAutomatic(automatic) {
    this.automatic = automatic;
    this.elapsed = 0;
    this.frames = 0;
    this.slowSamples = 0;
    this.fastSamples = 0;
  }

  observe(frameSeconds) {
    if (!this.automatic || !Number.isFinite(frameSeconds)
      || frameSeconds <= 0 || frameSeconds >= 0.5) return;
    this.elapsed += frameSeconds;
    this.frames += 1;
    if (this.elapsed < this.sampleSeconds) return;

    const fps = this.frames / this.elapsed;
    this.elapsed = 0;
    this.frames = 0;
    this.slowSamples = fps < 27 ? this.slowSamples + 1 : 0;
    this.fastSamples = fps > 52 ? this.fastSamples + 1 : 0;

    let nextTier = this.tier;
    const index = QUALITY_ORDER.indexOf(this.tier);
    if (this.slowSamples >= 2 && index > 0) {
      nextTier = QUALITY_ORDER[index - 1];
      this.slowSamples = 0;
      this.fastSamples = 0;
    } else if (this.fastSamples >= 3 && index < QUALITY_ORDER.length - 1) {
      nextTier = QUALITY_ORDER[index + 1];
      this.slowSamples = 0;
      this.fastSamples = 0;
    }

    if (nextTier !== this.tier) {
      this.tier = nextTier;
      this.onTierChange(nextTier);
    }
  }
}
