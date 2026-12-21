import { Image } from 'expo-image';
import { type StyleProp, StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { useMemberPhoto } from '../../backend/profile';
import { useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

/** Up to two initials from a name: "Ana Lima" → "AL". */
export function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((part) => part[0] ?? '')
      .join('')
      .slice(0, 2)
      .toUpperCase() || '?'
  );
}

type Props = {
  /** Whose avatar. Their photo is read from profiles/{uid}.photo and cached for the session. */
  uid: string | null | undefined;
  /** Their display name, for the initials and the accessibility label. */
  name: string;
  /** Diameter in points. */
  size: number;
  /**
   * A photo you already have (a data URI or URL). `null` forces initials; leave it out to look
   * the member's photo up by uid.
   */
  photo?: string | null;
  style?: StyleProp<ViewStyle>;
  /** Set false when a parent already describes the avatar to screen readers. */
  accessible?: boolean;
  /**
   * `theme` (default) tints the initials with the app theme; `light` keeps a pale blue tint in
   * both themes, for avatars sitting on the brand gradient.
   */
  tone?: 'theme' | 'light';
};

/**
 * A round member avatar: their profile photo when they have one, otherwise their initials on
 * the brand tint.
 *
 *   <MemberAvatar uid={post.ownerUid} name={post.ownerName} size={40} />
 */
export function MemberAvatar({ uid, name, size, photo, style, accessible = true, tone = 'theme' }: Props) {
  const styles = useThemedStyles(createStyles);
  const looked = useMemberPhoto(photo === undefined ? uid : null);
  const source = photo === undefined ? looked : photo;
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      style={[styles.avatar, tone === 'light' && styles.avatarLight, round, style]}
      accessible={accessible}
      accessibilityRole={accessible ? 'image' : undefined}
      accessibilityLabel={accessible ? `${name}’s profile photo` : undefined}
    >
      {source ? (
        <Image
          source={{ uri: source }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          accessible={false}
        />
      ) : (
        <Text
          style={[
            styles.initials,
            tone === 'light' && styles.initialsLight,
            { fontSize: Math.max(10, size * 0.38) },
          ]}
          maxFontSizeMultiplier={1}
          numberOfLines={1}
        >
          {initials(name)}
        </Text>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    avatar: {
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.tile,
    },
    avatarLight: { backgroundColor: '#E4ECFF' },
    initials: {
      paddingHorizontal: 2,
      fontFamily: fonts.display,
      color: colors.brandAccent,
    },
    initialsLight: { color: '#0045F5' },
  });
}
