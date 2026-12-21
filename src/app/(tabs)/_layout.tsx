import { type Href, Redirect, router, usePathname } from 'expo-router';
import { TopTabs } from 'expo-router/js-top-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar, tabBarBottomOffset, type TabName } from '../../components/navigation/TabBar';
import { useSocialEnabled } from '../../backend/useSocial';
import { useReportWorkoutFlow } from '../../badges/gate';
import { useAuth } from '../../components/providers/AuthProvider';
import { WorkoutOverlays, useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';

const TAB_HREFS = {
  Discover: '/discover',
  Workout: '/workout',
  Rankings: '/rankings',
  Profile: '/profile',
} satisfies Record<TabName, Href>;

export default function TabLayout() {
  const { hasAccess } = useAuth();
  // Access lapsed (or was never there): back to the paywall.
  if (!hasAccess) return <Redirect href="/paywall" />;
  return (
    <WorkoutOverlays>
      <TabLayoutContent />
    </WorkoutOverlays>
  );
}

function TabLayoutContent() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const { isWorkoutFlowActive } = useWorkoutOverlays();
  useReportWorkoutFlow(isWorkoutFlowActive);
  const socialEnabled = useSocialEnabled();
  const active: TabName = pathname.startsWith('/discover')
    ? 'Discover'
    : pathname.startsWith('/rankings')
      ? 'Rankings'
      : pathname.startsWith('/profile')
        ? 'Profile'
        : 'Workout';
  const isMainNavigationPage = ['/discover', '/workout', '/rankings', '/profile'].includes(
    pathname,
  );

  return (
    <>
      {/* A pager, so users can swipe left and right between tabs like most iOS apps. Our own
          TabBar floats on top, so the navigator's tab bar is hidden. */}
      <TopTabs
        tabBar={() => null}
        tabBarPosition="bottom"
        screenOptions={{
          // No swiping off a screen while a workout or the start menu is up.
          swipeEnabled: !isWorkoutFlowActive,
          // Swipes follow the finger; a tap on the bar switches straight to that tab
          // instead of sliding past the ones in between.
          animationEnabled: false,
        }}
      >
        <TopTabs.Screen name="discover" />
        <TopTabs.Screen name="workout" />
        <TopTabs.Screen name="rankings" />
        <TopTabs.Screen name="profile" />
      </TopTabs>
      {!isWorkoutFlowActive && isMainNavigationPage && (
        <TabBar
          bottom={tabBarBottomOffset(insets.bottom)}
          active={active}
          // These screens are a full brand gradient; glass over it would turn the bar cyan.
          solid={active === 'Rankings' || (active === 'Discover' && socialEnabled === false)}
          onChange={(tab) => router.navigate(TAB_HREFS[tab])}
        />
      )}
    </>
  );
}
