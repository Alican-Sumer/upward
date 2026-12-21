// Mock friends for Party Queue, until there are real accounts and a friends list.

export type Friend = {
  id: string;
  name: string;
  handle: string;
  /** Shown under the name in the invite list. */
  activity: string;
  online: boolean;
};

export const FRIENDS: Friend[] = [
  { id: 'maya', name: 'Maya Chen', handle: '@mayalifts', activity: 'Online', online: true },
  { id: 'jordan', name: 'Jordan Ellis', handle: '@jordo', activity: 'Online', online: true },
  { id: 'priya', name: 'Priya Natarajan', handle: '@priyaruns', activity: 'Online', online: true },
  { id: 'leo', name: 'Leo Martins', handle: '@leo.m', activity: 'Active 12m ago', online: false },
  { id: 'sam', name: 'Sam Okafor', handle: '@samstrong', activity: 'Active 1h ago', online: false },
  { id: 'nina', name: 'Nina Kowalski', handle: '@ninak', activity: 'Active 3h ago', online: false },
  {
    id: 'theo',
    name: 'Theo Park',
    handle: '@theopark',
    activity: 'Active yesterday',
    online: false,
  },
];

/** How many friends can join one party, besides you. */
export const MAX_PARTY_FRIENDS = 4;

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

export function firstName(name: string) {
  return name.split(/\s+/)[0];
}
