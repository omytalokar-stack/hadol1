import * as THREE from 'three';
import { GAME_CONFIG } from '../config.js';

export class Controls {
  constructor(game) {
    this.game = game;
    this.keys = new Set();
    this.yaw = 0;
    this.pitch = 0;
    this.moveForward = 0;
    this.moveRight = 0;
    this.jumpQueued = false;
    this.touchFlyUp = false;
    this.touchFlyDown = false;
    this.coverToggleQueued = false;
    this.crouch = false;
    this.sprint = false;
    this.ads = false;
    this.fireHeld = false;
    this.touchOverride = new URLSearchParams(location.search).has('touch');
    this.manualControlMode = false;
    this.touchEnabled = this.touchOverride || this.detectTouchDevice();
    this.touchBound = false;
    this.touchLookActive = false;
    this.touchLookPointer = null;
    this.touchLookLast = new THREE.Vector2();
    this.fireStickPointer = null;
    this.fireStickOrigin = new THREE.Vector2();
    this.fireStickLast = new THREE.Vector2();
    this.joystickPointer = null;
    this.joystickOrigin = new THREE.Vector2();
    this.joystickVector = new THREE.Vector2();
    this.pcBindings = this.loadPCBindings();
    this.touchActionMap = this.loadJSON('zonefall.touchActions', {
      'touch-fire': 'fire',
      'touch-ads': 'ads',
      'touch-reload': 'reload',
      'touch-medkit': 'medkit',
      'touch-jump': 'jump',
      'touch-crouch': 'crouch',
      'touch-sprint': 'sprint',
      'touch-cover': 'cover',
    });
    this.touchSettings = this.loadJSON('zonefall.touchSettings', {
      sensitivity: 1,
      lookSensitivity: 1,
      invertLook: false,
    });
    this.waitingForBinding = null;
    this.bind();
    this.bindDeviceDetection();
    this.setTouchEnabled(this.touchEnabled);
  }

  detectTouchDevice() {
    const mobileUserAgent = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
    const coarsePointer = matchMedia('(pointer: coarse)').matches;
    const compactViewport = matchMedia('(max-width: 820px)').matches;
    return mobileUserAgent || (navigator.maxTouchPoints > 0 && coarsePointer) || compactViewport;
  }

  bindDeviceDetection() {
    const allowAutomaticSwitch = () => !this.touchOverride && !this.manualControlMode;
    document.addEventListener('pointerdown', (event) => {
      if (!allowAutomaticSwitch()) return;
      if (event.pointerType === 'touch') this.setTouchEnabled(true);
      else if (event.pointerType === 'mouse' || event.pointerType === 'pen') this.setTouchEnabled(false);
    }, true);
    document.addEventListener('keydown', () => {
      if (allowAutomaticSwitch()) this.setTouchEnabled(false);
    }, true);

    const refresh = () => {
      if (allowAutomaticSwitch()) this.setTouchEnabled(this.detectTouchDevice());
    };
    addEventListener('resize', refresh);
    for (const query of [matchMedia('(pointer: coarse)'), matchMedia('(max-width: 820px)')]) {
      query.addEventListener?.('change', refresh);
    }
  }

  consumeCover() {
    const value = this.coverToggleQueued;
    this.coverToggleQueued = false;
    return value;
  }

