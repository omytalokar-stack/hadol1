import * as THREE from 'three';
import { AdaptiveQuality, detectInitialQuality } from './AdaptiveQuality.js';

export class WeatherSystem {
  constructor(game) {
    this.game = game;
    this.enabled = false;
    const coarsePointer = matchMedia('(pointer: coarse)').matches;
    const initialPreset = detectInitialQuality({
      deviceMemory: navigator.deviceMemory || 0,
      hardwareConcurrency: navigator.hardwareConcurrency || 0,
      coarsePointer,
    });
    this.preset = initialPreset;
    this.qualityMode = 'auto';
    this.rain = null;
    this.positions = null;
    this.count = 400;
    this.adaptiveQuality = new AdaptiveQuality({
      initialTier: initialPreset,
      onTierChange: (tier) => this.applyQuality(tier),
    });
    this.createSky();
    this.createRain();
    this.applyQuality(initialPreset);
  }

  createSky() {
    const geometry = new THREE.SphereGeometry(420, 32, 16);
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: true,
      uniforms: {
        topColor: { value: new THREE.Color(0x4d91bd) },
        horizonColor: { value: new THREE.Color(0xb7d2df) },
        bottomColor: { value: new THREE.Color(0x3a4b56) },
        sunDirection: { value: new THREE.Vector3(-0.45, 0.62, -0.65).normalize() },
        sunColor: { value: new THREE.Color(0xffe5b5) },
        sunStrength: { value: 1 },
      },
      vertexShader: `
        varying vec3 vSkyDirection;
        void main() {
          vSkyDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDirection;
        uniform vec3 sunColor;
        uniform float sunStrength;
        varying vec3 vSkyDirection;
        void main() {
          vec3 direction = normalize(vSkyDirection);
          float elevation = direction.y;
          vec3 sky = mix(bottomColor, horizonColor, smoothstep(-0.34, 0.0, elevation));
          sky = mix(sky, topColor, smoothstep(0.0, 0.72, elevation));
          float sun = max(dot(direction, normalize(sunDirection)), 0.0);
          float disc = smoothstep(0.9993, 0.99995, sun);
          float glow = pow(sun, 256.0) * 0.7;
          sky += sunColor * (disc * 2.2 + glow) * sunStrength;
          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.sky = new THREE.Mesh(geometry, material);
    this.sky.frustumCulled = false;
    this.game.scene.add(this.sky);
  }

  setSkyMode(mode) {
    const modes = {
      day: {
        top: 0x4d91bd,
        horizon: 0xb7d2df,
        bottom: 0x3a4b56,
        fog: 0xb7d2df,
        sun: 0xffe5b5,
        strength: 1,
      },
      overcast: {
        top: 0x596774,
        horizon: 0x8c969c,
        bottom: 0x4d5559,
        fog: 0x8c969c,
        sun: 0xdde3e7,
        strength: 0.15,
      },
      storm: {
        top: 0x1d2933,
        horizon: 0x40515b,
        bottom: 0x17242c,
        fog: 0x40515b,
        sun: 0xaebbc2,
        strength: 0.08,
      },
    };
    const values = modes[mode] || modes.day;
    this.sky.material.uniforms.topColor.value.set(values.top);
    this.sky.material.uniforms.horizonColor.value.set(values.horizon);
    this.sky.material.uniforms.bottomColor.value.set(values.bottom);
    this.sky.material.uniforms.sunColor.value.set(values.sun);
    this.sky.material.uniforms.sunStrength.value = values.strength;
    this.game.scene.fog.color.set(values.fog);
    localStorage.setItem('zonefall.skyMode', mode);
  }

  createRain() {
    this.positions = new Float32Array(this.count * 3);
    this.resetPositions();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0x9ccdf5,
      size: 0.055,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.rain = new THREE.Points(geometry, material);
    this.rain.visible = false;
    this.game.scene.add(this.rain);
  }

  resetPositions() {
    for (let i = 0; i < this.count; i += 1) {
      this.positions[i * 3] = (Math.random() - 0.5) * 90;
      this.positions[i * 3 + 1] = Math.random() * 45;
      this.positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.rain.visible = enabled;
    this.game.audio.rain(enabled);
    localStorage.setItem('zonefall.rainEnabled', String(enabled));
  }

  applyPreset(preset, persist = true) {
    if (preset === 'auto') {
      this.qualityMode = 'auto';
      this.adaptiveQuality.setAutomatic(true);
      this.applyQuality(this.adaptiveQuality.tier);
      if (persist) localStorage.setItem('zonefall.qualityMode', 'auto');
      return;
    }

    this.qualityMode = 'manual';
    this.adaptiveQuality.setAutomatic(false);
    this.applyQuality(preset);
    if (persist) {
      localStorage.setItem('zonefall.qualityMode', 'manual');
      localStorage.setItem('zonefall.weatherPreset', preset);
    }
  }

  applyQuality(preset) {
    this.preset = preset;
    const settings = {
      low: { count: 100, fog: 0.006, exposure: 1.02, pixelRatio: 0.72, shadowSize: 256, botAnimationInterval: 0.3, botUpdateInterval: 0.1 },
      medium: { count: 500, fog: 0.014, exposure: 0.98, pixelRatio: 1.05, shadowSize: 768, botAnimationInterval: 0.16, botUpdateInterval: 1 / 18 },
      high: { count: 1800, fog: 0.022, exposure: 0.94, pixelRatio: 1.5, shadowSize: 1536, botAnimationInterval: 0.1, botUpdateInterval: 1 / 24 },
    }[preset];
    if (!settings) throw new Error(`Unknown graphics quality preset: ${preset}`);
    this.count = settings.count;
    this.game.offscreenAnimationInterval = settings.botAnimationInterval;
    this.game.botUpdateInterval = settings.botUpdateInterval;
    this.positions = new Float32Array(this.count * 3);
    this.resetPositions();
    this.rain.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.rain.geometry.attributes.position.needsUpdate = true;
    this.game.scene.fog.density = settings.fog;
    this.game.renderer.toneMappingExposure = settings.exposure;
    this.game.renderer.setPixelRatio(Math.min(globalThis.devicePixelRatio || 1, settings.pixelRatio));
    this.game.renderer.setSize(innerWidth, innerHeight, false);
    this.game.renderer.shadowMap.enabled = preset !== 'low';
    if (this.game.sun) {
      this.game.sun.castShadow = preset !== 'low';
      this.game.sun.shadow.mapSize.set(settings.shadowSize, settings.shadowSize);
      this.game.sun.shadow.map?.dispose();
      this.game.sun.shadow.map = null;
      this.game.sun.shadow.needsUpdate = true;
    }
  }

  updatePerformance(frameSeconds) {
    this.adaptiveQuality.observe(frameSeconds);
  }

  bindSettingsUI(ui) {
    const savedRain = localStorage.getItem('zonefall.rainEnabled') === 'true';
    const savedMode = localStorage.getItem('zonefall.qualityMode');
    const savedPreset = savedMode === 'manual'
      ? localStorage.getItem('zonefall.weatherPreset') || 'low'
      : 'auto';
    const savedSky = localStorage.getItem('zonefall.skyMode') || 'day';
    ui.rainToggle.checked = savedRain;
    ui.weatherPreset.value = savedPreset;
    ui.skyMode.value = savedSky;
    ui.rainToggle.addEventListener('change', () => this.setEnabled(ui.rainToggle.checked));
    ui.weatherPreset.addEventListener('change', () => this.applyPreset(ui.weatherPreset.value));
    ui.skyMode.addEventListener('change', () => this.setSkyMode(ui.skyMode.value));
    this.applyPreset(savedPreset, false);
    this.setSkyMode(savedSky);
    this.setEnabled(savedRain);
  }

  update(dt) {
    if (this.sky) this.sky.position.copy(this.game.camera.position);
    if (!this.enabled) return;
    const camera = this.game.camera.position;
    this.rain.position.set(camera.x, 0, camera.z);
    const position = this.rain.geometry.attributes.position;
    for (let i = 0; i < this.count; i += 1) {
      const yIndex = i * 3 + 1;
      position.array[yIndex] -= dt * 34;
      if (position.array[yIndex] < -2) position.array[yIndex] = 45;
    }
    position.needsUpdate = true;
  }
}
