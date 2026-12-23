// Compiles the real Live Activity layouts with babel-preset-expo (which turns each 'widget'
// function into a string) and runs that string the way expo-widgets does: in isolation, with only
// @expo/ui's SwiftUI components and modifiers as globals. Catches layouts that reach for app code
// or module-scope values, and runtime errors in any state, before a native build.

import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import type { PartyActivityProps, WorkoutActivityProps } from '../../src/liveActivities/types';
import { buildWorkoutActivityProps, buildWorkoutSummaryProps, type WorkoutSnapshot } from '../../src/liveActivities/workoutState';
import { buildPartyActivityProps, EMPTY_MOMENTS } from '../../src/liveActivities/partyState';

const require = createRequire(import.meta.url);
const root = path.resolve(__dirname, '../..');
const babel = require('@babel/core') as typeof import('@babel/core');
const presetExpo = require.resolve('babel-preset-expo', { paths: [path.dirname(require.resolve('expo/package.json'))] });

/** Every component and modifier @expo/ui's SwiftUI entry points export. */
function expoUiNames() {
  const base = path.join(path.dirname(require.resolve('@expo/ui/package.json')), 'build/swift-ui');
  const names = new Set<string>();
  const scan = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) scan(file);
      else if (entry.name.endsWith('.d.ts')) {
        for (const match of readFileSync(file, 'utf8').matchAll(/export declare (?:function|const) (\w+)/g)) {
          names.add(match[1]);
        }
      }
    }
  };
  scan(base);
  return names;
}
const UI_NAMES = expoUiNames();

type Node = { type: unknown; key: string | null; props: Record<string, unknown> };

/** Compiles a layout file and returns the widget function source it hands createLiveActivity. */
function layoutSource(file: string) {
  const { code } = babel.transformFileSync(path.join(root, file), {
    cwd: root,
    babelrc: false,
    configFile: false,
    presets: [presetExpo],
    caller: { name: 'metro', platform: 'ios', bundler: 'metro', isDev: false } as never,
  })!;
  let captured = '';
  const fakeRequire = (id: string) => {
    if (id === 'expo-widgets') {
      return {
        createLiveActivity: (_name: string, layout: unknown) => {
          captured = layout as string;
          return {};
        },
      };
    }
    return new Proxy({}, { get: () => () => ({}) });
  };
  new Function('require', 'exports', 'module', code!)(fakeRequire, {}, { exports: {} });
  expect(typeof captured).toBe('string');
  return captured;
}

/** Runs a layout source with only the widget runtime's globals. */
function runLayout(source: string, props: object, env: object) {
  const jsx = (type: unknown, config: Record<string, unknown>, key?: string): Node => {
    const { key: k = key, ...rest } = config ?? {};
    return { type, key: k === undefined ? null : String(k), props: rest };
  };
  const runtime: Record<string, unknown> = { _jsx: jsx, _jsxs: jsx, _Fragment: 'react.fragment', React: {} };
  const scope = new Proxy(
    {},
    {
      has: (_t, name) => typeof name === 'string' && !(name in globalThis),
      get: (_t, name) => {
        if (typeof name !== 'string') return undefined;
        if (name in runtime) return runtime[name];
        if (!UI_NAMES.has(name)) throw new ReferenceError(`${name} is not available in the widget runtime`);
        return /^[A-Z]/.test(name)
          ? name
          : (...args: unknown[]) => ({ $type: name, args });
      },
    },
  );
  const layout = new Function('scope', `with (scope) { return (${source}); }`)(scope);
  return layout(props, env) as Record<string, unknown>;
}

function walk(node: unknown, visit: (node: Node) => void) {
  if (Array.isArray(node)) return node.forEach((child) => walk(child, visit));
  if (!node || typeof node !== 'object' || !('type' in node)) return;
  visit(node as Node);
  walk((node as Node).props.children, visit);
}

