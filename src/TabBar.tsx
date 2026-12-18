import { Pressable, StyleSheet, View } from 'react-native';

import { CompassIcon, DumbbellIcon, TrophyIcon } from './icons';
import { colors, shadows } from './theme';

const ACTIVE_TAB = 'Workout';

const TABS = [
  { label: 'Discover', Icon: CompassIcon },
  { label: 'Workout', Icon: DumbbellIcon },
  { label: 'Rankings', Icon: TrophyIcon },
];

export const TAB_BAR_HEIGHT = 62;

export function TabBar({ bottom }: { bottom: number }) {
  return (
    <View style={[styles.bar, { bottom }]} accessibilityRole="tablist">
      {TABS.map(({ label, Icon }) => {
        const active = label === ACTIVE_TAB;
        return (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [
              styles.tab,
              active && styles.tabActive,
              pressed && !active && styles.tabPressed,
            ]}
          >
            <Icon color={colors.text} />
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 21,
    right: 21,
    height: TAB_BAR_HEIGHT,
    flexDirection: 'row',
    padding: 3,
    borderRadius: TAB_BAR_HEIGHT / 2,
    borderWidth: 1,
    borderColor: colors.surfaceBorder,
    backgroundColor: colors.surface,
    boxShadow: shadows.floating,
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 27 },
  tabActive: { backgroundColor: colors.tabActive },
  tabPressed: { opacity: 0.5 },
});
