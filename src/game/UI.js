export class UI {
  constructor() {
    this.root = document.querySelector('#app');
    const uiRoot = document.createElement('div');
    uiRoot.id = 'ui-root';
    this.root.append(uiRoot);
    uiRoot.innerHTML = `
      <div id="hud">
        <div class="top-left panel">
          <div class="label">TEAM</div>
          <div id="team-count" class="value">4 / 12</div>
          <div class="label">ZONE</div>
          <div id="zone-radius" class="value">120m</div>
        </div>
        <div class="top-center">
          <div id="match-status">DEPLOYING</div>
          <div id="mode-indicator">ALL GUNS</div>
          <div id="match-time">06:00</div>
        </div>
        <div class="top-right panel">
          <div id="health-label">HEALTH</div>
          <div id="health-value">100</div>
          <div class="health-track"><div id="health-bar"></div></div>
          <div id="medkit-count">MEDKITS ×0 · 7 TO HEAL</div>
          <button id="use-medkit-button" type="button" hidden>USE MEDKIT · 7</button>
        </div>
        <div id="crosshair"><i></i><i></i><i></i><i></i></div>
        <div id="hitmarker"><span></span><span></span><span></span><span></span></div>
        <div id="damage-vignette"></div>
        <div id="zone-vignette"></div>
        <div id="reload-label">RELOADING</div>
        <div id="gunfire-meter">NEARBY FIRE · --m · --°</div>
        <div id="cover-status">FIRST PERSON</div>
        <div id="weapon-hud" class="panel">
          <div id="weapon-name">Pistol</div>
          <div id="ammo">12 / 48</div>
          <div id="weapon-category">PISTOL</div>
        </div>
        <div id="ammo-mobile" class="panel" aria-live="polite">12 / 48</div>
        <div id="weapon-bar"></div>
        <div id="kill-feed"></div>
        <button id="settings-button" aria-label="Open settings">•••</button>
      </div>
      <div id="start-overlay" class="overlay">
        <section id="lobby-hud" aria-live="polite">
          <strong class="lobby-brand">ZONEFALL</strong>
          <span class="lobby-tagline">TACTICAL URBAN SURVIVAL</span>
          <span id="lobby-profile-name">LOCAL OPERATOR</span>
          <span id="lobby-instructions">WASD MOVE · CLICK RACKS, MAPS, AND MODES</span>
          <span class="lobby-map-row">MAP
            <button id="lobby-map-prev" type="button" aria-label="Previous map">‹</button>
            <b id="lobby-map-name">CITY AT WAR</b>
            <button id="lobby-map-next" type="button" aria-label="Next map">›</button>
          </span>
          <span>OPERATOR <b id="lobby-character-name">OPERATIVE</b></span>
          <span>MODE <b id="lobby-mode-name">ALL GUNS</b> · LOADOUT <b id="lobby-weapon-name">PISTOL</b></span>
          <span>CARRY <b id="lobby-loadout">1 PISTOL · 2 ASSAULT RIFLE</b> · SLOT <b id="lobby-slot">1</b></span>
          <span id="lobby-deploy-status">CLICK 3D RACKS, TABLE TOKENS, OR PODS</span>
        </section>
        <div id="lobby-character-picker" aria-label="Change operator">
          <button id="lobby-character-prev" type="button" aria-label="Previous operator">‹</button>
          <span><small>CHANGE OPERATOR</small><strong id="lobby-character-picker-name">OPERATIVE</strong></span>
          <button id="lobby-character-next" type="button" aria-label="Next operator">›</button>
        </div>
        <button id="lobby-deploy-button" type="button">FIND ONLINE MATCH</button>
        <button id="install-app" type="button" hidden>INSTALL APP</button>
      </div>
      <div id="intro-overlay">
        <div class="intro-copy">
          <span>ZONEFALL · OPERATIONS DIVISION</span>
          <h1>WELCOME TO OM UNIVERSE</h1>
          <p>YOUR DEPLOYMENT BEGINS IN THE LOBBY</p>
        </div>
        <button id="intro-skip">SKIP INTRO</button>
      </div>
      <div id="profile-overlay" class="profile-overlay hidden">
        <form id="profile-form" class="profile-panel">
          <span class="profile-kicker">LOCAL OPERATOR PROFILE</span>
          <h2>IDENTIFY YOURSELF</h2>
          <label for="profile-nickname">Nickname</label>
          <input id="profile-nickname" maxlength="18" minlength="2" autocomplete="nickname" required>
          <label for="profile-id4">Four-digit player ID</label>
          <div class="profile-id-row">
            <input id="profile-id4" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required>
            <button id="profile-generate-id" type="button">NEW ID</button>
          </div>
          <p id="profile-error" role="alert"></p>
          <button class="profile-submit" type="submit">SAVE PROFILE</button>
          <small>Saved on this device. You can reset it by clearing site storage.</small>
        </form>
      </div>
      <div id="deploy-fade" aria-hidden="true"></div>
      <div id="end-overlay" class="overlay hidden">
        <div id="end-title">MATCH OVER</div>
        <div id="end-detail"></div>
        <button id="restart-button">PLAY AGAIN</button>
      </div>
      <div id="mobile-controls">
        <div id="joystick"><div id="joystick-knob"></div></div>
        <div id="aim-pad"></div>
        <button id="touch-fire" class="touch-action fire" aria-label="Drag to aim and hold to fire">FIRE</button>
        <button id="touch-ads" class="touch-action">ADS</button>
        <button id="touch-reload" class="touch-action">R</button>
        <button id="touch-medkit" class="touch-action">MED</button>
        <button id="touch-jump" class="touch-action">JUMP</button>
        <button id="touch-crouch" class="touch-action">CROUCH</button>
        <button id="touch-sprint" class="touch-action">SPRINT</button>
        <button id="touch-cover" class="touch-action">COVER</button>
      </div>
      <div id="settings-overlay" class="settings-overlay hidden">
        <div class="settings-panel">
          <div class="settings-header">
            <div>
              <small>ZONEFALL</small>
              <h2>SETTINGS</h2>
            </div>
            <button id="settings-close" aria-label="Close settings">×</button>
          </div>
          <div class="settings-tabs">
            <button data-settings-tab="controls" class="active">CONTROLS</button>
            <button data-settings-tab="audio">AUDIO</button>
            <button data-settings-tab="weather">WEATHER</button>
          </div>
          <section id="settings-controls" class="settings-section active">
            <div class="device-tabs">
              <button data-device-tab="pc" class="active">PC / KEYBOARD</button>
              <button data-device-tab="android">ANDROID / TOUCH</button>
            </div>
            <button id="control-mode-toggle" class="settings-test">USE TOUCH CONTROLS</button>
            <div id="pc-settings" class="device-settings active">
              <p>Click any action, then press the new key.</p>
              <div id="pc-binding-list"></div>
              <button id="reset-bindings" class="settings-test">RESET TO WASD</button>
            </div>
            <div id="android-settings" class="device-settings">
              <label>Joystick sensitivity <input id="touch-sensitivity" type="range" min="0.7" max="1.6" step="0.1"></label>
              <label>Camera sensitivity <input id="look-sensitivity" type="range" min="0.5" max="2" step="0.1"></label>
              <label class="toggle-row"><span>Invert camera Y</span><input id="invert-look" type="checkbox"></label>
              <h3>TOUCH BUTTON ACTIONS</h3>
              <div id="touch-binding-list"></div>
            </div>
          </section>
          <section id="settings-audio" class="settings-section">
            <label>Master volume <input id="master-volume" type="range" min="0" max="100" step="1"></label>
            <label class="toggle-row"><span>Sound effects</span><input id="effects-toggle" type="checkbox"></label>
            <button id="test-sound" class="settings-test">TEST SOUND</button>
          </section>
          <section id="settings-weather" class="settings-section">
            <label class="toggle-row"><span>Rain particles</span><input id="rain-toggle" type="checkbox"></label>
            <label>Wet fog preset
              <select id="weather-preset">
              <option value="auto">AUTO - ADAPT TO DEVICE</option>
              <option value="low">LOW - MOBILE / OLDER DEVICES</option>
                <option value="medium">MEDIUM</option>
                <option value="high">HIGH</option>
              </select>
            </label>
            <label>Sky
              <select id="sky-mode">
                <option value="day">DAY</option>
                <option value="overcast">OVERCAST</option>
                <option value="storm">STORM</option>
              </select>
            </label>
          </section>
          <div class="settings-actions">
            <p>Online matches end if you refresh the browser or disconnect.</p>
            <button id="quit-match" type="button">QUIT MATCH · RETURN TO LOBBY</button>
          </div>
        </div>
      </div>
    `;
    this.healthValue = document.querySelector('#health-value');
    this.healthBar = document.querySelector('#health-bar');
    this.healthLabel = document.querySelector('#health-label');
    this.medkitCount = document.querySelector('#medkit-count');
    this.useMedkitButton = document.querySelector('#use-medkit-button');
    this.touchMedkitButton = document.querySelector('#touch-medkit');
    this.weaponName = document.querySelector('#weapon-name');
    this.ammo = document.querySelector('#ammo');
    this.mobileAmmo = document.querySelector('#ammo-mobile');
    this.weaponCategory = document.querySelector('#weapon-category');
    this.matchTime = document.querySelector('#match-time');
    this.matchStatus = document.querySelector('#match-status');
    this.modeIndicator = document.querySelector('#mode-indicator');
    this.teamCount = document.querySelector('#team-count');
    this.zoneRadius = document.querySelector('#zone-radius');
    this.hitMarker = document.querySelector('#hitmarker');
    this.damageVignette = document.querySelector('#damage-vignette');
    this.zoneVignette = document.querySelector('#zone-vignette');
    this.reloadLabel = document.querySelector('#reload-label');
    this.weaponBar = document.querySelector('#weapon-bar');
    this.killFeed = document.querySelector('#kill-feed');
    this.endOverlay = document.querySelector('#end-overlay');
    this.endTitle = document.querySelector('#end-title');
    this.endDetail = document.querySelector('#end-detail');
    this.startOverlay = document.querySelector('#start-overlay');
    this.mobileControls = document.querySelector('#mobile-controls');
    this.lobbyDeployButton = document.querySelector('#lobby-deploy-button');
    this.controlModeToggle = document.querySelector('#control-mode-toggle');
    this.deployFade = document.querySelector('#deploy-fade');
    this.introOverlay = document.querySelector('#intro-overlay');
    this.introSkip = document.querySelector('#intro-skip');
    this.profileOverlay = document.querySelector('#profile-overlay');
    this.profileForm = document.querySelector('#profile-form');
    this.profileNickname = document.querySelector('#profile-nickname');
    this.profileId4 = document.querySelector('#profile-id4');
    this.profileError = document.querySelector('#profile-error');
    this.coverStatus = document.querySelector('#cover-status');
    this.settingsButton = document.querySelector('#settings-button');
    this.settingsOverlay = document.querySelector('#settings-overlay');
    this.settingsClose = document.querySelector('#settings-close');
    this.quitMatchButton = document.querySelector('#quit-match');
    this.pcBindingList = document.querySelector('#pc-binding-list');
    this.touchBindingList = document.querySelector('#touch-binding-list');
    this.touchSensitivity = document.querySelector('#touch-sensitivity');
    this.lookSensitivity = document.querySelector('#look-sensitivity');
    this.invertLook = document.querySelector('#invert-look');
    this.masterVolume = document.querySelector('#master-volume');
    this.effectsToggle = document.querySelector('#effects-toggle');
    this.rainToggle = document.querySelector('#rain-toggle');
    this.weatherPreset = document.querySelector('#weather-preset');
    this.skyMode = document.querySelector('#sky-mode');
    this.hitTimer = 0;
    this.currentHealth = 100;
    this.currentMedkits = 0;
    this.partySize = 1;
    this.showIntro();
  }

  bind(game) {
    document.querySelector('#restart-button').addEventListener('click', () => location.reload());
    this.controlModeToggle.addEventListener('click', () => game.controls.toggleDeviceMode());
    this.settingsButton.addEventListener('click', () => this.openSettings());
    this.introSkip.addEventListener('click', () => game.skipIntro());
    document.querySelector('#lobby-character-prev').addEventListener(
      'click',
      () => game.cycleLobbyCharacter(-1),
    );
    document.querySelector('#lobby-character-next').addEventListener(
      'click',
      () => game.cycleLobbyCharacter(1),
    );
    document.querySelector('#lobby-map-prev').addEventListener(
      'click',
      () => game.cycleLobbyMap(-1),
    );
    document.querySelector('#lobby-map-next').addEventListener(
      'click',
      () => game.cycleLobbyMap(1),
    );
    this.lobbyDeployButton.addEventListener('click', () => game.launchPartyMatch());
    this.profileForm.addEventListener('submit', (event) => {
      event.preventDefault();
      game.savePlayerProfile(this.profileNickname.value, this.profileId4.value);
    });
    document.querySelector('#profile-generate-id').addEventListener('click', () => {
      this.profileId4.value = game.generatePlayerId();
      this.profileError.textContent = '';
    });
    this.settingsClose.addEventListener('click', () => this.closeSettings());
    this.quitMatchButton.addEventListener('click', () => game.quitToLobby());
    this.useMedkitButton.addEventListener('click', () => game.useMedkit());
    this.settingsOverlay.addEventListener('pointerdown', (event) => {
      if (event.target === this.settingsOverlay) this.closeSettings();
    });
    for (const tab of document.querySelectorAll('[data-settings-tab]')) {
      tab.addEventListener('click', () => this.showSettingsTab(tab.dataset.settingsTab));
    }
    for (const tab of document.querySelectorAll('[data-device-tab]')) {
      tab.addEventListener('click', () => this.showDeviceTab(tab.dataset.deviceTab));
    }
    game.controls.bindSettingsUI(this);
    game.weather.bindSettingsUI(this);
  }

  openSettings() {
    this.settingsOverlay.classList.remove('hidden');
    this.game?.setSettingsPaused(true);
  }

  closeSettings() {
    this.settingsOverlay.classList.add('hidden');
    this.game?.setSettingsPaused(false);
  }

  showSettingsTab(tab) {
    for (const button of document.querySelectorAll('[data-settings-tab]')) {
      button.classList.toggle('active', button.dataset.settingsTab === tab);
    }
    document.querySelector('#settings-controls').classList.toggle('active', tab === 'controls');
    document.querySelector('#settings-audio').classList.toggle('active', tab === 'audio');
    document.querySelector('#settings-weather').classList.toggle('active', tab === 'weather');
  }

  showDeviceTab(tab) {
    for (const button of document.querySelectorAll('[data-device-tab]')) {
      button.classList.toggle('active', button.dataset.deviceTab === tab);
    }
    document.querySelector('#pc-settings').classList.toggle('active', tab === 'pc');
    document.querySelector('#android-settings').classList.toggle('active', tab === 'android');
  }

  createWeaponBar(inventory, slotKeys = Object.keys(inventory)) {
    this.weaponBar.innerHTML = '';
    for (let index = 0; index < slotKeys.length; index += 1) {
      const key = slotKeys[index];
      const state = inventory[key];
      if (!state) continue;
      const button = document.createElement('button');
      button.dataset.weapon = key;
      button.innerHTML = `<b>${index + 1}</b><span>${state.config.label}</span>`;
      button.addEventListener('click', () => this.game?.weaponSystem.switchTo(key));
      this.weaponBar.append(button);
    }
  }

  setGame(game) {
    this.game = game;
  }

  updateWeapon(key, state) {
    this.weaponName.textContent = state.config.label;
    this.ammo.textContent = `${state.ammo} / ${state.reserve}`;
    this.mobileAmmo.textContent = `${state.ammo} / ${state.reserve}`;
    this.weaponCategory.textContent = state.config.category.toUpperCase();
    for (const button of this.weaponBar.children) {
      button.classList.toggle('active', button.dataset.weapon === key);
    }
  }

  updateLoadout(slotKeys, selectedSlot) {
    const loadout = document.querySelector('#lobby-loadout');
    const slot = document.querySelector('#lobby-slot');
    if (!loadout || !slot) return;
    loadout.textContent = slotKeys
      .map((key, index) => `${index + 1} ${this.game.weaponSystem.inventory[key]?.config.label || 'EMPTY'}`)
      .join(' · ');
    slot.textContent = `${selectedSlot + 1}`;
  }

  updateHealth(health) {
    const value = Math.max(0, Math.round(health));
    this.currentHealth = value;
    this.healthValue.textContent = value;
    this.healthBar.style.width = `${value}%`;
    this.healthLabel.textContent = value < 35 ? 'CRITICAL' : 'HEALTH';
    this.updateMedkitControls();
  }

  updateMedkits(count) {
    this.currentMedkits = count;
    this.medkitCount.textContent = `MEDKITS ×${count} · 7 TO HEAL`;
    this.useMedkitButton.hidden = count <= 0;
    if (this.touchMedkitButton.dataset.action === 'medkit') {
      this.touchMedkitButton.textContent = `MED ×${count}`;
    }
    this.updateMedkitControls();
  }

  updateMedkitControls() {
    const disabled = this.currentMedkits <= 0 || this.currentHealth >= 100;
    this.useMedkitButton.disabled = disabled;
    this.touchMedkitButton.disabled = disabled;
  }

  updateMatch(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    const minutes = Math.floor(safe / 60);
    const secs = safe % 60;
    this.matchTime.textContent = `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  updateTeams(playerTeam, enemyTeam) {
    this.teamCount.textContent = `${playerTeam} / ${enemyTeam}`;
  }

  updateZone(radius) {
    this.zoneRadius.textContent = `${Math.max(1, Math.round(radius))}m`;
  }

  updateCoverStatus(text) {
    this.coverStatus.textContent = text;
    this.coverStatus.classList.add('active');
    clearTimeout(this.coverStatusTimer);
    this.coverStatusTimer = setTimeout(() => this.coverStatus.classList.remove('active'), 1800);
  }

  updateGunfireMeter(distance, bearing) {
    const meter = document.querySelector('#gunfire-meter');
    meter.textContent = `NEARBY FIRE · ${Math.round(distance)}m · ${Math.round(bearing)}°`;
    meter.classList.add('active');
    clearTimeout(this.gunfireTimer);
    this.gunfireTimer = setTimeout(() => meter.classList.remove('active'), 2200);
  }

  showHitMarker(kill = false) {
    this.hitMarker.classList.add('active');
    this.hitMarker.classList.toggle('kill', kill);
    clearTimeout(this.hitTimer);
    this.hitTimer = setTimeout(() => {
      this.hitMarker.classList.remove('active', 'kill');
    }, 90);
  }

  flashDamage() {
    this.damageVignette.classList.add('active');
    setTimeout(() => this.damageVignette.classList.remove('active'), 140);
  }

  showZoneWarning() {
    this.zoneVignette.classList.add('active');
    setTimeout(() => this.zoneVignette.classList.remove('active'), 900);
  }

  showReload() {
    this.reloadLabel.classList.add('active');
  }

  hideReload() {
    this.reloadLabel.classList.remove('active');
  }

  showKillFeed(text) {
    const row = document.createElement('div');
    row.textContent = text;
    this.killFeed.prepend(row);
    setTimeout(() => row.remove(), 3400);
  }

  setTouchControls(active) {
    this.mobileControls.classList.toggle('active', active);
    document.body.classList.toggle('touch-mode', active);
    this.controlModeToggle.textContent = active ? 'USE PC / MOUSE CONTROLS' : 'USE TOUCH CONTROLS';
  }

  setLobbyWeaponTest(active) {
    document.body.classList.toggle('weapon-test-active', active);
  }

  setMatchActive(active) {
    document.body.classList.toggle('match-active', active);
  }

  initializeLobby(mapCatalog, mapKey, weaponKey, characterLabel, modeLabel) {
    this.updateLobbyMap(mapCatalog, mapKey);
    this.updateLobbyWeapon(weaponKey);
    this.updateLobbyCharacter(characterLabel);
    this.updateLobbyMode(modeLabel);
    document.body.classList.add('lobby-mode');
  }

  updateLobbyWeapon(weaponKey) {
    document.querySelector('#lobby-weapon-name').textContent = weaponKey ? weaponKey.toUpperCase() : 'FISTS';
  }

  showIntro() {
    this.introOverlay.classList.remove('hidden');
    document.body.classList.add('intro-playing');
  }

  showProfilePrompt(profile) {
    this.profileNickname.value = profile.nickname;
    this.profileId4.value = profile.id4;
    this.profileError.textContent = '';
    this.profileOverlay.classList.remove('hidden');
    this.profileNickname.focus();
  }

  hideProfilePrompt() {
    this.profileOverlay.classList.add('hidden');
  }

  showProfileError(message) {
    this.profileError.textContent = message;
  }

  updateProfileLabel(profile) {
    const label = document.querySelector('#lobby-profile-name');
    if (label) label.textContent = `${profile.nickname} · ${profile.id4}`;
  }

  hideIntro() {
    this.introOverlay.classList.add('hidden');
    document.body.classList.remove('intro-playing');
  }

  updateLobbyCharacter(label) {
    document.querySelector('#lobby-character-name').textContent = label;
    document.querySelector('#lobby-character-picker-name').textContent = label;
  }

  updateLobbyMode(label) {
    document.querySelector('#lobby-mode-name').textContent = label;
  }

  updateLobbyHint(text) {
    document.querySelector('#lobby-deploy-status').textContent = text;
  }

  applyGameMode(mode) {
    this.modeIndicator.textContent = mode.label;
    for (const button of this.weaponBar.children) {
      button.hidden = !mode.weaponKeys.includes(button.dataset.weapon);
    }
    if (mode.key === 'fist') {
      this.weaponName.textContent = 'Fists';
      this.ammo.textContent = 'MELEE';
      this.mobileAmmo.textContent = 'MELEE';
      this.weaponCategory.textContent = 'FIST ONLY';
    }
  }

  updateLobbyMap(mapCatalog, mapKey) {
    const index = mapCatalog.findIndex((map) => map.key === mapKey);
    if (index < 0) return;
    document.querySelector('#lobby-map-name').textContent = mapCatalog[index].label;
  }

  setDeploying(deploying) {
    this.updateLobbyHint(deploying ? 'DEPLOYING…' : 'CLICK THE 3D DEPLOY PAD');
    this.lobbyDeployButton.disabled = deploying;
    this.lobbyDeployButton.textContent = deploying
      ? 'DEPLOYING…'
      : this.partySize > 1 ? `DEPLOY ONLINE · ${this.partySize}` : 'FIND ONLINE MATCH';
  }

  updatePartySize(size) {
    this.partySize = size;
    if (!this.lobbyDeployButton.disabled) {
      this.lobbyDeployButton.textContent = size > 1
        ? `DEPLOY ONLINE · ${size}`
        : 'FIND ONLINE MATCH';
    }
  }

  setDeployFade(active) {
    this.deployFade.classList.toggle('active', active);
  }

  showEnd(win, detail) {
    this.endOverlay.classList.remove('hidden');
    this.endTitle.textContent = win ? 'VICTORY' : 'ELIMINATED';
    this.endDetail.textContent = detail;
  }

  hideStart() {
    this.startOverlay.classList.add('hidden');
    document.body.classList.remove('lobby-mode');
    document.body.classList.remove('weapon-test-active');
  }

  showSpectatorLobby() {
    document.body.classList.add('lobby-mode');
    this.matchStatus.textContent = 'SPECTATING';
  }
}
