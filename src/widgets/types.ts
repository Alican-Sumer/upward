/**
 * The props every Upward widget renders from. The app computes everything (copy included) so the
 * widget layouts stay dumb: they run in an isolated runtime that can't import app code.
 *
 * Keep it JSON-serializable and small: each timeline entry carries a full copy.
 */

/** One day in the Mon–Sun strip. */
export type WidgetDay = {
  /** Single-letter weekday: M T W T F S S. */
  l: string;
  /** Day of the month. */
  n: number;
  /** A workout was logged that day. */
  done: boolean;
  today: boolean;
  /** A reminder (planned training) day. */
  reminder: boolean;
};

/** The routine the widgets offer to start. */
export type WidgetPlan = {
  /** "TODAY", "NEXT · TOMORROW", "NEXT · FRIDAY" or "NEXT UP". */
  label: string;
  /** "Today", "Tomorrow", "Friday" or "" (for the StandBy line). */
  when: string;
  name: string;
  /** "6 exercises · about 55 min". */
  detail: string;
  /** The routine's headline set from history, e.g. "Bench Press 82.5 kg × 8", or "". */
  headline: string;
  /** Where Start goes. */
  url: string;
  /** The button's label when it isn't "Start workout" (e.g. "Resume" mid-workout). */
  cta?: string;
};

export type WidgetFriend = {
  uid: string;
  initial: string;
  /** Their profile photo's file name in the images folder (`img`), or '' to show the initial. */
  photo: string;
  name: string;
  doing: string;
  color: string;
  url: string;
};

export type WidgetPr = {
  /** "Bench Press 85 kg × 5". */
  text: string;
  /** "+2.5 kg", "+2 reps", or "" when there's nothing to compare. */
  delta: string;
  url: string;
};

/**
 * - `signedOut`: no account; every widget says "Sign in to Upward".
 * - `loading`: signed in but the history hasn't loaded yet (never shows a previous account).
 * - `empty`: signed in with no streak running (no workouts yet, or the streak ended).
 * - `ready`: a streak is running.
 */
export type WidgetState = 'signedOut' | 'loading' | 'empty' | 'ready';

/**
 * How this week stands, for the colours and the check/flame:
 * - `done`: target met, the streak can't break this week.
 * - `atRisk`: every day left is needed (e.g. Sunday and 1 short).
 * - `missed`: the target can't be reached any more this week.
 * - `onTrack`: anything else.
 */
export type WidgetWeekStatus = 'onTrack' | 'done' | 'atRisk' | 'missed';

export type UpwardWidgetProps = {
  /** Schema version, so a layout can ignore props written by an older app. */
  v: 1;
  /** Which widget kind the props are for: the week ring small widget sets 'ring'. */
  kind?: 'main' | 'ring' | 'lock';
  state: WidgetState;
  /** The shared widgets directory (file:// URL ending in '/'), or '' when unavailable. */
  img: string;
  /** Tapping the widget anywhere else. */
  url: string;
  /** Where the streak widget goes (Profile at This week, or the app when signed out). */
  streakUrl: string;
  /** Headline for the signed-out, loading and empty states. */
  message: string;
  streak: number;
  /** "23 days" for the Large header chip, or "Start a streak". */
  streakChip: string;
  count: number;
  target: number;
  remaining: number;
  status: WidgetWeekStatus;
  /** "2 of 3 this week", "Streak safe · 3 of 3", "1 to go today", "Fresh start Monday". */
  weekLine: string;
  /** Today's weekday in capitals, shown on the at-risk chip ("SUNDAY"), else "". */
  chip: string;
  /** Lock Screen inline line: "23-day streak · 1 to go this week". */
  inline: string;
  week: WidgetDay[];
  plan?: WidgetPlan | null;
  /** StandBy ring caption: "Next: Upper A · Friday", or "". */
  nextLine: string;
  friends: WidgetFriend[];
  pr?: WidgetPr | null;
};

export type WidgetTimelineEntry = { date: Date; props: UpwardWidgetProps };
