// Mock leaderboard data until rankings come from a backend.

export type League = { name: string };

export const LEAGUES: League[] = [
  { name: 'Ion' },
  { name: 'Pulse' },
  { name: 'Nova' },
  { name: 'Orbit' },
  { name: 'Zenith' },
];

/** Index into LEAGUES of the league the user is competing in this week. */
export const CURRENT_LEAGUE = 2;

/** Ranks 1…PROMOTION_SLOTS move up a league when the week ends. */
export const PROMOTION_SLOTS = 5;
/** The last DEMOTION_SLOTS ranks drop down a league. */
export const DEMOTION_SLOTS = 3;

export const DAYS_LEFT = 2;
export const HOURS_LEFT = 14;

export type Competitor = {
  id: string;
  name: string;
  points: number;
  /** Places gained (+) or lost (−) since yesterday. */
  movement: number;
  isYou?: boolean;
};

const RAW: Omit<Competitor, 'id'>[] = [
  { name: 'Maya Chen', points: 2480, movement: 0 },
  { name: 'Jordan Ellis', points: 2315, movement: 1 },
  { name: 'Priya Raman', points: 2190, movement: -1 },
  { name: 'Leo Martins', points: 1945, movement: 2 },
  { name: 'Sofia Novak', points: 1820, movement: 0 },
  { name: 'Kai Okafor', points: 1605, movement: -2 },
  { name: 'You', points: 1540, movement: 3, isYou: true },
  { name: 'Amara Diallo', points: 1488, movement: -1 },
  { name: 'Ethan Brooks', points: 1350, movement: 0 },
  { name: 'Hana Sato', points: 1295, movement: 1 },
  { name: 'Mateo Rossi', points: 1140, movement: -3 },
  { name: 'Zoe Park', points: 1020, movement: 0 },
  { name: 'Noah Fischer', points: 935, movement: 2 },
  { name: 'Lina Haddad', points: 870, movement: -1 },
  { name: 'Oscar Lindqvist', points: 760, movement: 0 },
  { name: 'Ivy Morales', points: 645, movement: 1 },
  { name: 'Ravi Patel', points: 520, movement: -2 },
  { name: 'Chloe Dubois', points: 410, movement: 0 },
  { name: 'Sam Whitaker', points: 285, movement: -1 },
  { name: 'Nia Thompson', points: 150, movement: 0 },
];

export const COMPETITORS: Competitor[] = RAW.map((c, i) => ({ ...c, id: String(i) }));