function collect(layout: Record<string, unknown>, section: string) {
  const texts: string[] = [];
  const targets: string[] = [];
  const timers: Node[] = [];
  walk(layout[section], (node) => {
    const children = node.props.children;
    if (node.type === 'Text' && (typeof children === 'string' || typeof children === 'number')) texts.push(String(children));
    if (node.type === 'Button') targets.push(String(node.props.target));
    if (node.type === 'Text' && (node.props.timerInterval || node.props.date)) timers.push(node);
  });
  return { texts, targets, timers };
}

const T0 = Date.UTC(2026, 11, 22, 18);
const env = (over = {}) => ({ colorScheme: 'dark', isStale: false, ...over });
const SECTIONS = ['banner', 'compactLeading', 'compactTrailing', 'minimal', 'expandedLeading', 'expandedTrailing', 'expandedBottom'];

const snapshot: WorkoutSnapshot = {
  routine: 'Upper A',
  startedAt: T0,
  unit: 'kg',
  freestyle: false,
  current: { name: 'Bench press', exerciseNumber: 3, exerciseCount: 6, setNumber: 3, setCount: 5, weight: 80, reps: 8, timed: false },
  allDone: false,
  rest: { startedAt: T0, endsAt: T0 + 150_000 },
  lastSetAt: T0,
  recommendation: null,
  backOff: null,
  layoff: null,
  sleepShield: false,
  askEffort: false,
  img: '',
};

describe('WorkoutActivity layout', () => {
  const source = layoutSource('src/liveActivities/workoutActivity.tsx');

  const states: [string, WorkoutActivityProps, object][] = [
    ['rest', buildWorkoutActivityProps(snapshot, T0 + 1000), env()],
    ['rest went stale (GO, no app update)', buildWorkoutActivityProps(snapshot, T0 + 1000), env({ isStale: true })],
    ['ready', buildWorkoutActivityProps(snapshot, T0 + 200_000), env()],
    ['active', buildWorkoutActivityProps({ ...snapshot, rest: null }, T0), env()],
    ['active, 90 min idle', buildWorkoutActivityProps({ ...snapshot, rest: null }, T0), env({ isStale: true })],
    ['effort', buildWorkoutActivityProps({ ...snapshot, askEffort: true }, T0 + 1000), env()],
    ['back-off + shield', buildWorkoutActivityProps({ ...snapshot, sleepShield: true, backOff: { suggestedWeight: 72.5, dropPct: 10, suggestedRestBumpSeconds: 30, headline: 'Lighten to 72.5 kg?', reason: 'Tough set.' } }, T0 + 1000), env()],
    ['nothing current', buildWorkoutActivityProps({ ...snapshot, rest: null, current: null, allDone: true }, T0), env()],
    ['ended', buildWorkoutSummaryProps(snapshot, { durationMs: 3_252_000, volume: 6840, sets: 18, beaten: 2 }), env()],
    ['with logo image', buildWorkoutActivityProps({ ...snapshot, img: 'file:///shared/upward-v1/' }, T0), env()],
  ];

  it.each(states)('renders %s in isolation', (_name, props, environment) => {
    const layout = runLayout(source, props, environment);
    for (const section of SECTIONS) expect(layout[section], section).toBeTruthy();
    expect(() => JSON.stringify(layout)).not.toThrow();
  });

  it('rest: countdown is the system timer, with +15s and Skip rest', () => {
    const layout = runLayout(source, states[0][1], env());
    const banner = collect(layout, 'banner');
    expect(banner.texts).toEqual(expect.arrayContaining(['REST · SET 3 OF 5', 'Bench press', 'Next: 80 kg × 8', '+15s', 'Skip rest']));
    expect(banner.targets).toEqual(['add-15', 'skip-rest']);
    const timer = banner.timers.find((node) => node.props.timerInterval)!;
    expect(timer.props.countsDown).toBe(true);
    expect((timer.props.timerInterval as { upper: Date }).upper.getTime()).toBe(T0 + 150_000);
    expect(collect(layout, 'compactTrailing').timers).toHaveLength(1);
  });

  it('stale rest flips to GO with a count-up and Done set, without an update', () => {
    const layout = runLayout(source, states[1][1], env({ isStale: true }));
    const banner = collect(layout, 'banner');
    expect(banner.texts).toEqual(expect.arrayContaining(['GO · SET 3 OF 5', 'Bench press 80 kg × 8', 'Done set']));
    expect(banner.targets).toEqual(['done-set']);
    // Counts up from the end of the rest (a timer interval, not dateStyle "timer").
    const countUp = banner.timers[0].props;
    expect(countUp.countsDown).toBe(false);
    expect((countUp.timerInterval as { lower: Date }).lower.getTime()).toBe(T0 + 150_000);
  });

  it('effort check-in shows four rating buttons', () => {
    const banner = collect(runLayout(source, states[5][1], env()), 'banner');
    expect(banner.targets).toEqual(['effort-0', 'effort-1', 'effort-2', 'effort-3']);
  });

  it('summary shows the saved stats and no buttons', () => {
    const banner = collect(runLayout(source, states[8][1], env()), 'banner');
    expect(banner.texts).toEqual(expect.arrayContaining(['WORKOUT SAVED', 'Upper A', '54:12', '6,840 kg', '18']));
    expect(banner.targets).toEqual([]);
  });
});

