import { StyleSheet, View } from 'react-native';

import { HapticPressable } from '../common/HapticPressable';
import { CompassIcon, DumbbellIcon, ProfileIcon, TrophyIcon } from '../common/icons';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { shadows, type ThemeColors } from '../../theme';

export type TabName = 'Discover' | 'Workout' | 'Rankings' | 'Profile';

const TABS = [
  { label: 'Discover', Icon: CompassIcon },
  { label: 'Workout', Icon: DumbbellIcon },
  { label: 'Rankings', Icon: TrophyIcon },
  { label: 'Profile', Icon: ProfileIcon },
] as const;

export const TAB_BAR_HEIGHT = 62;

/** Distance from the bottom of the screen to the floating tab bar. */
export function tabBarBottomOffset(bottomInset: number) {
  return Math.max(bottomInset - 12, 12);
}

type Props = {
  bottom: number;
  active: TabName;
  onChange: (tab: TabName) => void;
};

export function TabBar({ bottom, active, onChange }: Props) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);

  return (
    <View style={[styles.bar, { bottom }]} accessibilityRole="tablist">
      {TABS.map(({ label, Icon }) => {
        const selected = label === active;
        return (
          <HapticPressable
            key={label}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onChange(label)}
            style={({ pressed }) => [
              styles.tab,
              selected && styles.tabActive,
              pressed && !selected && styles.tabPressed,
            ]}
          >
            <Icon color={colors.text} />
          </HapticPressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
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
}
