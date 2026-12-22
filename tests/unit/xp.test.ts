import { describe, expect, it } from 'vitest';

import {
  awardWorkout,
  emptyXpState,
  levelCost,
  levelForXp,
  replayHistory,
  revokeAward,
  sanitizeXpWorkout,
  summarizeWorkout,
  workoutDay,
  XP_RULES,
  xpForLevel,
  type XpWorkout,
} from '../../shared/xp';

const DAY = 86_400_000;
// A Monday, 09:00 UTC.
const START = Date.UTC(2026, 0, 5, 9);

function dayKey(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

function workout(overrides: Partial<XpWorkout> & { at?: number } = {}): XpWorkout {
  const startedAt = overrides.at ?? START;
  return {
    id: `w${startedAt}`,
    startedAt,
    endedAt: startedAt + 60 * 60_000,
    localDayKey: dayKey(startedAt),
    sets: 18,
    reps: 160,
    volumeKg: 7000,
    partySize: 0,
    tops: [],
    ...overrides,
  };
}

describe('levels', () => {
  it('costs more for each level and lines up with levelForXp', () => {
    expect(levelCost(1)).toBe(200);
    expect(levelCost(99)).toBeGreaterThan(levelCost(50));
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(2)).toBe(200);
    for (let level = 1; level <= 150; level += 1) {
      const at = xpForLevel(level);
      expect(levelForXp(at).level).toBe(level);
      expect(levelForXp(at).into).toBe(0);
      if (level > 1) expect(levelForXp(at - 1).level).toBe(level - 1);
    }
    expect(levelForXp(-5)).toEqual({ level: 1, into: 0, span: 200, toNext: 200 });
    expect(levelForXp(NaN).level).toBe(1);
    expect(levelForXp(250)).toEqual({ level: 2, into: 50, span: 206, toNext: 156 });
  });

  it('puts level 100 at about 49k XP', () => {
    expect(xpForLevel(100)).toBe(48_906);
  });
});

describe('awardWorkout', () => {
  it('gives an ordinary hour base + effort, plus the first-workout milestone', () => {
    const { award } = awardWorkout(emptyXpState(), workout());
    // 60 + 18 sets·2 + 25 (60 min) + 14 (7 t)
    expect(award.breakdown).toMatchObject({ base: 60, effort: 75, milestone: 100, weekStreak: 0 });
    expect(award.xp).toBe(235);
  });

  it('gives nothing for empty or trivially short workouts', () => {
    expect(awardWorkout(emptyXpState(), workout({ sets: 2 })).award).toMatchObject({ xp: 0, reason: 'tooShort' });
    const quick = workout();
    quick.endedAt = quick.startedAt + 5 * 60_000;
    expect(awardWorkout(emptyXpState(), quick).award).toMatchObject({ xp: 0, reason: 'tooShort' });
  });

  it('caps effort however big the claimed numbers are', () => {
    const huge = sanitizeXpWorkout({
      ...workout(),
      sets: 1e9,
      reps: 1e9,
      volumeKg: 1e12,
      partySize: 99,
      endedAt: START + 50 * 3_600_000,
    })!;
    expect(huge.sets).toBe(500);
    expect(huge.partySize).toBe(4);
    const { award } = awardWorkout(emptyXpState(), huge);
    expect(award.xp - award.breakdown.milestone).toBeLessThanOrEqual(XP_RULES.maxWorkoutXp);
    expect(award.breakdown.effort).toBe(24 * 2 + 25 + 15);
  });

  it('only pays the first two workouts of a day', () => {
    let state = emptyXpState();
    const xp: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const result = awardWorkout(state, workout({ id: `d${i}`, at: START + i * 61 * 60_000 }));
      state = result.state;
      xp.push(result.award.xp);
    }
    expect(xp[0]).toBeGreaterThan(0);
    expect(xp[1]).toBeGreaterThan(0);
    expect(xp.slice(2)).toEqual([0, 0]);
  });

  it('counts PRs only against an earlier best, at most three a workout', () => {
    const tops = (score: number) => ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, score }));
    let state = awardWorkout(emptyXpState(), workout({ tops: tops(50) })).state;
    const second = awardWorkout(state, workout({ id: 'x', at: START + 2 * DAY, tops: tops(55) }));
    expect(second.award.prCount).toBe(3);
    expect(second.award.breakdown.prs).toBe(75);
    state = second.state;
    // Matching a best isn't a PR.
    expect(awardWorkout(state, workout({ id: 'y', at: START + 4 * DAY, tops: tops(55) })).award.prCount).toBe(0);
  });

  it('builds day and week streaks', () => {
    let state = emptyXpState();
    const awards = [];
    // Three weeks of Mon/Tue/Thu.
    for (let week = 0; week < 3; week += 1) {
      for (const offset of [0, 1, 3]) {
        const result = awardWorkout(state, workout({ at: START + (week * 7 + offset) * DAY }));
        state = result.state;
        awards.push(result.award);
      }
    }
    expect(awards[1].breakdown.dayStreak).toBe(10);
    expect(awards[2].breakdown.dayStreak).toBe(0);
    // Week one reached the goal on its second workout, so that one already counts.
    expect(awards[1].breakdown.weekStreak).toBeGreaterThan(0);
    expect(awards[8].breakdown.weekStreak).toBeGreaterThan(awards[2].breakdown.weekStreak);
  });

  it('adds a party bonus', () => {
    const solo = awardWorkout(emptyXpState(), workout()).award;
    const party = awardWorkout(emptyXpState(), workout({ partySize: 2 })).award;
    expect(party.xp - solo.xp).toBe(25);
  });

  it('revokes exactly what was awarded', () => {
    const { state, award } = awardWorkout(emptyXpState(), workout());
    const after = revokeAward(state, award);
    expect(after.xp).toBe(0);
    expect(after.days[award.day]).toBe(0);
  });

  it('replays the same history to the same XP, in any order and with duplicates', () => {
    const history = Array.from({ length: 30 }, (_, i) =>
      workout({ id: `h${i}`, at: START + i * 2 * DAY, tops: [{ key: 'bench', score: 60 + i }] }),
    );
    const forward = replayHistory(history).xp;
    expect(replayHistory([...history].reverse()).xp).toBe(forward);
    expect(replayHistory([...history, ...history.slice(0, 5)]).xp).toBe(forward);
  });
});

