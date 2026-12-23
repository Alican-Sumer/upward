/**
 * Props for Upward's Live Activities. The app works out everything (copy included); the layouts
 * in workoutActivity.tsx / partyActivity.tsx run in an isolated widget runtime that can't import
 * app code, so they only read these. Keep them JSON-serializable and small: every update sends a
 * full copy to ActivityKit (4 KB limit).
 */

/**
 * - `rest`: counting down to the next set (system timer, no updates while it runs).
 * - `ready`: rest is over; counts up how long you've been ready.
 * - `active`: lifting, between sets without a rest timer (elapsed workout time).
 * - `ended`: the workout was saved (summary, removed after 15 min).
 */
export type WorkoutPhase = 'rest' | 'ready' | 'active' | 'ended';

/** Coach (progression engine) states shown on the workout activity, highest priority first. */
export type CoachKind = 'effort' | 'backOff' | 'welcomeBack' | 'levelUp' | 'sleep' | 'done';

/** Pill colours, from the Progression board: gold level-up, amber back-off, violet sleep, blue. */
export type CoachTone = 'gold' | 'amber' | 'violet' | 'blue';

export type ActivityCoach = {
  kind: CoachKind;
  tone: CoachTone;
  /** "LEVEL UP", "BACK-OFF", "SLEEP SHIELD", "HOW DID IT FEEL", "WELCOME BACK", "DONE". */
  chip: string;
  /** The engine's headline: "Level up! +2.5 kg", "Lighten to 90 kg?", "Hold 140 kg". */
  pill: string;
  /** "82.5 kg × 8", or "" (effort check-in has no fixed target). */
  target: string;
  /** The engine's one-line reason. */
  reason: string;
  /** Compact Dynamic Island text that replaces the timer, e.g. "−10%" or "Effort?"; "" keeps the timer. */
  island: string;
};

/** A button in the activity: `target` is what the app receives in the interaction event. */
export type ActivityControl = { label: string; target: string };

export type SummaryStat = { value: string; label: string };

export type WorkoutActivityProps = {
  /** Schema version, so a layout can ignore props written by an older app. */
  v: 1;
  phase: WorkoutPhase;
  /** Shared widgets directory (file:// URL ending in '/') holding umark.png, or '' for the text U. */
  img: string;
  /** "Upper A". */
  routine: string;
  /** Top line: "REST · SET 3 OF 5", "UPPER A · 3 OF 6", "WORKOUT SAVED". */
  label: string;
  /** Expanded island's top line: "SET 3 OF 5", "EXERCISE 3 OF 6". */
  shortLabel: string;
  /** "Bench press" (the set coming up), or the routine name once ended. */
  title: string;
  /** "Next: 80 kg × 8", "Set 2 of 4 · 26 kg × 10". */
  detail: string;
  /** Rest over: "GO · SET 3 OF 5" and "Bench press 80 kg × 8". */
  goLabel: string;
  goTitle: string;
  /** Workout start (ms), for the elapsed timer. */
  startedAt: number;
  /** The rest window (ms). 0 when there's no rest. */
  restStartedAt: number;
  restEndsAt: number;
  /** "of 2:30". */
  restTotal: string;
  /** Set pips for the active state: sets done of the planned sets on this exercise (0 = none). */
  pipsDone: number;
  pipsTotal: number;
  coach: ActivityCoach | null;
  /** Sleep shield is on for this lift: a violet chip stays even when another coach state shows. */
  shield: boolean;
  /** Effort check-in: Max · Tough · Sweet · Smooth buttons instead of the other controls. */
  askEffort: boolean;
  /** Small secondary button (+15s) and the main one (Skip rest, Done set, Lighten to 90 kg). */
  secondary: ActivityControl | null;
  primary: ActivityControl | null;
  /** Ended summary. */
  summary: SummaryStat[];
};

export type PartyRowTone = 'you' | 'lifting' | 'done' | 'left' | 'warmup';

export type PartyRow = {
  uid: string;
  initial: string;
  /** Their profile photo's file name in the images folder (`img`), or '' to show the initial. */
  photo: string;
  /** "You", "Maya". */
  name: string;
  /** "Bench · set 3 of 5". */
  where: string;
  /** "Lifting", "Finished", "Left", "Warming up", "Resting" (with a timer for you). */
  status: string;
  tone: PartyRowTone;
  /** Avatar colour. */
  color: string;
};

export type PartyActivityProps = {
  v: 1;
  img: string;
  /** "PARTY QUEUE · 3 TRAINING". */
  label: string;
  /** "Push day with Maya and Diego". */
  title: string;
  /** People still training, for "3 live". */
  liveCount: number;
  /** At most 3 rows (you first, then the friend with the newest moment). */
  rows: PartyRow[];
  /** "+2 more" when rows were cut, else "". */
  more: string;
  /** Newest moment: "Maya just finished" + "Squat · set 5 of 5". */
  momentLead: string;
  momentBold: string;
  /** Your rest end (ms) while resting, so "Resting 1:24" ticks on its own; 0 otherwise. */
  myRestEndsAt: number;
  myRestStartedAt: number;
  /** Party start (ms) for the elapsed time in the expanded island. */
  startedAt: number;
  /** Cheer button, or null when there's nobody to cheer or no way to send it. */
  cheer: ActivityControl | null;
};
