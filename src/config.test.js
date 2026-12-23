import { describe, expect, it } from 'vitest';
import { GAME_CONFIG, GAME_MODES, WEAPON_CONFIG } from './config.js';
import { ZoneManager } from './game/ZoneManager.js';

describe('game configuration', () => {
  it('defines every requested weapon category', () => {
    expect(Object.keys(WEAPON_CONFIG)).toEqual([
      'pistol',
      'smg',
      'assault_rifle',
      'shotgun',
      'sniper',
      'lmg',
    ]);
    for (const weapon of Object.values(WEAPON_CONFIG)) {
      expect(weapon.damage).toBeGreaterThan(0);
      expect(weapon.bodyDamage).toBeGreaterThan(0);
      expect(weapon.headDamage).toBeGreaterThan(weapon.bodyDamage);
      expect(weapon.fireRate).toBeGreaterThan(0);
      expect(weapon.magazineSize).toBeGreaterThan(0);
      expect(weapon.reloadTime).toBeGreaterThan(0);
    }
    expect(WEAPON_CONFIG.pistol.bodyDamage).toBe(5);
    expect(WEAPON_CONFIG.sniper.headDamage).toBe(100);
    expect(WEAPON_CONFIG.sniper.bodyDamage).toBe(50);
    expect(GAME_CONFIG.PLAYER_WEAPON_SLOTS).toBe(2);
  });

  it('keeps the configured match and zone pacing', () => {
    expect(GAME_CONFIG.MATCH_DURATION_MINUTES).toBe(6);
    expect(GAME_CONFIG.ZONE_SHRINK_INTERVAL_SECONDS).toBe(30);
    expect(GAME_CONFIG.MATCH_DURATION_MINUTES * 60 / GAME_CONFIG.ZONE_SHRINK_INTERVAL_SECONDS).toBe(12);
  });

  it('lets all-guns loadouts choose any category and makes speed-run distinctly faster', () => {
    expect(GAME_MODES.all_guns.weaponKeys).toEqual(Object.keys(WEAPON_CONFIG));
    expect(GAME_MODES.speed_run.movementMultiplier).toBeGreaterThanOrEqual(2);
    expect(GAME_CONFIG.PLAYER_WEAPON_SLOTS).toBe(2);
  });

  it('shrinks the zone from start radius to final radius', () => {
    const zone = Object.create(ZoneManager.prototype);
    zone.phaseCount = 12;
    expect(zone.getRadiusAtPhase(0)).toBe(GAME_CONFIG.ZONE_START_RADIUS);
    expect(zone.getRadiusAtPhase(11)).toBe(GAME_CONFIG.ZONE_FINAL_RADIUS);
  });
});