  bind() {
    document.addEventListener('keydown', (event) => {
      if (this.waitingForBinding) {
        event.preventDefault();
        this.setPCBinding(this.waitingForBinding, event.code);
        this.waitingForBinding = null;
        return;
      }
      if (this.game.introActive) return;
      this.keys.add(event.code);
      const action = this.actionForCode(event.code);
      if (action === 'jump' && !this.game.activeModeConfig?.flight
        && (this.game.started || (!this.game.spectatorMode && !this.game.introActive))) {
        event.preventDefault();
        this.jumpQueued = true;
      }
      if (action === 'reload' && !this.game.spectatorMode && !this.game.introActive) {
        this.game.weaponSystem.reload();
      }
      if (action === 'medkit' && this.game.started && !this.game.spectatorMode) {
        this.game.useMedkit();
      }
      if (action === 'cover') {
        if (this.game.started && !this.game.spectatorMode) this.coverToggleQueued = true;
        else this.game.confirmLobbyDeploy();
      }
      if (action === 'crouch' && !this.game.activeModeConfig?.flight) this.crouch = true;
      if (action === 'sprint') this.sprint = true;
      if (/^Digit[1-2]$/.test(event.code) && !this.game.spectatorMode) {
        const slot = Number(event.code.slice(-1)) - 1;
        if (!this.game.started) this.game.selectLobbyLoadoutSlot(slot);
        else this.game.weaponSystem.switchSlot(slot);
      }
    });

    document.addEventListener('keyup', (event) => {
      this.keys.delete(event.code);
      const action = this.actionForCode(event.code);
      if (action === 'crouch') this.crouch = false;
      if (action === 'sprint') this.sprint = false;
    });

    document.addEventListener('mousemove', (event) => {
      const pointerLocked = document.pointerLockElement === this.game.canvas;
      const gameplayCanvasMove = (this.game.started || this.game.spectatorMode)
        && event.target === this.game.canvas;
      if (this.game.introActive || (!pointerLocked && !gameplayCanvasMove)) return;
      this.yaw -= event.movementX * 0.0022;
      this.pitch -= event.movementY * 0.0022;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.48, 1.48);
    });

