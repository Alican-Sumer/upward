import { describe, expect, it } from 'vitest';

import { migratedDisplayName } from '../../shared/nameMigration';

describe('display names from usernames', () => {
  it('uses the username when the name is something else', () => {
    expect(migratedDisplayName('Jenny Smith', 'jnnyfitness')).toBe('jnnyfitness');
    expect(migratedDisplayName('', 'jnnyfitness')).toBe('jnnyfitness');
    expect(migratedDisplayName(undefined, 'jnnyfitness')).toBe('jnnyfitness');
    expect(migratedDisplayName('jnny fitness', 'jnnyfitness')).toBe('jnnyfitness');
  });

  it('keeps the name’s capitals when it is the username already', () => {
    expect(migratedDisplayName('Jnnyfitness', 'jnnyfitness')).toBe('Jnnyfitness');
    expect(migratedDisplayName('JnnyFitness', 'jnnyfitness')).toBe('JnnyFitness');
    expect(migratedDisplayName('jnnyfitness', 'jnnyfitness')).toBe('jnnyfitness');
    expect(migratedDisplayName('  Sam_R ', 'sam_r')).toBe('Sam_R');
  });

  it('is stable when run again', () => {
    for (const [name, handle] of [['Jenny', 'jnny_fit'], ['JNNY_FIT', 'jnny_fit']] as const) {
      const once = migratedDisplayName(name, handle);
      expect(migratedDisplayName(once, handle)).toBe(once);
    }
  });
});
