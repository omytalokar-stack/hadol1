import { describe, expect, it, vi } from 'vitest';
import {
  PROFILE_STORAGE_KEY,
  generateId4,
  readLocalProfile,
  saveLocalProfile,
  validateProfile,
} from './profile.js';

describe('local profile', () => {
  it('creates secure four-digit IDs and persists a normalized nickname', () => {
    const storage = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    };
    const random = { getRandomValues: (values) => { values[0] = 2345; return values; } };
    expect(generateId4(random)).toBe('3345');

    const saved = saveLocalProfile({ nickname: '  Test   Player ', id4: '4829' }, storage);
    expect(saved).toEqual({ nickname: 'Test Player', id4: '4829' });
    expect(storage.setItem).toHaveBeenCalledWith(
      PROFILE_STORAGE_KEY,
      JSON.stringify(saved),
    );
    storage.getItem.mockReturnValue(JSON.stringify(saved));
    expect(readLocalProfile(storage)).toEqual(saved);
  });

  it('rejects invalid IDs and nicknames', () => {
    expect(validateProfile('A', '1234').error).toMatch(/Nickname/);
    expect(validateProfile('Operator', '12x4').error).toMatch(/four digits/);
  });
});