    document.addEventListener('mousedown', (event) => {
      if (event.button === 0) {
        if (this.game.started && !this.game.spectatorMode) {
          this.fireHeld = true;
          this.game.weaponSystem.fire();
        } else if (event.target === this.game.canvas
          && !this.game.introActive && !this.game.spectatorMode
          && !this.game.getLobbyInteractionAt(event.clientX, event.clientY)) {
          this.fireHeld = true;
          this.game.weaponSystem.fire();
        }
      }
      if (event.button === 2 && !this.game.spectatorMode && !this.game.introActive) {
        this.game.weaponSystem.setADS(true);
      }
    });
    document.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.fireHeld = false;
      if (event.button === 2 && !this.game.spectatorMode) this.game.weaponSystem.setADS(false);
    });
    document.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('wheel', (event) => {
      if (this.game.introActive) return;
      event.preventDefault();
      if (!this.game.started || this.game.spectatorMode) this.game.cycleLobbyMap(event.deltaY > 0 ? 1 : -1);
      else this.game.weaponSystem.cycle(event.deltaY > 0 ? 1 : -1);
    }, { passive: false });

    this.game.canvas.addEventListener('click', () => {
      if (!this.touchEnabled && this.game.started && !this.game.spectatorMode) {
        this.requestPointerLock();
      }
    });
    this.game.canvas.addEventListener('pointerdown', (event) => {
      if ((this.game.started && !this.game.spectatorMode) || event.pointerType !== 'touch') return;
      this.touchLookPointer = event.pointerId;
      this.touchLookLast.set(event.clientX, event.clientY);
      this.game.canvas.setPointerCapture(event.pointerId);
    });
    this.game.canvas.addEventListener('pointermove', (event) => {
      if ((this.game.started && !this.game.spectatorMode) || event.pointerId !== this.touchLookPointer) return;
      const dx = event.clientX - this.touchLookLast.x;
      const dy = event.clientY - this.touchLookLast.y;
      this.yaw -= dx * 0.006 * this.touchSettings.lookSensitivity;
      this.pitch -= dy * 0.006 * this.touchSettings.lookSensitivity * (this.touchSettings.invertLook ? -1 : 1);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.2, 1.2);
      this.touchLookLast.set(event.clientX, event.clientY);
    });
    const resetLobbyLook = (event) => {
      if (event.pointerId === this.touchLookPointer) this.touchLookPointer = null;
    };
    this.game.canvas.addEventListener('pointerup', resetLobbyLook);
    this.game.canvas.addEventListener('pointercancel', resetLobbyLook);
  }

  clearInput() {
    this.keys.clear();
    this.moveForward = 0;
    this.moveRight = 0;
    this.jumpQueued = false;
    this.fireHeld = false;
    this.touchFlyUp = false;
    this.touchFlyDown = false;
    this.crouch = false;
    this.sprint = false;
    this.joystickVector.set(0, 0);
    this.joystickPointer = null;
    this.touchLookPointer = null;
    this.touchLookActive = false;
    this.resetFireStick();
    const knob = document.querySelector('#joystick-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  }

  requestPointerLock() {
    try {
      const request = this.game.canvas.requestPointerLock();
      request?.catch((error) => this.handlePointerLockFailure(error));
    } catch (error) {
      this.handlePointerLockFailure(error);
    }
  }

  handlePointerLockFailure(error) {
    if (['NotAllowedError', 'NotSupportedError', 'WrongDocumentError'].includes(error?.name)) {
      if (!this.pointerLockUnavailable) {
        console.warn('Pointer lock is unavailable; aim with the mouse while it is over the game.');
        this.pointerLockUnavailable = true;
      }
      return;
    }
    throw error;
  }

  enableTouch() {
    this.setTouchEnabled(true, true);
  }

  toggleDeviceMode() {
    this.setTouchEnabled(!this.touchEnabled, true);
  }

  setTouchEnabled(active, manual = false) {
    if (manual) {
      this.manualControlMode = true;
      this.touchOverride = false;
    }
    if (this.touchEnabled === active) {
      if (active && !this.touchBound) {
        this.bindTouch();
        this.touchBound = true;
      }
      this.game.ui?.setTouchControls(active);
      return;
    }
    this.touchEnabled = active;
    this.keys.clear();
    this.moveForward = 0;
    this.moveRight = 0;
    this.fireHeld = false;
    this.touchFlyUp = false;
    this.touchFlyDown = false;
    this.crouch = false;
    this.sprint = false;
    this.joystickPointer = null;
    this.joystickVector.set(0, 0);
    this.touchLookActive = false;
    this.touchLookPointer = null;
    this.resetFireStick();
    const knob = document.querySelector('#joystick-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
    if (active) {
      if (document.pointerLockElement) document.exitPointerLock();
      if (!this.touchBound) {
        this.bindTouch();
        this.touchBound = true;
      }
    } else if (this.game.weaponSystem?.ads) {
      this.game.weaponSystem.setADS(false);
    }
    this.game.ui?.setTouchControls(active);
  }

  bindTouch() {
    const joystick = document.querySelector('#joystick');
    const knob = document.querySelector('#joystick-knob');
    const aim = document.querySelector('#aim-pad');
    const fire = document.querySelector('#touch-fire');
    const ads = document.querySelector('#touch-ads');
    const reload = document.querySelector('#touch-reload');
    const medkit = document.querySelector('#touch-medkit');
    const jump = document.querySelector('#touch-jump');
    const crouch = document.querySelector('#touch-crouch');
    const sprint = document.querySelector('#touch-sprint');
    const cover = document.querySelector('#touch-cover');

    joystick.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      joystick.setPointerCapture(event.pointerId);
      this.joystickPointer = event.pointerId;
      this.joystickOrigin.set(event.clientX, event.clientY);
      this.joystickVector.set(0, 0);
    });
    joystick.addEventListener('pointermove', (event) => {
      if (event.pointerId !== this.joystickPointer) return;
      const dx = event.clientX - this.joystickOrigin.x;
      const dy = event.clientY - this.joystickOrigin.y;
      const length = Math.hypot(dx, dy);
      const max = 46;
      const scale = length > max ? max / length : 1;
      this.joystickVector.set(dx * scale, dy * scale);
      knob.style.transform = `translate(${this.joystickVector.x}px, ${this.joystickVector.y}px)`;
    });
    const resetJoystick = (event) => {
      if (event.pointerId !== this.joystickPointer) return;
      this.joystickPointer = null;
      this.joystickVector.set(0, 0);
      knob.style.transform = 'translate(0, 0)';
    };
    joystick.addEventListener('pointerup', resetJoystick);
    joystick.addEventListener('pointercancel', resetJoystick);

    aim.addEventListener('pointerdown', (event) => {
      aim.setPointerCapture(event.pointerId);
      this.touchLookPointer = event.pointerId;
      this.touchLookActive = true;
      this.touchLookLast.set(event.clientX, event.clientY);
    });
    aim.addEventListener('pointermove', (event) => {
      if (!this.touchLookActive || event.pointerId !== this.touchLookPointer) return;
      const dx = event.clientX - this.touchLookLast.x;
      const dy = event.clientY - this.touchLookLast.y;
      const lookScale = 0.006 * this.touchSettings.lookSensitivity;
      this.yaw -= dx * lookScale;
      this.pitch -= dy * lookScale * (this.touchSettings.invertLook ? -1 : 1);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.48, 1.48);
      this.touchLookLast.set(event.clientX, event.clientY);
    });
    const resetAim = (event) => {
      if (event.pointerId !== this.touchLookPointer) return;
      this.touchLookActive = false;
      this.touchLookPointer = null;
    };
    aim.addEventListener('pointerup', resetAim);
    aim.addEventListener('pointercancel', resetAim);

    for (const button of [fire, ads, reload, medkit, jump, crouch, sprint, cover]) {
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        if (button === fire && button.dataset.action === 'fire') {
          fire.setPointerCapture(event.pointerId);
          this.startFireStick(event);
        }
        this.performTouchAction(button.dataset.action, true);
      });
      button.addEventListener('pointerup', (event) => {
        this.performTouchAction(button.dataset.action, false);
        if (button === fire) this.resetFireStick(event);
      });
      button.addEventListener('pointercancel', (event) => {
        this.performTouchAction(button.dataset.action, false);
        if (button === fire) this.resetFireStick(event);
      });
    }
    fire.addEventListener('pointermove', (event) => this.moveFireStick(event));
    this.applyTouchMapping();
  }

  startFireStick(event) {
    this.fireStickPointer = event.pointerId;
    this.fireStickOrigin.set(event.clientX, event.clientY);
    this.fireStickLast.set(event.clientX, event.clientY);
    const knob = document.querySelector('#fire-stick-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  }

  moveFireStick(event) {
    if (event.pointerId !== this.fireStickPointer) return;
    const dx = event.clientX - this.fireStickOrigin.x;
    const dy = event.clientY - this.fireStickOrigin.y;
    const length = Math.hypot(dx, dy);
    const max = 30;
    const scale = length > max ? max / length : 1;
    const knob = document.querySelector('#fire-stick-knob');
    if (knob) knob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;

    const deltaX = event.clientX - this.fireStickLast.x;
    const deltaY = event.clientY - this.fireStickLast.y;
    const lookScale = 0.006 * this.touchSettings.lookSensitivity;
    this.yaw -= deltaX * lookScale;
    this.pitch -= deltaY * lookScale * (this.touchSettings.invertLook ? -1 : 1);
    this.pitch = THREE.MathUtils.clamp(this.pitch, -1.48, 1.48);
    this.fireStickLast.set(event.clientX, event.clientY);
  }

  resetFireStick(event) {
    if (event && event.pointerId !== this.fireStickPointer) return;
    this.fireStickPointer = null;
    const knob = document.querySelector('#fire-stick-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  }

  performTouchAction(action, active) {
    const flying = this.game.activeModeConfig?.flight;
    if (action === 'fire') {
      this.fireHeld = active;
      if (active) this.game.weaponSystem.fire();
    } else if (action === 'ads') {
      this.game.weaponSystem.setADS(active);
    } else if (action === 'reload' && active) {
      this.game.weaponSystem.reload();
    } else if (action === 'medkit' && active) {
      this.game.useMedkit();
    } else if (action === 'jump' && active) {
      if (flying) this.touchFlyUp = true;
      else this.jumpQueued = true;
    } else if (action === 'jump' && flying) {
      this.touchFlyUp = false;
    } else if (action === 'crouch') {
      if (flying) this.touchFlyDown = active;
      else this.crouch = active;
    } else if (action === 'sprint') {
      this.sprint = active;
    } else if (action === 'cover' && active) {
      this.game.toggleCover();
    }
  }

  update(dt) {
    if (this.touchEnabled) {
      this.moveForward = -this.joystickVector.y / 46 * this.touchSettings.sensitivity;
      this.moveRight = this.joystickVector.x / 46 * this.touchSettings.sensitivity;
    } else {
      this.moveForward = (this.keys.has(this.pcBindings.forward) ? 1 : 0)
        - (this.keys.has(this.pcBindings.backward) ? 1 : 0);
      this.moveRight = (this.keys.has(this.pcBindings.right) ? 1 : 0)
        - (this.keys.has(this.pcBindings.left) ? 1 : 0);
    }
    const flying = this.game.activeModeConfig?.flight;
    this.flyUp = Boolean(flying && ((this.touchEnabled && this.touchFlyUp)
      || (!this.touchEnabled && this.keys.has(this.pcBindings.jump))));
    this.flyDown = Boolean(flying && ((this.touchEnabled && this.touchFlyDown)
      || (!this.touchEnabled && this.keys.has(this.pcBindings.crouch))));
    if (this.fireHeld && !this.game.spectatorMode
      && (this.game.started || !this.game.introActive)) this.game.weaponSystem.fire();
  }

  consumeJump() {
    const value = this.jumpQueued;
    this.jumpQueued = false;
    return value;
  }

  loadJSON(key, fallback) {
    try {
      return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') };
    } catch {
      return fallback;
    }
  }

  loadPCBindings() {
      const defaults = {
        forward: 'KeyW',
        backward: 'KeyS',
        left: 'KeyA',
        right: 'KeyD',
        jump: 'Space',
        crouch: 'KeyC',
        sprint: 'ShiftLeft',
        reload: 'KeyR',
        medkit: 'Digit7',
        cover: 'KeyE',
      };
      const version = localStorage.getItem('zonefall.controlVersion');
      if (version !== '3') {
        localStorage.setItem('zonefall.controlVersion', '3');
        localStorage.setItem('zonefall.pcBindings', JSON.stringify(defaults));
        return defaults;
      }
      return this.loadJSON('zonefall.pcBindings', defaults);
  }

  saveSettings() {
    localStorage.setItem('zonefall.pcBindings', JSON.stringify(this.pcBindings));
    localStorage.setItem('zonefall.touchActions', JSON.stringify(this.touchActionMap));
    localStorage.setItem('zonefall.touchSettings', JSON.stringify(this.touchSettings));
  }

  resetBindings() {
    this.pcBindings = {
      forward: 'KeyW',
      backward: 'KeyS',
      left: 'KeyA',
      right: 'KeyD',
      jump: 'Space',
      crouch: 'KeyC',
      sprint: 'ShiftLeft',
      reload: 'KeyR',
      medkit: 'Digit7',
      cover: 'KeyE',
    };
    this.saveSettings();
    this.renderPCBindings();
  }

  actionForCode(code) {
    return Object.keys(this.pcBindings).find((action) => this.pcBindings[action] === code);
  }

  setPCBinding(action, code) {
    for (const [otherAction, boundCode] of Object.entries(this.pcBindings)) {
      if (boundCode === code && otherAction !== action) delete this.pcBindings[otherAction];
    }
    this.pcBindings[action] = code;
    this.saveSettings();
    this.renderPCBindings();
  }

  bindSettingsUI(ui) {
    this.settingsUI = ui;
    this.renderPCBindings();
    this.renderTouchBindings();
    ui.touchSensitivity.value = this.touchSettings.sensitivity;
    ui.lookSensitivity.value = this.touchSettings.lookSensitivity;
    ui.invertLook.checked = this.touchSettings.invertLook;
    ui.touchSensitivity.addEventListener('input', () => {
      this.touchSettings.sensitivity = Number(ui.touchSensitivity.value);
      this.saveSettings();
    });
    ui.lookSensitivity.addEventListener('input', () => {
      this.touchSettings.lookSensitivity = Number(ui.lookSensitivity.value);
      this.saveSettings();
    });
    ui.invertLook.addEventListener('change', () => {
      this.touchSettings.invertLook = ui.invertLook.checked;
      this.saveSettings();
    });
    ui.masterVolume.value = this.game.audio.volume * 100;
    ui.effectsToggle.checked = this.game.audio.enabled;
    ui.masterVolume.addEventListener('input', () => {
      this.game.audio.setVolume(Number(ui.masterVolume.value) / 100);
    });
    ui.effectsToggle.addEventListener('change', () => {
      this.game.audio.setEnabled(ui.effectsToggle.checked);
    });
    document.querySelector('#test-sound').addEventListener('click', () => {
      this.game.audio.ui();
      this.game.audio.gunshot('Pistol');
    });
    document.querySelector('#reset-bindings').addEventListener('click', () => this.resetBindings());
  }

  renderPCBindings() {
    if (!this.settingsUI) return;
    const labels = {
      forward: 'Move forward',
      backward: 'Move backward',
      left: 'Move left',
      right: 'Move right',
      jump: 'Jump',
      crouch: 'Crouch',
      sprint: 'Sprint',
      reload: 'Reload',
      medkit: 'Use medkit',
      cover: 'Enter / exit cover',
    };
    this.settingsUI.pcBindingList.innerHTML = '';
    for (const [action, label] of Object.entries(labels)) {
      const row = document.createElement('div');
      row.className = 'binding-row';
      row.innerHTML = `<span>${label}</span><button data-bind="${action}">${this.formatCode(this.pcBindings[action])}</button>`;
      row.querySelector('button').addEventListener('click', () => {
        this.waitingForBinding = action;
        row.querySelector('button').textContent = 'PRESS KEY';
      });
      this.settingsUI.pcBindingList.append(row);
    }
  }

  renderTouchBindings() {
    if (!this.settingsUI) return;
    const actions = ['fire', 'ads', 'reload', 'medkit', 'jump', 'crouch', 'sprint', 'cover'];
    const labels = {
      'touch-fire': 'Fire',
      'touch-ads': 'ADS',
      'touch-reload': 'Reload',
      'touch-medkit': 'Medkit',
      'touch-jump': 'Jump',
      'touch-crouch': 'Crouch',
      'touch-sprint': 'Sprint',
      'touch-cover': 'Cover',
    };
    this.settingsUI.touchBindingList.innerHTML = '';
    for (const [buttonId, label] of Object.entries(labels)) {
      const row = document.createElement('label');
      row.className = 'touch-binding-row';
      row.innerHTML = `<span>${label} button</span><select>${actions.map((action) => `<option value="${action}">${action.toUpperCase()}</option>`).join('')}</select>`;
      const select = row.querySelector('select');
      select.value = this.touchActionMap[buttonId];
      select.addEventListener('change', () => {
        this.touchActionMap[buttonId] = select.value;
        this.saveSettings();
        this.applyTouchMapping();
      });
      this.settingsUI.touchBindingList.append(row);
    }
  }

  applyTouchMapping() {
    const labels = {
      fire: 'FIRE',
      ads: 'ADS',
      reload: 'R',
      medkit: 'MED',
      jump: 'JUMP',
      crouch: 'CROUCH',
      sprint: 'SPRINT',
      cover: 'COVER',
    };
    for (const [buttonId, action] of Object.entries(this.touchActionMap)) {
      const button = document.querySelector(`#${buttonId}`);
      if (!button) continue;
      button.dataset.action = action;
      if (buttonId === 'touch-fire' && action === 'fire') {
        button.classList.add('fire-stick');
        button.innerHTML = '<span class="fire-stick-label">DRAG · FIRE</span><span id="fire-stick-knob" aria-hidden="true"></span>';
      } else {
        button.classList.remove('fire-stick');
        button.textContent = labels[action];
      }
    }
  }

  formatCode(code) {
    if (!code) return 'UNBOUND';
    return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Shift/, 'SHIFT ').replace(/^Arrow/, 'ARROW ');
  }
}
