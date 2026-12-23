import { describe, expect, it } from 'vitest';

import { withoutNulls } from '../../src/widgets/snapshot';

describe('withoutNulls', () => {
  it('drops nulls deeply so widget props fit in UserDefaults', () => {
    const date = new Date(0);
    expect(
      withoutNulls({ a: 1, plan: null, pr: { text: 'x', delta: null }, week: [null, { d: null, k: 'mon' }], when: date }),
    ).toEqual({ a: 1, pr: { text: 'x' }, week: [{ k: 'mon' }], when: date });
  });

  it('keeps falsy values that are not null', () => {
    expect(withoutNulls({ zero: 0, empty: '', off: false })).toEqual({ zero: 0, empty: '', off: false });
  });
});