describe('summaries', () => {
  it('summarises a workout the way the app keeps it', () => {
    const summary = summarizeWorkout({
      id: 'abc',
      startedAt: START,
      durationSec: 3000,
      localDayKey: '2026-01-05',
      partySize: 1,
      exercises: [
        { name: ' Bench  Press ', timed: false, sets: [{ weight: 100, weightUnit: 'lb', reps: 5 }, { weight: 40, reps: 10 }] },
        { name: 'Plank', timed: true, sets: [{ weight: 0, reps: 60 }] },
        { name: 'Pull-up', timed: false, sets: [{ weight: 0, reps: 12 }] },
      ],
    });
    expect(summary).toMatchObject({ id: 'abc', sets: 4, reps: 27, partySize: 1, endedAt: START + 3_000_000 });
    expect(summary.tops).toEqual([
      { key: 'bench press', score: 45.359 },
      { key: 'pull-up', score: 0.012 },
    ]);
    expect(summary.volumeKg).toBeCloseTo(100 * 0.45359237 * 5 + 400, 1);
  });

  it('rejects unusable summaries and ignores a day key that does not fit the time', () => {
    expect(sanitizeXpWorkout(null)).toBeNull();
    expect(sanitizeXpWorkout({ id: 'a', startedAt: 10, endedAt: 5 })).toBeNull();
    expect(sanitizeXpWorkout({ id: '', startedAt: 1, endedAt: 5 })).toBeNull();
    const end = Date.UTC(2026, 0, 5, 23);
    // Monday 23:00 UTC is already Tuesday in Tokyo: fine.
    expect(workoutDay({ endedAt: end, localDayKey: '2026-01-06' })).toBe(Math.floor(end / DAY) + 1);
    // A week off is not.
    expect(workoutDay({ endedAt: end, localDayKey: '2026-01-12' })).toBe(Math.floor(end / DAY));
  });
});

// ── A year of training ───────────────────────────────────────────────────────────────────────

/** A small seeded PRNG, so the simulation is the same every run. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LIFTS = [
  ['bench press', 'overhead press', 'incline dumbbell press', 'triceps pushdown', 'lateral raise'],
  ['deadlift', 'barbell row', 'lat pulldown', 'biceps curl', 'face pull'],
  ['squat', 'romanian deadlift', 'leg press', 'leg curl', 'calf raise'],
];

/**
 * Simulates one member's year: trains on `days` of each week (0 = Monday), skips the weeks in
 * `holidays`, gets stronger fast at first and slowly later (so PRs come often early and rarely
 * later), and trains with a friend on every 10th workout. Returns the day level 100 was reached
 * (or null), the level after 365 days and some stats.
 */
