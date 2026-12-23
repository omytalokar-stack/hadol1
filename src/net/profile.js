export const PROFILE_STORAGE_KEY = 'om-universe.local-profile.v1';

export function generateId4(randomValues = globalThis.crypto) {
  if (!randomValues?.getRandomValues) throw new Error('Secure randomness is unavailable in this browser.');
  const values = new Uint32Array(1);
  randomValues.getRandomValues(values);
  return String(1000 + (values[0] % 9000));
}

export function createProfileDraft() {
  return { nickname: '', id4: generateId4() };
}

export function validateProfile(nickname, id4) {
  const cleanNickname = nickname.trim().replace(/\s+/g, ' ');
  const cleanId = id4.trim();
  if (cleanNickname.length < 2 || cleanNickname.length > 18) {
    return { error: 'Nickname must be 2-18 characters.' };
  }
  if (!/^\d{4}$/.test(cleanId)) return { error: 'Player ID must contain exactly four digits.' };
  return { profile: { nickname: cleanNickname, id4: cleanId } };
}

export function readLocalProfile(storage = globalThis.localStorage) {
  const stored = storage.getItem(PROFILE_STORAGE_KEY);
  if (!stored) return null;
  let profile;
  try {
    profile = JSON.parse(stored);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn('Stored local profile is invalid; requesting a new profile.');
    storage.removeItem(PROFILE_STORAGE_KEY);
    return null;
  }
  const result = validateProfile(profile?.nickname || '', profile?.id4 || '');
  if (!result.profile) {
    console.warn('Stored local profile is invalid; requesting a new profile.');
    storage.removeItem(PROFILE_STORAGE_KEY);
    return null;
  }
  return result.profile;
}

export function saveLocalProfile(profile, storage = globalThis.localStorage) {
  const result = validateProfile(profile.nickname, profile.id4);
  if (!result.profile) throw new Error(result.error);
  storage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(result.profile));
  return result.profile;
}
