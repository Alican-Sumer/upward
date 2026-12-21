import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';

import { hasOnboarded } from '../onboarding/answers';

/** New installs go through the start flow; everyone else lands on Workout. */
export default function IndexRoute() {
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  useEffect(() => {
    let active = true;
    hasOnboarded()
      .then((done) => {
        if (active) setOnboarded(done);
      })
      .catch((error) => {
        console.warn('Could not check onboarding', error);
        if (active) setOnboarded(true);
      });
    return () => {
      active = false;
    };
  }, []);
  if (onboarded === null) return null;
  return <Redirect href={onboarded ? '/workout' : '/start'} />;
}
