# Zonefall Tactical

A browser-based 3D tactical battle royale built with Vite and Three.js.

## Run

```powershell
npm install
npm run dev
```

Open the URL printed by Vite. The pre-deployment lobby is a 3D room: click/tap the gun racks, map table tokens, character pedestals, and mode pods to select them. Scroll to switch maps, walk with WASD or the touch joystick, and click the deploy pad (or approach it and press E). Touch devices are detected automatically. Use `?touch=1` to force touch controls on desktop, or switch modes in Settings.

## Install on mobile

Open the deployed HTTPS site in Chrome on Android and tap **INSTALL APP** when it appears, or use the browser menu and choose **Install app** / **Add to Home screen**. On iPhone or iPad, open the site in Safari, tap **Share**, then **Add to Home Screen**. The app shell and game files are cached as they are used; online matches still need an internet connection.

The arena catalog includes City at War, SF Street, and Urban Park. The opening intro can be skipped. SF Street, Urban Park, and the cockpit interior lobby model are CC-BY 3.0 assets; see [public/assets/SOURCES.md](public/assets/SOURCES.md) for attribution and character/weapon credits.

On first visit, save a nickname and four-digit local player ID. The profile is kept in this browser's local storage. The 3D lobby squad board discovers other open tabs with `BroadcastChannel`; use its number pad to invite an ID and toggle team-up. After elimination, players return to the cockpit spectator seats. The large cockpit TV and remote provide live, tactical top-down, and orbiting trailer views, with the remote cycling live camera targets.

All arena and lobby movement uses the same swept collision/floor resolver. Arena floor heights are sampled from transformed GLB geometry and spatially indexed; the game does not add a synthetic arena floor.

For optional WebSocket relay testing, copy `.env.example` to `.env.local`, then start the server and Vite in separate terminals:

```powershell
cd server
npm install
npm start
```

```powershell
Copy-Item .env.example .env.local
npm run dev
```

The relay keeps presence in memory only. It is an unauthenticated local-testing scaffold; do not expose it publicly without adding identity verification, abuse controls, and production transport/security configuration. No deployment is performed by this project setup.

## Render deployment

Deploy the browser game as a Render Static Site from the repository root:

- Branch: `main`
- Root Directory: leave blank
- Build Command: `npm ci && npm run build`
- Publish Directory: `dist`

The root Vite app is not a Node Web Service and has no production start command. Production builds default to the lobby relay at `wss://hadol1-lobby-relay.onrender.com`; set `VITE_WS_URL` only when overriding that relay. For a different deployment, create a separate Node Web Service from the same repository with Root Directory `server`, Build Command `npm ci`, and Start Command `npm start`, then set the static site's `VITE_WS_URL` to its `wss://` URL. The public relay is an unauthenticated testing service; restrict it to trusted testers until identity verification and abuse controls are added.

## Controls

- WASD: move
- Mouse: aim
- Left click: fire
- Right click: ADS
- R: reload
- Space: jump
- Shift: sprint
- C: crouch
- 1-2: switch between the two carried weapons; scroll wheel: switch weapons in a match or cycle maps in the lobby
- Lobby: WASD / joystick to move, drag / touch-drag to look, 1/2 chooses the loadout slot, click/tap a 3D weapon to swap that slot, E near the deploy pad
- Fly mode: hold Space to rise and C to descend

The lobby includes Fist Only, Pistol Only, All Guns, High Jump, Speed Run, Fly, and Hide & Seek. Hide & Seek halves bot bullet damage to the player during the first 30 seconds.

## Settings

Use the three-dot button on the HUD to open the settings page.

- PC / Keyboard: click an action and press a new key.
- Android / Touch: adjust joystick/camera sensitivity, invert camera Y, and remap touch-button actions.
- Audio: adjust master volume and enable/disable effects.

Settings persist in browser local storage.

Touch devices receive a virtual joystick, camera drag area, fire, ADS, reload, jump, crouch, sprint, and cover controls. Input mode also follows touch/mouse input and viewport changes unless manually overridden.

## Configuration

Edit `src/config.js`:

- `MATCH_DURATION_MINUTES` controls match length. The default is 6 minutes.
- `ZONE_SHRINK_INTERVAL_SECONDS` is 30 seconds.
- `ZONE_START_RADIUS` and `ZONE_FINAL_RADIUS` control the safe-zone bounds.
- `BOT_COUNT` and `ALLY_COUNT` control team population.
- `WEAPON_CONFIG` contains all weapon stats.
- `GAME_CONFIG.STARTING_WEAPONS` selects the two initial weapon slots. Lobby rack selections replace the active slot; head/body damage are configured per weapon in `WEAPON_CONFIG`.
- `GAME_MODES` contains weapon restrictions and movement/damage modifiers.
- `PLAYABLE_CHARACTERS` lists the selectable player rigs.
- `ANIMATION_MAP` maps gameplay actions to available humanoid clips.

## Validation

```powershell
npm test
npm run build
npm audit --omit=dev
```

# princess
# hadol1
