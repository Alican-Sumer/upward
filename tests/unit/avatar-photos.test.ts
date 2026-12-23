/**
 * Real profile photos on iOS surfaces: the signed avatar link (functions/src/avatar.ts), the
 * push fields that carry it (functions/src/notifications.ts), the in-app banner's sender, the
 * avatar files the widget extension reads (src/widgets/avatarFiles.ts), and the widget / Party
 * Live Activity props that name them.
 */
import { describe, expect, it } from 'vitest';

import {
  AVATAR_URL_TTL_SECONDS,
  avatarBaseUrl,
  buildAvatarUrl,
  decodePhoto,
  signAvatar,
  verifyAvatar,
} from '../../functions/src/avatar';
import { expoMessage, type Notice } from '../../functions/src/notifications';
import type { Party, PartyMember } from '../../src/backend/party';
import { buildPartyActivityProps, EMPTY_MOMENTS } from '../../src/liveActivities/partyState';
import { bannerFor } from '../../src/notifications/foreground';
import {
  avatarFileName,
  parsePhotoDataUri,
  photoHash,
  planAvatarFiles,
  sameFiles,
  staleAvatarFiles,
} from '../../src/widgets/avatarFiles';
import { buildSnapshot, type WidgetInput } from '../../src/widgets/snapshot';

const KEY = 'test-key';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkM';
const JPEG2 = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkN';

