import { Tabs, type Href, router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar, tabBarBottomOffset, type TabName } from '../../components/navigation/TabBar';
import { WorkoutOverlays, useWorkoutOverlays } from '../../components/workout/WorkoutOverlays';

const TAB_HREFS = {
  Discover: '/discover',
  Workout: '/workout',
  Rankings: '/rankings',
  Profile: '/profile',
} satisfies Record<TabName, Href>;

export default function TabLayout() {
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
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: { display: 'none' },
        }}
      >
        <Tabs.Screen name="discover" />
        <Tabs.Screen name="workout" />
        <Tabs.Screen name="rankings" />
        <Tabs.Screen name="profile" />
      </Tabs>
      {!isWorkoutFlowActive && isMainNavigationPage && (
        <TabBar
          bottom={tabBarBottomOffset(insets.bottom)}
          active={active}
          onChange={(tab) => router.navigate(TAB_HREFS[tab])}
        />
      )}
    </>
  );
}
