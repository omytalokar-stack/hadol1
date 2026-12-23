import * as THREE from 'three';

const GUNSHOT_CLIP_SECONDS = Object.freeze({
  pistol: 1.45,
  smg: 0.6,
  assault_rifle: 1.65,
  shotgun: 0.7,
  sniper: 2.4,
  lmg: 0.55,
});

export class AudioManager {
  constructor(game) {
    this.game = game;
    this.context = null;
    this.master = null;
    this.volume = Number(localStorage.getItem('zonefall.volume') ?? '0.16');
    this.enabled = localStorage.getItem('zonefall.soundEnabled') !== 'false';
    this.buffers = {};
    this.samples = {};
    this.paths = {
      pistol: '/assets/audio/pistol.wav',
      smg: '/assets/audio/smg.ogg',
      assault_rifle: '/assets/audio/assault_rifle.wav',
      shotgun: '/assets/audio/shotgun.wav',
      sniper: '/assets/audio/sniper.wav',
      lmg: '/assets/audio/lmg.ogg',
      reload: '/assets/audio/reload.ogg',
      bolt: '/assets/audio/bolt.ogg',
      footstep_concrete: '/assets/audio/footstep_concrete.ogg',
      footstep_grass: '/assets/audio/footstep_grass.ogg',
      footstep_metal: '/assets/audio/footstep_metal.ogg',
      hit: '/assets/audio/hit.ogg',
      jump: '/assets/audio/jump.ogg',
      land: '/assets/audio/land.ogg',
      zone: '/assets/audio/zone_hum.ogg',
      rain: '/assets/audio/rain.ogg',
      ui: '/assets/audio/ui.ogg',
    };
    this.loadSamples();
  }

  ensure() {
    if (this.context) return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    this.context = new AudioContext();
    this.master = this.context.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.context.destination);
  }

  resume() {
    this.ensure();
    if (this.context?.state === 'suspended') this.context.resume();
  }

  async loadSamples() {
    for (const [name, path] of Object.entries(this.paths)) {
      const audio = new Audio(path);
      audio.preload = 'auto';
      this.samples[name] = audio;
      try {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Audio file failed: ${path}`);
        const data = await response.arrayBuffer();
        this.ensure();
        if (this.context) {
          this.buffers[name] = await this.context.decodeAudioData(data.slice(0));
        }
      } catch (error) {
        console.error(error);
      }
    }
  }

  playSample(name, volume = 1, maxDuration = null) {
    if (!this.enabled) return;
    const sample = this.samples[name];
    if (!sample) return;
    const copy = sample.cloneNode();
    copy.volume = Math.max(0, Math.min(1, volume * this.volume * 5));
    const playback = copy.play();
    if (Number.isFinite(maxDuration)) {
      playback.then(() => {
        setTimeout(() => copy.pause(), maxDuration * 1000);
      }).catch((error) => console.error(error));
    } else {
      playback.catch((error) => console.error(error));
    }
  }

  playPositionalSample(name, position, volume = 1, updateMeter = true, maxDuration = null) {
    if (!this.enabled || !position) return;
    this.resume();
    const buffer = this.buffers[name];
    if (!buffer || !this.context) {
      this.playSample(name, volume, maxDuration);
      return;
    }
    const source = this.context.createBufferSource();
    const panner = this.context.createPanner();
    const gain = this.context.createGain();
    source.buffer = buffer;
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 8;
    panner.maxDistance = 180;
    panner.rolloffFactor = 1.45;
    panner.positionX.value = position.x;
    panner.positionY.value = position.y;
    panner.positionZ.value = position.z;
    gain.gain.value = volume * this.volume * 3.2;
    source.connect(panner);
    panner.connect(gain);
    gain.connect(this.master);
    if (Number.isFinite(maxDuration)) {
      source.start(0, 0, Math.min(maxDuration, buffer.duration));
    } else {
      source.start();
    }
    if (updateMeter) this.updateGunfireMeter(position);
  }

  updateListener() {
    if (!this.context || !this.game?.camera) return;
    const camera = this.game.camera;
    const position = camera.getWorldPosition(this.game.tempVector);
    const forward = camera.getWorldDirection(this.game.tempDirection);
    const up = camera.up.clone().applyQuaternion(camera.quaternion);
    const listener = this.context.listener;
    listener.positionX.value = position.x;
    listener.positionY.value = position.y;
    listener.positionZ.value = position.z;
    listener.forwardX.value = forward.x;
    listener.forwardY.value = forward.y;
    listener.forwardZ.value = forward.z;
    listener.upX.value = up.x;
    listener.upY.value = up.y;
    listener.upZ.value = up.z;
  }

  updateGunfireMeter(position) {
    if (!this.game?.camera) return;
    const listener = this.game.camera.getWorldPosition(this.game.tempVector);
    const delta = position.clone().sub(listener);
    const distance = delta.length();
    const forward = this.game.camera.getWorldDirection(this.game.tempDirection);
    const bearing = Math.atan2(delta.x, delta.z) - Math.atan2(forward.x, forward.z);
    const degrees = (THREE.MathUtils.radToDeg(bearing) + 360) % 360;
    this.game.ui.updateGunfireMeter(distance, degrees);
  }

  gunshot(key, position = null) {
    if (!this.enabled) return;
    this.resume();
    const name = String(key).toLowerCase();
    const clipDuration = GUNSHOT_CLIP_SECONDS[name] ?? null;
    if (position) this.playPositionalSample(name, position, 1, true, clipDuration);
    else this.playSample(name, 0.85, clipDuration);
  }

  hit() {
    this.playSample('hit', 0.55);
  }

  reload() {
    this.playSample('reload', 0.7);
  }

  bolt() {
    this.playSample('bolt', 0.55);
  }

  footstep(surface, position = null, occluded = false) {
    const name = `footstep_${surface}`;
    if (!position) {
      this.playSample(name, 0.48);
      return;
    }
    const listener = this.game.camera.getWorldPosition(this.game.tempVector);
    const distance = position.distanceTo(listener);
    if (distance > 28) return;
    const rolloff = 1 - THREE.MathUtils.smoothstep(distance, 8, 28);
    const occlusion = occluded ? 0.34 : 1;
    this.playPositionalSample(name, position, 0.48 * rolloff * occlusion, false);
  }

  jump() {
    this.playSample('jump', 0.5);
  }

  land() {
    this.playSample('land', 0.5);
  }

  zone() {
    this.playSample('zone', 0.55);
  }

  ui() {
    this.playSample('ui', 0.7);
  }

  rain(enabled) {
    if (!enabled) {
      this.rainLoop?.pause();
      return;
    }
    if (!this.rainLoop) {
      const sample = this.samples.rain;
      if (!sample) return;
      this.rainLoop = sample.cloneNode();
      this.rainLoop.loop = true;
      this.rainLoop.volume = this.volume;
    }
    this.rainLoop.play().catch((error) => console.error(error));
  }

  setVolume(value) {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master) this.master.gain.value = this.volume;
    if (this.rainLoop) this.rainLoop.volume = this.volume;
    localStorage.setItem('zonefall.volume', String(this.volume));
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    localStorage.setItem('zonefall.soundEnabled', String(enabled));
  }
}