describe('PartyActivity layout', () => {
  const source = layoutSource('src/liveActivities/partyActivity.tsx');
  const props: PartyActivityProps = buildPartyActivityProps(
    {
      party: {
        id: 'p', leaderUid: 'me', memberUids: ['me', 'maya', 'diego'], names: {}, status: 'live', routineVersion: 1,
        createdAt: new Date(0),
        routine: { id: 'r', name: 'Push day', session: '', summary: '', exercises: [{ name: 'Squat', sets: 5, reps: '5' }, { name: 'Rows', sets: 4, reps: '8' }] },
      },
      members: [
        { uid: 'me', name: 'Me', state: 'joined', readyFor: 1, setsDone: 2, finished: false },
        { uid: 'maya', name: 'Maya', state: 'joined', readyFor: 1, setsDone: 5, finished: false },
        { uid: 'diego', name: 'Diego', state: 'joined', readyFor: 1, setsDone: 5, finished: false },
      ],
      myUid: 'me',
      mySetsDone: 2,
      myRest: { startedAt: T0, endsAt: T0 + 90_000 },
      moments: { ...EMPTY_MOMENTS, moments: { maya: { at: 1, lead: 'Maya just finished', bold: 'Squat · set 5 of 5' } } },
      startedAt: T0,
      canCheer: true,
      img: '',
    },
    T0 + 1000,
  );

  it('renders every section in isolation, with rows, the moment and Cheer', () => {
    const layout = runLayout(source, props, env());
    for (const section of SECTIONS) expect(layout[section], section).toBeTruthy();
    const banner = collect(layout, 'banner');
    expect(banner.texts).toEqual(expect.arrayContaining(['PARTY QUEUE · 3 TRAINING', 'You', 'Maya', 'Diego', 'Maya just finished', 'Squat · set 5 of 5', 'Cheer Maya']));
    expect(banner.targets).toEqual(['cheer:maya']);
    expect(collect(layout, 'compactTrailing').texts).toEqual(['3 live']);
  });

  it('renders without a moment or cheer', () => {
    const layout = runLayout(source, { ...props, momentLead: '', momentBold: '', cheer: null, myRestEndsAt: 0 }, env());
    expect(collect(layout, 'banner').targets).toEqual([]);
  });

  it('flips your row from "Resting" to "Lifting" once the rest went stale, without an update', () => {
    const resting = collect(runLayout(source, props, env()), 'banner');
    expect(resting.texts).toContain('Resting');
    expect(resting.timers).toHaveLength(1);
    const after = collect(runLayout(source, props, env({ isStale: true })), 'banner');
    expect(after.texts).not.toContain('Resting');
    expect(after.timers).toHaveLength(0);
  });
});

describe('layout sandbox', () => {
  it('rejects anything outside the widget runtime (app code, module-scope values)', () => {
    expect(() => runLayout('function(p){ return { banner: formatSet(1, 2) }; }', {}, env())).toThrow(ReferenceError);
    expect(() => runLayout('function(p){ return { banner: Text }; }', {}, env())).not.toThrow();
  });
});
