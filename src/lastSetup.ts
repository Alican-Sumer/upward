// The equipment setup used for the last routine the user built, so Create a Routine starts
// there next time. Kept in memory for an instant default and stored on the device.

import { isSetupId, type SetupId } from './equipment';
import { loadPreference, savePreference } from './workoutHistory';

const KEY = 'routineSetup';

let last: SetupId = 'commercial';

// Read once at startup; by the time anyone opens Create a Routine it's long done.
loadPreference(KEY)
  .then((stored) => {
    if (isSetupId(stored)) last = stored;
  })
  .catch((error) => console.warn('Could not load the last equipment setup', error));

/** The setup to preselect: the one used last time, or Commercial Gym at first. */
export function lastSetup(): SetupId {
  return last;
}

/** Remembers the setup a routine was just built with. */
export function rememberSetup(setup: SetupId) {
  last = setup;
  savePreference(KEY, setup).catch((error) =>
    console.warn('Could not save the equipment setup', error),
  );
}
