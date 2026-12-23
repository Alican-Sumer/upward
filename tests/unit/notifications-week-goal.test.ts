import { describe, expect, it } from 'vitest';

import { emptyWeekState, planWeekGoal, reconcileWeekState } from '../../src/notifications/weekGoal';

// December 2026: Mon 14 … Sun 20, Mon 21 … Sun 27, Mon 28.
const at = (day: number, hour = 10, minute = 0) => new Date(2026, 11, day, hour, minute);
const sixPm = (day: number) => new Date(2026, 11, day, 18, 0).getTime();
const plan = (initial: number, changes: { goal: number; day: string }[] = []) => ({ initial, changes });
// A streak that started last week (3 workouts), so this week's goal matters for it.
const LAST_WEEK = ['2026-12-14', '2026-12-16', '2026-12-18'];

describe('week at risk', () => {
  it('goes out at 6 PM on the day the days left equal the workouts still needed', () => {
    // 1 of 3 by Tuesday: 2 still needed, so Saturday (Sat + Sun = 2 days).
    const result = planWeekGoal({ days: [...LAST_WEEK, '2026-12-21'], now: at(22), plan: plan(3), state: null });
    expect(result.atRisk?.fireAt).toBe(sixPm(26));
    expect(result.atRisk?.title).toBe('2 workouts left this week');
    expect(result.atRisk?.body).toContain('2 days to go');
    expect(result.atRisk?.body).toContain('streak is safe if you train by Sunday');
    expect(result.atRisk?.level).toBe('passive');
    expect(result.atRisk?.path).toBe('/workout');
    expect(result.state.atRiskAt).toBe(sixPm(26));
    expect(result.done).toBeNull();
  });

  it('moves later as workouts are logged', () => {
    const result = planWeekGoal({
      days: [...LAST_WEEK, '2026-12-21', '2026-12-22'],
      now: at(22, 20),
      plan: plan(3),
      state: { ...emptyWeekState('2026-12-21'), atRiskAt: sixPm(26) },
    });
    expect(result.atRisk?.fireAt).toBe(sixPm(27));
    expect(result.atRisk?.title).toBe('1 workout left this week');
  });

  it('can go out the same evening when that day is today', () => {
    // Target 3, none yet, Friday morning: Fri + Sat + Sun = 3.
    const result = planWeekGoal({ days: LAST_WEEK, now: at(25, 9), plan: plan(3), state: null });
    expect(result.atRisk?.fireAt).toBe(sixPm(25));
  });

  it('is skipped once that evening has passed', () => {
    const result = planWeekGoal({ days: LAST_WEEK, now: at(25, 18, 30), plan: plan(3), state: null });
    expect(result.atRisk).toBeNull();
  });

  it('never goes out once the week can no longer be won', () => {
    const result = planWeekGoal({ days: LAST_WEEK, now: at(25, 9), plan: plan(5), state: null });
    expect(result.atRisk).toBeNull();
    expect(result.done).toBeNull();
  });

  it('never goes out once the goal is met', () => {
    const days = [...LAST_WEEK, '2026-12-21', '2026-12-22', '2026-12-23'];
    const result = planWeekGoal({ days, now: at(24), plan: plan(3), state: null });
    expect(result.atRisk).toBeNull();
  });

  it('goes out at most once a week', () => {
    const sent = { ...emptyWeekState('2026-12-21'), atRiskSent: true };
    expect(planWeekGoal({ days: LAST_WEEK, now: at(22), plan: plan(3), state: sent }).atRisk).toBeNull();
    // A scheduled nudge whose time has passed counts as sent.
    const scheduled = { ...emptyWeekState('2026-12-21'), atRiskAt: sixPm(26) };
    expect(reconcileWeekState(scheduled, at(26, 19))).toMatchObject({ atRiskSent: true, atRiskAt: null });
    expect(planWeekGoal({ days: LAST_WEEK, now: at(27, 9), plan: plan(3), state: scheduled }).atRisk).toBeNull();
  });

  it('starts fresh each Monday (weeks run Monday to Sunday)', () => {
    const lastWeek = { week: '2026-12-14', atRiskAt: null, atRiskSent: true, doneSent: true };
    expect(reconcileWeekState(lastWeek, at(21, 0, 5))).toEqual(emptyWeekState('2026-12-21'));
    // Sunday 27 counts in the week of the 21st; Monday 28 starts the next.
    expect(reconcileWeekState(null, at(27, 23)).week).toBe('2026-12-21');
    expect(reconcileWeekState(null, at(28, 0, 1)).week).toBe('2026-12-28');
    const result = planWeekGoal({ days: [...LAST_WEEK, '2026-12-21'], now: at(28, 8), plan: plan(3), state: lastWeek });
    // New week, nothing yet: Friday Jan 1 2027 (Fri + Sat + Sun = 3).
    expect(result.atRisk?.fireAt).toBe(new Date(2027, 0, 1, 18).getTime());
  });

  it('follows goal changes: lowering counts at once, raising waits for next week', () => {
    // Lowered from 4 to 2 on Wednesday: this week's target is 2, 1 done, so Sunday.
    const lowered = planWeekGoal({
      days: [...LAST_WEEK, '2026-12-21'],
      now: at(23),
      plan: plan(4, [{ goal: 2, day: '2026-12-23' }]),
      state: null,
    });
    expect(lowered.atRisk?.fireAt).toBe(sixPm(27));
    // Raised from 2 to 5 on Tuesday: still 2 this week.
    const raised = planWeekGoal({
      days: [...LAST_WEEK, '2026-12-21'],
      now: at(23),
      plan: plan(2, [{ goal: 5, day: '2026-12-22' }]),
      state: null,
    });
    expect(raised.atRisk?.title).toBe('1 workout left this week');
    expect(raised.atRisk?.fireAt).toBe(sixPm(27));
  });

  it('has no streak copy when there is no streak at stake, and no guilt copy either way', () => {
    const result = planWeekGoal({ days: [], now: at(22), plan: plan(2), state: null });
    expect(result.atRisk?.body).toBe('2 days to go: Sat and Sun are still open.');
    for (const text of [result.atRisk?.title, result.atRisk?.body]) {
      expect(text).not.toMatch(/miss|lose|fail|lazy|don’t break|break/i);
    }
  });
});

describe('week done', () => {
  it('celebrates the moment the target is reached, once a week', () => {
    const days = [...LAST_WEEK, '2026-12-21', '2026-12-22', '2026-12-24'];
    const first = planWeekGoal({ days, now: at(24, 19), plan: plan(3), state: null });
    expect(first.done).toMatchObject({
      title: 'Week done',
      body: '3 of 3. Streak safe until next week.',
      path: '/profile?focus=week',
      fireAt: null,
      level: 'passive',
    });
    expect(first.state.doneSent).toBe(true);
    const again = planWeekGoal({ days: [...days, '2026-12-25'], now: at(25, 19), plan: plan(3), state: first.state });
    expect(again.done).toBeNull();
  });

  it('marks a week met earlier as done quietly (fresh install, switch just turned on)', () => {
    const days = [...LAST_WEEK, '2026-12-21', '2026-12-22', '2026-12-23'];
    const result = planWeekGoal({ days, now: at(25), plan: plan(3), state: null });
    expect(result.done).toBeNull();
    expect(result.state.doneSent).toBe(true);
  });
});