describe('signed avatar links', () => {
  const now = 1_800_000_000;

  it('verifies what it signed, with and without a recipient', () => {
    const sig = signAvatar('maya', now + 60, KEY);
    expect(verifyAvatar('maya', String(now + 60), sig, KEY, now)).toBe('ok');
    const forYou = signAvatar('maya', now + 60, KEY, 'you');
    expect(verifyAvatar('maya', String(now + 60), forYou, KEY, now, 'you')).toBe('ok');
    // The recipient is part of the signature.
    expect(verifyAvatar('maya', String(now + 60), forYou, KEY, now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 60), forYou, KEY, now, 'someone')).toBe('invalid');
  });

  it('refuses tampered, malformed, wrong-key and expired links', () => {
    const sig = signAvatar('maya', now + 60, KEY);
    expect(verifyAvatar('diego', String(now + 60), sig, KEY, now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 61), sig, KEY, now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 60), `${sig.slice(0, -1)}A`, KEY, now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 60), sig, 'other-key', now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 60), sig, '', now)).toBe('invalid');
    expect(verifyAvatar('maya', '12x', sig, KEY, now)).toBe('invalid');
    expect(verifyAvatar('../x', String(now + 60), sig, KEY, now)).toBe('invalid');
    expect(verifyAvatar(['maya'], String(now + 60), sig, KEY, now)).toBe('invalid');
    expect(verifyAvatar('maya', String(now + 60), undefined, KEY, now)).toBe('invalid');
    const old = signAvatar('maya', now - 1, KEY);
    expect(verifyAvatar('maya', String(now - 1), old, KEY, now)).toBe('expired');
  });

  it('builds links that verify for 7 days, against the emulator or the deployed region', () => {
    const emulator = avatarBaseUrl({ FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-upward' });
    expect(emulator).toBe('http://127.0.0.1:5001/demo-upward/us-east4/avatar');
    expect(avatarBaseUrl({ FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-upward', AVATAR_EMULATOR_HOST: '192.168.0.9' }))
      .toBe('http://192.168.0.9:5001/demo-upward/us-east4/avatar');
    expect(avatarBaseUrl({ GCLOUD_PROJECT: 'upward-prod' })).toBe('https://us-east4-upward-prod.cloudfunctions.net/avatar');

    const url = new URL(buildAvatarUrl('maya', emulator, KEY, now, 'you'));
    const q = url.searchParams;
    expect(`${url.origin}${url.pathname}`).toBe(emulator);
    expect(q.get('uid')).toBe('maya');
    expect(q.get('to')).toBe('you');
    expect(Number(q.get('exp'))).toBe(now + AVATAR_URL_TTL_SECONDS);
    expect(verifyAvatar(q.get('uid'), q.get('exp'), q.get('sig'), KEY, now, q.get('to'))).toBe('ok');
    expect(verifyAvatar(q.get('uid'), q.get('exp'), q.get('sig'), KEY, now + AVATAR_URL_TTL_SECONDS + 1, q.get('to')))
      .toBe('expired');
  });

  it('decodes stored photos only', () => {
    const photo = decodePhoto(JPEG);
    expect(photo?.type).toBe('image/jpeg');
    expect(photo?.bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
    expect(decodePhoto('data:image/png;base64,iVBORw0KGgo=')?.type).toBe('image/png');
    expect(decodePhoto('https://example.com/a.jpg')).toBeNull();
    expect(decodePhoto('data:text/html;base64,PGI+')).toBeNull();
    expect(decodePhoto(null)).toBeNull();
  });
});

describe('person pushes carry the sender', () => {
  const notice: Notice = {
    type: 'followRequests', kind: 'followRequest', title: 'Maya', body: 'wants to follow you.',
    url: 'upward://friends', level: 'active', categoryId: 'follow_request', threadId: 'follows',
    ids: { followId: 'maya_you', followerUid: 'maya' }, sender: { uid: 'maya', name: 'Maya' },
  };

  it('is mutable and names the sender and their photo link', () => {
    const message = expoMessage('ExponentPushToken[x]', notice, 'https://example/avatar?uid=maya');
    expect(message.mutableContent).toBe(true);
    expect(message.data).toMatchObject({
      followId: 'maya_you', followerUid: 'maya', kind: 'followRequest',
      senderUid: 'maya', senderName: 'Maya', avatarUrl: 'https://example/avatar?uid=maya',
    });
  });

  it('still names the sender when no link could be signed', () => {
    const message = expoMessage('ExponentPushToken[x]', notice, null);
    expect(message.mutableContent).toBe(true);
    expect(message.data).toMatchObject({ senderUid: 'maya', senderName: 'Maya' });
    expect(message.data).not.toHaveProperty('avatarUrl');
  });

  it('leaves grouped and Upward alerts alone', () => {
    const grouped = expoMessage('ExponentPushToken[x]', { ...notice, sender: undefined }, 'https://example/a');
    expect(grouped).not.toHaveProperty('mutableContent');
    expect(grouped.data).not.toHaveProperty('senderUid');
    expect(grouped.data).not.toHaveProperty('avatarUrl');
  });
});

describe('in-app banner sender', () => {
  const toPath = () => null;

  it('names the sender so their photo can load', () => {
    const b = bannerFor(
      { id: 'n', title: 'Maya on Push day', body: 'Nice!', data: { kind: 'comment', authorUid: 'maya', senderUid: 'maya', senderName: 'Maya' } },
      toPath,
    );
    expect(b?.avatar).toMatchObject({ initial: 'M', uid: 'maya' });
  });

  it('kudos from one person leads with them (senderUid), a group does not', () => {
    const one = bannerFor({ id: 'k', title: 'Diego', body: 'gave you kudos.', data: { kind: 'kudos', count: 1, senderUid: 'diego', senderName: 'Diego' } }, toPath);
    expect(one?.avatar).toMatchObject({ initial: 'D', uid: 'diego' });
    const many = bannerFor({ id: 'k2', title: 'Push day', body: 'Diego and 2 others gave kudos.', data: { kind: 'kudos', count: 3 } }, toPath);
    expect(many?.avatar).toBeNull();
  });

  it('party live leads with the leader only when the push names them', () => {
    const named = bannerFor(
      { id: 'p', title: 'Party is live', body: 'Go', data: { kind: 'partyLive', partyId: 'x', leaderUid: 'sam', senderUid: 'sam', senderName: 'Sam' } },
      toPath,
    );
    expect(named?.avatar).toMatchObject({ initial: 'S', uid: 'sam' });
    const old = bannerFor({ id: 'p2', title: 'Party is live', body: 'Go', data: { kind: 'partyLive', partyId: 'x' } }, toPath);
    expect(old?.avatar).toBeNull();
  });

  it('falls back to the title initial and no uid on older pushes', () => {
    const b = bannerFor({ id: 'o', title: 'Priya', body: 'started following you.', data: { kind: 'newFollower' } }, toPath);
    expect(b?.avatar).toMatchObject({ initial: 'P', uid: null });
  });
});

describe('avatar files for the widget extension', () => {
  it('names files by uid and photo, so a new photo gets a new file', () => {
    const a = avatarFileName('maya', JPEG);
    expect(a).toMatch(/^av-maya-[0-9a-f]{8}\.jpg$/);
    expect(avatarFileName('maya', JPEG)).toBe(a);
    expect(avatarFileName('maya', JPEG2)).not.toBe(a);
    expect(avatarFileName('ma/../ya', JPEG)).toMatch(/^av-maya-/);
    expect(avatarFileName('maya', 'data:image/png;base64,iVBORw0KGgo=')).toMatch(/\.png$/);
    expect(avatarFileName('maya', null)).toBeNull();
    expect(avatarFileName('maya', 'https://x/y.jpg')).toBeNull();
    expect(avatarFileName('///', JPEG)).toBeNull();
    expect(photoHash('a')).toHaveLength(8);
    expect(parsePhotoDataUri(JPEG)?.base64.startsWith('/9j/')).toBe(true);
  });

  it('plans one file per member with a photo', () => {
    const plan = planAvatarFiles([
      { uid: 'maya', photo: JPEG },
      { uid: 'diego', photo: null },
      { uid: 'sam', photo: undefined },
      { uid: 'maya', photo: JPEG2 },
    ]);
    expect(Object.keys(plan.files)).toEqual(['maya']);
    expect(plan.writes).toEqual([{ name: plan.files.maya, base64: JPEG.split(',')[1] }]);
  });

  it('prunes only avatar files nothing uses', () => {
    const keep = new Set(['av-maya-00000001.jpg']);
    expect(staleAvatarFiles(['umark.png', 'av-maya-00000001.jpg', 'av-maya-00000000.jpg', 'av-old-1.jpg', 'trophy.png'], keep))
      .toEqual(['av-maya-00000000.jpg', 'av-old-1.jpg']);
    expect(sameFiles({ a: '1' }, { a: '1' })).toBe(true);
    expect(sameFiles({ a: '1' }, { a: '2' })).toBe(false);
    expect(sameFiles({}, { a: '1' })).toBe(false);
  });
});

describe('widget and Live Activity props name the photo files', () => {
  const input = (friends: WidgetInput['friends']): WidgetInput => ({
    account: 'ready', workouts: [], plan: { initial: 3, changes: [] }, trainingDays: [], routines: [],
    friends, unit: 'kg', images: 'file:///group/ExpoWidgets/upward-v1/',
  });

  it('training-now friends carry their photo, or "" for the initial', () => {
    const props = buildSnapshot(input([
      { uid: 'maya', name: 'Maya Ray', doing: 'Legs', photo: 'av-maya-00000001.jpg' },
      { uid: 'diego', name: 'Diego', doing: 'Push' },
    ]), new Date(2026, 11, 22, 10));
    expect(props.friends.map((f) => [f.uid, f.photo, f.initial])).toEqual([
      ['maya', 'av-maya-00000001.jpg', 'M'],
      ['diego', '', 'D'],
    ]);
  });

  it('party rows (you included) carry their photo, or "" for the initial', () => {
    const party: Party = {
      id: 'p1', leaderUid: 'me', memberUids: ['me', 'maya', 'diego'], names: {}, status: 'live',
      routine: { id: 'r', name: 'Push day', session: '', summary: '', exercises: [{ name: 'Squat', sets: 3, reps: '5' }] },
      routineVersion: 1, createdAt: new Date(0),
    };
    const member = (uid: string, name: string): PartyMember => ({ uid, name, state: 'joined', readyFor: 1, setsDone: 0, finished: false });
    const props = buildPartyActivityProps({
      party, members: [member('me', 'Me'), member('maya', 'Maya'), member('diego', 'Diego')], myUid: 'me',
      mySetsDone: 0, myRest: null, moments: EMPTY_MOMENTS, startedAt: 0, canCheer: false, img: 'file:///g/',
      photos: { me: 'av-me-1.jpg', maya: 'av-maya-2.jpg' },
    }, 1000);
    expect(props.rows.map((r) => [r.uid, r.photo])).toEqual([
      ['me', 'av-me-1.jpg'],
      ['maya', 'av-maya-2.jpg'],
      ['diego', ''],
    ]);
    const without = buildPartyActivityProps({
      party, members: [member('me', 'Me'), member('maya', 'Maya')], myUid: 'me',
      mySetsDone: 0, myRest: null, moments: EMPTY_MOMENTS, startedAt: 0, canCheer: false, img: '',
    }, 1000);
    expect(without.rows.every((r) => r.photo === '')).toBe(true);
  });
});
