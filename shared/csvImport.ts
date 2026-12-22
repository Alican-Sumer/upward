// Pure CSV parser for importing workout history from Strong and Hevy exports.
// Zero React Native or Firebase dependencies so it can be unit-tested and reused anywhere.

import type { WeightUnit } from './equipmentSteps';

export type CsvSourceFormat = 'strong' | 'hevy';

export type ImportedSet = {
  exercise: string;
  setNumber: number;
  weight: number;
  weightUnit: WeightUnit;
  reps: number;
  durationSec: number | null;
  rir: number | null;
  isWarmup: boolean;
};

export type ImportedWorkout = {
  source: CsvSourceFormat;
  name: string;
  startedAt: number;
  durationMs: number;
  sets: ImportedSet[];
};

/** Splits a single CSV line while respecting double-quoted fields and escaped quotes. */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseDurationMs(raw: string | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim().toLowerCase();
  const h = trimmed.match(/(\d+)\s*h/);
  const m = trimmed.match(/(\d+)\s*m/);
  const s = trimmed.match(/(\d+)\s*s/);
  if (h || m || s) {
    return (Number(h?.[1] ?? 0) * 3600 + Number(m?.[1] ?? 0) * 60 + Number(s?.[1] ?? 0)) * 1000;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) && num > 0 ? num * 1000 : 0;
}

function parseTimestamp(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw.replace(' ', 'T'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function numOrNull(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : null;
}

function detectFormat(headers: string[]): CsvSourceFormat | null {
  const lower = headers.map((h) => h.toLowerCase());
  if (lower.includes('workout_id') || lower.includes('exercise_title') || lower.includes('set_type')) {
    return 'hevy';
  }
  if (lower.includes('workout name') || lower.includes('exercise name') || lower.includes('set order')) {
    return 'strong';
  }
  return null;
}

/**
 * Parses a Strong or Hevy CSV export into structured workouts ready for SQLite import.
 * Throws a clear error if the header doesn't match either format.
 */
export function parseWorkoutCsv(
  csvText: string,
  defaultUnit: WeightUnit = 'lb',
): ImportedWorkout[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((line) => line.trim().length > 0);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]);
  const format = detectFormat(headers);
  if (!format) {
    throw new Error('Unsupported CSV format. Export from Strong or Hevy and try again.');
  }

  const col = (name: string) => headers.findIndex((h) => h.toLowerCase() === name.toLowerCase());
  const byKey = new Map<string, ImportedWorkout>();

  for (let i = 1; i < lines.length; i += 1) {
    const row = parseCsvLine(lines[i]);
    if (format === 'hevy') {
      const title = row[col('title')] || 'Imported Workout';
      const startRaw = row[col('start_time')];
      const endRaw = row[col('end_time')];
      const exercise = row[col('exercise_title')];
      if (!exercise) continue;

      const startedAt = parseTimestamp(startRaw);
      const endedAt = parseTimestamp(endRaw);
      const durationMs = endedAt > startedAt ? endedAt - startedAt : 0;
      const key = `${title}::${startedAt}`;

      const weightLbs = numOrNull(row[col('weight_lbs')]);
      const weightKg = numOrNull(row[col('weight_kg')]);
      const weightUnit: WeightUnit = weightKg !== null ? 'kg' : weightLbs !== null ? 'lb' : defaultUnit;
      const weight = weightKg ?? weightLbs ?? 0;
      const reps = numOrNull(row[col('reps')]) ?? 0;
      const durationSec = numOrNull(row[col('duration_seconds')]);
      const rpe = numOrNull(row[col('rpe')]);
      const rir = rpe !== null ? Math.min(5, Math.max(0, 10 - rpe)) : null;
      const setType = (row[col('set_type')] ?? '').toLowerCase();
      const setIndex = numOrNull(row[col('set_index')]);

      let workout = byKey.get(key);
      if (!workout) {
        workout = { source: 'hevy', name: title, startedAt, durationMs, sets: [] };
        byKey.set(key, workout);
      }
      workout.sets.push({
        exercise,
        setNumber: setIndex !== null ? setIndex + 1 : workout.sets.length + 1,
        weight,
        weightUnit,
        reps: reps > 0 ? Math.round(reps) : Math.round(durationSec ?? 0),
        durationSec,
        rir,
        isWarmup: setType === 'warmup',
      });
    } else {
      const dateRaw = row[col('Date')];
      const name = row[col('Workout Name')] || 'Imported Workout';
      const exercise = row[col('Exercise Name')];
      if (!exercise) continue;

      const startedAt = parseTimestamp(dateRaw);
      const durationMs = parseDurationMs(row[col('Duration')]);
      const key = `${name}::${startedAt}`;

      const weight = numOrNull(row[col('Weight')]) ?? 0;
      const reps = numOrNull(row[col('Reps')]) ?? 0;
      const durationSec = numOrNull(row[col('Seconds')]);
      const rpe = numOrNull(row[col('RPE')]);
      const rir = rpe !== null ? Math.min(5, Math.max(0, 10 - rpe)) : null;
      const setOrderRaw = (row[col('Set Order')] ?? '').toLowerCase();
      const isWarmup = setOrderRaw === 'w' || setOrderRaw === 'warmup';
      const setOrderNum = numOrNull(setOrderRaw);

      let workout = byKey.get(key);
      if (!workout) {
        workout = { source: 'strong', name, startedAt, durationMs, sets: [] };
        byKey.set(key, workout);
      }
      workout.sets.push({
        exercise,
        setNumber: setOrderNum !== null ? setOrderNum : workout.sets.length + 1,
        weight,
        weightUnit: defaultUnit,
        reps: reps > 0 ? Math.round(reps) : Math.round(durationSec ?? 0),
        durationSec,
        rir,
        isWarmup,
      });
    }
  }

  return [...byKey.values()].sort((a, b) => b.startedAt - a.startedAt);
}
