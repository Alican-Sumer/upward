import { Tabs, type Href, router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TabBar, tabBarBottomOffset, type TabName } from '../../components/navigation/TabBar';
import { WorkoutOverlays } from '../../components/workout/WorkoutOverlays';

const TAB_HREFS = {
  Workout: '/workout',
  Rankings: '/rankings',
  Profile: '/profile',
} satisfies Record<Exclude<TabName, 'Discover'>, Href>;

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const pathname = usePathname();
  const active = pathname.startsWith('/rankings')
    ? 'Rankings'
    : pathname.startsWith('/profile')
      ? 'Profile'
      : 'Workout';

  return (
    <WorkoutOverlays>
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
      <TabBar
        bottom={tabBarBottomOffset(insets.bottom)}
        active={active}
        onChange={(tab) => {
          if (tab !== 'Discover') router.navigate(TAB_HREFS[tab]);
        }}
      />
    </WorkoutOverlays>
  );
}