function simulate(options: {
  days: (week: number) => number[];
  holidays: number[];
  minutes: [number, number];
  sets: [number, number];
  /** How much stronger they get in a year (0.5 = 50%). */
  gain: number;
  seed: number;
}) {
  const rand = random(options.seed);
  const startStrength = new Map<string, number>();
  for (const [i, lift] of LIFTS.flat().entries()) startStrength.set(lift, 20 + (i % 5) * 15 + rand() * 20);
  let state = emptyXpState();
  let count = 0;
  let prs = 0;
  let level100: number | null = null;
  const levels: Record<number, number> = {};
  for (let week = 0; week < 53; week += 1) {
    if (options.holidays.includes(week)) continue;
    for (const weekday of options.days(week)) {
      const day = week * 7 + weekday;
      if (day >= 365) break;
      const split = LIFTS[count % 3];
      const minutes = options.minutes[0] + rand() * (options.minutes[1] - options.minutes[0]);
      const sets = Math.round(options.sets[0] + rand() * (options.sets[1] - options.sets[0]));
      // Strength climbs like 1 − e^(−t/90): beginner gains, then a plateau, with day-to-day noise.
      const progress = 1 + options.gain * (1 - Math.exp(-day / 90)) / (1 - Math.exp(-365 / 90));
      const tops = split.map((key) => {
        const raw = startStrength.get(key)! * progress * (0.96 + rand() * 0.06);
        return { key, score: Math.round(raw / 2.5) * 2.5 };
      });
      const startedAt = START + day * DAY;
      count += 1;
      const summary: XpWorkout = {
        id: `sim${count}`,
        startedAt,
        endedAt: startedAt + minutes * 60_000,
        localDayKey: dayKey(startedAt),
        sets,
        reps: sets * 9,
        volumeKg: sets * 9 * 45,
        partySize: count % 10 === 0 ? 1 : 0,
        tops,
      };
      const result = awardWorkout(state, summary);
      state = result.state;
      prs += result.award.prCount;
      const level = levelForXp(state.xp).level;
      levels[day] = level;
      if (level >= 100 && level100 === null) level100 = day + 1;
    }
  }
  const levelAt = (day: number) => {
    let level = 1;
    for (const [d, l] of Object.entries(levels)) if (Number(d) <= day) level = Math.max(level, l);
    return level;
  };
  return { level100, levelAfterYear: levelAt(364), levelAt, workouts: count, prs, xp: state.xp };
}

describe('a year of training', () => {
  const dedicated = simulate({
    // Mon, Tue, Thu, Fri, plus Saturday every other week: ~4.5 a week.
    days: (week) => (week % 2 === 0 ? [0, 1, 3, 4, 5] : [0, 1, 3, 4]),
    holidays: [20, 46],
    minutes: [50, 75],
    sets: [16, 22],
    gain: 0.45,
    seed: 7,
  });

  it('takes a dedicated lifter about a year to reach level 100', () => {
    console.info('dedicated', dedicated, [0, 6, 13, 30, 90, 180].map((d) => dedicated.levelAt(d)));
    expect(dedicated.workouts).toBeGreaterThanOrEqual(220);
    expect(dedicated.workouts).toBeLessThanOrEqual(250);
    // 11 to 13 months.
    expect(dedicated.level100).not.toBeNull();
    expect(dedicated.level100!).toBeGreaterThanOrEqual(335);
    expect(dedicated.level100!).toBeLessThanOrEqual(396);
  });

  it('comes fast early: level 2 on day one, level 3–6 after the first week or two', () => {
    expect(dedicated.levelAt(0)).toBeGreaterThanOrEqual(2);
    expect(dedicated.levelAt(6)).toBeGreaterThanOrEqual(3);
    expect(dedicated.levelAt(13)).toBeLessThanOrEqual(8);
    expect(dedicated.levelAt(13)).toBeGreaterThanOrEqual(5);
  });

  it('keeps a 2x-a-week member well below level 100 after a year', () => {
    const casual = simulate({
      days: () => [0, 3],
      holidays: [20, 46],
      minutes: [40, 55],
      sets: [10, 15],
      gain: 0.3,
      seed: 11,
    });
    console.info('casual', { ...casual, levelAt: undefined });
    expect(casual.level100).toBeNull();
    expect(casual.levelAfterYear).toBeLessThan(70);
    expect(casual.levelAfterYear).toBeGreaterThan(25);
  });
});
