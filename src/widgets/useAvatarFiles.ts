// Members' photos as files the widget extension can read (./avatarFiles.ts), kept in step with
// the shared member cache: a member whose photo isn't cached yet is loaded once, and a new photo
// writes a new file. iOS only; elsewhere it returns {}.

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { getMember, subscribeMember } from '../backend/memberCache';
import { loadMemberPhoto } from '../backend/profile';
import { sameFiles, syncAvatarFiles } from './avatarFiles';

const NONE: Record<string, string> = {};

/**
 * uid → photo file name (in the widgets images folder) for each of `uids` that has a photo.
 * `consumer` names the surface ('widgets', 'party'); each keeps its own files from being pruned.
 */
export function useAvatarFiles(consumer: string, uids: readonly string[]): Record<string, string> {
  const key = uids.filter(Boolean).join(',');
  const [files, setFiles] = useState<Record<string, string>>(NONE);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'ios' || !key) return;
    const list = key.split(',');
    const stops = list.map((uid) => subscribeMember(uid, () => setRevision((value) => value + 1)));
    for (const uid of list) if (getMember(uid)?.photo === undefined) void loadMemberPhoto(uid);
    return () => stops.forEach((stop) => stop());
  }, [key]);

  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    let active = true;
    const members = key ? key.split(',').map((uid) => ({ uid, photo: getMember(uid)?.photo })) : [];
    void syncAvatarFiles(consumer, members).then((next) => {
      if (active) setFiles((previous) => (sameFiles(previous, next) ? previous : next));
    });
    return () => {
      active = false;
    };
  }, [consumer, key, revision]);

  return files;
}
