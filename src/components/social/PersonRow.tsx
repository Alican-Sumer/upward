import { router } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { BrandFill } from '../common/BrandFill';
import { HapticPressable } from '../common/HapticPressable';
import { MemberAvatar } from '../common/MemberAvatar';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

export type RowAction = { label: string; onPress: () => void };

/**
 * One member in a people list (Friends, Followers, Following): their photo or initials, name,
 * @username and a short detail. The person opens their profile; up to two actions sit on the
 * right, a ghost one and a filled one.
 */
export function PersonRow({
  uid,
  name,
  handle,
  detail,
  busy = false,
  primary,
  secondary,
}: {
  uid: string;
  name: string;
  handle?: string | null;
  detail: string;
  busy?: boolean;
  primary?: RowAction;
  secondary?: RowAction;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const username = handle ? `@${handle.toLowerCase()}` : '';
  const sub = [username, detail].filter(Boolean).join(' · ');
  return (
    <View style={styles.row}>
      <HapticPressable
        accessibilityRole="button"
        accessibilityLabel={[name, username, detail].filter(Boolean).join(', ')}
        accessibilityHint="Opens their profile"
        // /user/[uid] sends your own uid on to your profile tab.
        onPress={() => router.push({ pathname: '/user/[uid]', params: { uid } })}
        style={({ pressed }) => [styles.rowPerson, pressed && styles.pressed]}
      >
        <MemberAvatar uid={uid} name={name} size={42} accessible={false} />
        <View style={styles.rowCopy}>
          <Text style={styles.rowName} numberOfLines={1}>
            {name}
          </Text>
          {sub ? (
            <Text style={styles.rowDetail} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
      </HapticPressable>
      {busy ? (
        <ActivityIndicator color={colors.primary} />
      ) : (
        <View style={styles.rowActions}>
          {secondary && (
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`${secondary.label} ${name}`}
              onPress={secondary.onPress}
              style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}
            >
              <Text style={styles.ghostText}>{secondary.label}</Text>
            </HapticPressable>
          )}
          {primary && (
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`${primary.label} ${name}`}
              onPress={primary.onPress}
              style={({ pressed }) => [styles.fillButton, pressed && styles.pressed]}
            >
              <BrandFill style={StyleSheet.absoluteFill} />
              <Text style={styles.fillText}>{primary.label}</Text>
            </HapticPressable>
          )}
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    pressed: { opacity: 0.7 },
    row: {
      minHeight: 68,
      marginBottom: 10,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 14,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    rowPerson: { flex: 1, minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12 },
    rowCopy: { flex: 1, gap: 2 },
    rowName: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
    rowDetail: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    rowActions: { flexDirection: 'row', gap: 8 },
    ghostButton: {
      height: 34,
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: 17,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    ghostText: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.text },
    fillButton: {
      height: 34,
      paddingHorizontal: 16,
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 17,
    },
    fillText: { fontFamily: fonts.semiBold, fontSize: 13.5, color: colors.onPrimary },
  });
}
