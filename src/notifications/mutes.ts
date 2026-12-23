// "Mute Diego for today": the server stops sending (muteFriendToday in src/backend/push.ts), and
// this device also hides that friend's training alerts until the end of the local day, so an
// alert already in flight doesn't show.

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'upward:notifications:mutes';
let mutes: Record<string, number> = {};
let loaded = false;

export async function loadMutes() {
  if (loaded) return;
  loaded = true;
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const stored = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const now = Date.now();
    mutes = Object.fromEntries(Object.entries(stored).filter(([, until]) => typeof until === 'number' && until > now));
  } catch {
    mutes = {};
  }
}

export function isFriendMuted(uid: unknown, now = Date.now()): boolean {
  return typeof uid === 'string' && (mutes[uid] ?? 0) > now;
}

export async function muteFriendLocally(uid: string, until: number) {
  mutes = { ...mutes, [uid]: until };
  await AsyncStorage.setItem(KEY, JSON.stringify(mutes)).catch(() => {});
}
