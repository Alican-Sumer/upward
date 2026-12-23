import { describe, expect, it } from 'vitest';

import type { Party, PartyMember } from '../../src/backend/party';
import {
  buildPartyActivityProps,
  EMPTY_MOMENTS,
  parseCheerTarget,
  type PartyMomentState,
  setAt,
  trackPartyMoments,
} from '../../src/liveActivities/partyState';

const exercises = [
  { name: 'Barbell Bench Press', sets: 5, reps: '5' },
  { name: 'Squat', sets: 5, reps: '5' },
  { name: 'Rows', sets: 4, reps: '8' },
];

const party = (over: Partial<Party> = {}): Party => ({
  id: 'p1',
  leaderUid: 'me',
  memberUids: ['me', 'maya', 'diego', 'sam', 'lee'],
  names: {},
  status: 'live',
  routine: { id: 'r', name: 'Push day', session: '', summary: '', exercises },
  routineVersion: 1,
  createdAt: new Date(0),
  ...over,
});

const member = (uid: string, name: string, setsDone: number, over: Partial<PartyMember> = {}): PartyMember => ({
  uid,
  name,
  state: 'joined',
  readyFor: 1,
  setsDone,
  finished: false,
  ...over,
});

const me = member('me', 'Me Myself', 2);

function build(members: PartyMember[], moments: PartyMomentState = EMPTY_MOMENTS, over = {}) {
  return buildPartyActivityProps(
    {
      party: party(),
      members,
      myUid: 'me',
      mySetsDone: 2,
      myRest: null,
      moments,
      startedAt: 1000,
      canCheer: true,
      img: '',
      ...over,
    },
    5000,
  );
}

describe('setAt', () => {
  it('walks the shared routine', () => {
    expect(setAt(exercises, 0)).toEqual({ exercise: 'Barbell Bench Press', set: 1, of: 5 });
    expect(setAt(exercises, 9)).toEqual({ exercise: 'Squat', set: 5, of: 5 });
    expect(setAt(exercises, 14)).toBeNull();
  });
});

describe('party moments', () => {
  it('ignores progress from before the first snapshot, then turns new sets into moments', () => {
    const first = trackPartyMoments(EMPTY_MOMENTS, [me, member('maya', 'Maya Lin', 9)], 'me', exercises, 100);
    expect(first.moments).toEqual({});
    const second = trackPartyMoments(first, [me, member('maya', 'Maya Lin', 10)], 'me', exercises, 200);
    expect(second.moments.maya).toEqual({ at: 200, lead: 'Maya just finished', bold: 'Squat · set 5 of 5' });
    const done = trackPartyMoments(second, [me, member('maya', 'Maya Lin', 14, { finished: true })], 'me', exercises, 300);
    expect(done.moments.maya).toEqual({ at: 300, lead: 'Maya finished', bold: 'the workout' });
  });

  it('never makes moments for you', () => {
    const a = trackPartyMoments(EMPTY_MOMENTS, [me], 'me', exercises, 1);
    const b = trackPartyMoments(a, [{ ...me, setsDone: 3 }], 'me', exercises, 2);
    expect(b.moments).toEqual({});
  });
});

describe('party activity props', () => {
  const members = [
    me,
    member('maya', 'Maya Lin', 10),
    member('diego', 'Diego', 6),
    member('sam', 'Sam', 0),
    member('lee', 'Lee', 3, { state: 'declined' }),
  ];

  it('header, rows (you first), statuses and where each friend is', () => {
    const props = build(members);
    expect(props.label).toBe('PARTY QUEUE · 4 TRAINING');
    expect(props.title).toBe('Push day with Maya, Diego +1');
    expect(props.liveCount).toBe(4);
    expect(props.rows.map((r) => [r.name, r.where, r.status])).toEqual([
      ['You', 'Bench Press · set 3 of 5', 'Lifting'],
      ['Maya', 'Rows · set 1 of 4', 'Lifting'],
      ['Diego', 'Squat · set 2 of 5', 'Lifting'],
    ]);
    expect(props.more).toBe('+1 more');
    // Declined invites aren't part of the workout.
    expect(props.rows.some((r) => r.uid === 'lee')).toBe(false);
  });

  it('orders friends by newest moment (on top), capped at 3 rows', () => {
    const moments: PartyMomentState = {
      sets: {},
      finished: {},
      moments: {
        maya: { at: 100, lead: 'Maya just finished', bold: 'Squat · set 5 of 5' },
        sam: { at: 300, lead: 'Sam just finished', bold: 'Bench Press · set 1 of 5' },
      },
    };
    const props = build(members, moments);
    expect(props.rows.map((r) => r.uid)).toEqual(['me', 'sam', 'maya']);
    expect(props.rows).toHaveLength(3);
    expect(props.momentLead).toBe('Sam just finished');
    expect(props.momentBold).toBe('Bench Press · set 1 of 5');
    expect(props.cheer).toEqual({ label: 'Cheer Sam', target: 'cheer:sam' });
    expect(parseCheerTarget(props.cheer!.target)).toBe('sam');
    expect(parseCheerTarget('done-set')).toBeNull();
  });

  it('no Cheer without a way to send it, or with nobody to cheer', () => {
    const moments: PartyMomentState = { sets: {}, finished: {}, moments: { maya: { at: 1, lead: 'Maya just finished', bold: 'x' } } };
    expect(build(members, moments, { canCheer: false }).cheer).toBeNull();
    expect(build(members).cheer).toBeNull();
  });

  it('finished and left friends, and your rest timer', () => {
    const props = build(
      [me, member('maya', 'Maya', 14, { finished: true }), member('diego', 'Diego', 4, { state: 'left' })],
      EMPTY_MOMENTS,
      { myRest: { startedAt: 4000, endsAt: 9000 } },
    );
    expect(props.rows.map((r) => r.status)).toEqual(['Resting', 'Finished', 'Left']);
    expect(props.myRestEndsAt).toBe(9000);
    expect(props.label).toBe('PARTY QUEUE · 1 TRAINING');
  });

  it('stays small', () => {
    expect(JSON.stringify(build(members)).length).toBeLessThan(1500);
  });
});
