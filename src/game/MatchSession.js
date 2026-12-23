import { GAME_CONFIG, GAME_MODES, MAP_CATALOG, PLAYABLE_CHARACTERS, WEAPON_CONFIG } from '../config.js';

export const MATCH_SESSION_STORAGE_KEY = 'om-universe.active-match.v1';

function isVector3(value) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

export function isValidMatchSession(session) {
  if (!session || session.version !== 1
    || !MAP_CATALOG.some((map) => map.key === session.mapKey)
    || !GAME_MODES[session.modeKey]
    || !PLAYABLE_CHARACTERS.some((character) => character.key === session.characterKey)
    || !Array.isArray(session.slotKeys)
    || session.slotKeys.length < 1
    || session.slotKeys.length > GAME_CONFIG.PLAYER_WEAPON_SLOTS
    || session.slotKeys.some((key) => !WEAPON_CONFIG[key])
    || new Set(session.slotKeys).size !== session.slotKeys.length
    || !Number.isInteger(session.selectedSlot)
    || session.selectedSlot < 0
    || session.selectedSlot >= session.slotKeys.length
    || !Number.isFinite(session.matchRemaining)
    || session.matchRemaining < 0
    || session.matchRemaining > GAME_CONFIG.MATCH_DURATION_MINUTES * 60
    || !session.player
    || !isVector3(session.player.position)
    || !Number.isFinite(session.player.health)
    || session.player.health < 0
    || session.player.health > GAME_CONFIG.PLAYER_MAX_HEALTH
    || !Number.isFinite(session.player.yaw)
    || !Number.isFinite(session.player.pitch)
    || !Array.isArray(session.bots)
    || session.bots.length > GAME_CONFIG.ALLY_COUNT + GAME_CONFIG.BOT_COUNT
    || session.bots.some((bot) => !isVector3(bot.position)
      || !Number.isFinite(bot.health)
      || bot.health < 0
      || bot.health > GAME_CONFIG.PLAYER_MAX_HEALTH
      || typeof bot.dead !== 'boolean'
      || !Number.isFinite(bot.yaw))
    || !session.zone
    || !Number.isFinite(session.zone.radius)
    || !Number.isFinite(session.zone.phase)
    || !Number.isFinite(session.zone.phaseElapsed)
    || !Number.isFinite(session.zone.damageElapsed)
    || !Array.isArray(session.zone.center)
    || session.zone.center.length !== 2
    || !session.zone.center.every(Number.isFinite)) {
    return false;
  }

  return session.slotKeys.every((key) => (
    session.weapons?.[key]
    && Number.isFinite(session.weapons[key].ammo)
    && Number.isFinite(session.weapons[key].reserve)
    && session.weapons[key].ammo >= 0
    && session.weapons[key].ammo <= WEAPON_CONFIG[key].magazineSize
    && session.weapons[key].reserve >= 0
  ));
}

export function readMatchSession(storage = globalThis.localStorage) {
  const stored = storage.getItem(MATCH_SESSION_STORAGE_KEY);
  if (!stored) return null;

  let session;
  try {
    session = JSON.parse(stored);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn('Stored match session is invalid; starting in the lobby.');
    storage.removeItem(MATCH_SESSION_STORAGE_KEY);
    return null;
  }
  if (!isValidMatchSession(session)) {
    console.warn('Stored match session is incomplete; starting in the lobby.');
    storage.removeItem(MATCH_SESSION_STORAGE_KEY);
    return null;
  }
  return session;
}

export function writeMatchSession(session, storage = globalThis.localStorage) {
  if (!isValidMatchSession(session)) {
    throw new Error('Cannot save an invalid active match session.');
  }
  storage.setItem(MATCH_SESSION_STORAGE_KEY, JSON.stringify(session));
}

export function clearMatchSession(storage = globalThis.localStorage) {
  storage.removeItem(MATCH_SESSION_STORAGE_KEY);
}
