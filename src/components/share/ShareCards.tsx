import { useFonts } from 'expo-font';
import { LinearGradient } from 'expo-linear-gradient';
import { type ComponentRef, forwardRef } from 'react';
import { Image, type ImageSourcePropType, StyleSheet, Text, View } from 'react-native';

const LOGO = require('../../../assets/brand/upward-wordmark-white.png');
// The wordmark's width over its height.
const LOGO_RATIO = 1129 / 303;

/** Story-sized: 9 wide by 16 tall. */
export const CARD_ASPECT = 16 / 9;

/** The card's own type, loaded only where cards are drawn. */
const CARD_FONTS = {
  CardDisplay: require('../../../assets/fonts/Montserrat_800ExtraBold_Italic.ttf'),
  CardLabel: require('../../../assets/fonts/PlusJakartaSans_500Medium.ttf'),
  CardValue: require('../../../assets/fonts/PlusJakartaSans_800ExtraBold.ttf'),
  CardJakartaDisplay: require('../../../assets/fonts/PlusJakartaSans_800ExtraBold_Italic.ttf'),
  CardMontserratLabel: require('../../../assets/fonts/Montserrat_500Medium.ttf'),
  CardMontserratValue: require('../../../assets/fonts/Montserrat_700Bold.ttf'),
};

/** A face's vertical metrics, in ems: cap height, ascent (where the line box starts) and line. */
type Face = { family: string; cap: number; ascent: number; line: number };

const MONTSERRAT = { cap: 0.7, ascent: 0.968, line: 1.219 };
const JAKARTA = { cap: 0.745, ascent: 1.038, line: 1.26 };

/** Advance widths in ems, so the title and bar can be fitted the same way on every platform. */
type Widths = { chars: Record<string, number>; average: number; overhang: number };

const MONTSERRAT_ITALIC_WIDTHS: Widths = {
  chars: {
    ' ': 0.291,
    A: 0.786,
    B: 0.769,
    C: 0.738,
    D: 0.826,
    E: 0.672,
    F: 0.642,
    G: 0.77,
    H: 0.806,
    I: 0.339,
    J: 0.55,
    K: 0.752,
    L: 0.61,
    M: 0.954,
    N: 0.806,
    O: 0.846,
    P: 0.737,
    Q: 0.846,
    R: 0.74,
    S: 0.647,
    T: 0.635,
    U: 0.772,
    V: 0.766,
    W: 1.172,
    X: 0.737,
    Y: 0.71,
    Z: 0.679,
    '0': 0.685,
    '1': 0.405,
    '2': 0.599,
    '3': 0.603,
    '4': 0.7,
    '5': 0.607,
    '6': 0.649,
    '7': 0.632,
    '8': 0.669,
    '9': 0.649,
    '&': 0.752,
    "'": 0.242,
    '-': 0.388,
    '.': 0.283,
    ',': 0.283,
    '!': 0.301,
    '?': 0.597,
    ':': 0.283,
    '/': 0.415,
    '(': 0.369,
    ')': 0.369,
    '+': 0.609,
    '•': 0.383,
    '…': 0.858,
  },
  average: 0.74,
  overhang: 0.1,
};

const JAKARTA_ITALIC_WIDTHS: Widths = {
  chars: {
    ' ': 0.18,
    A: 0.732,
    B: 0.696,
    C: 0.788,
    D: 0.742,
    E: 0.589,
    F: 0.587,
    G: 0.809,
    H: 0.732,
    I: 0.287,
    J: 0.396,
    K: 0.687,
    L: 0.547,
    M: 0.912,
    N: 0.742,
    O: 0.882,
    P: 0.649,
    Q: 0.882,
    R: 0.678,
    S: 0.65,
    T: 0.552,
    U: 0.724,
    V: 0.712,
    W: 1.032,
    X: 0.684,
    Y: 0.672,
    Z: 0.567,
    '0': 0.704,
    '1': 0.413,
    '2': 0.615,
    '3': 0.613,
    '4': 0.663,
    '5': 0.613,
    '6': 0.607,
    '7': 0.566,
    '8': 0.635,
    '9': 0.607,
    '&': 0.82,
    "'": 0.333,
    '-': 0.634,
    '.': 0.409,
    ',': 0.386,
    '!': 0.4,
    '?': 0.613,
    ':': 0.408,
    '/': 0.54,
    '(': 0.425,
    ')': 0.424,
    '+': 0.678,
    '•': 0.622,
    '…': 0.809,
  },
  average: 0.69,
  overhang: 0.06,
};

/**
 * Which faces the card is set in: the design's mix (an italic display face over a clean sans),
 * or one family throughout.
 */
export type CardTypeface = 'mixed' | 'montserrat' | 'jakarta';

type Typography = {
  display: Face & { widths: Widths; tracking: number; pillTracking: number };
  label: Face & { tracking: number };
  value: Face;
  /** Where the values' column starts, clear of the longest label. */
  valueLeft: number;
};

const TYPEFACES: Record<CardTypeface, Typography> = {
  mixed: {
    display: {
      family: 'CardDisplay',
      ...MONTSERRAT,
      widths: MONTSERRAT_ITALIC_WIDTHS,
      tracking: -0.059,
      pillTracking: -0.078,
    },
    label: { family: 'CardLabel', ...JAKARTA, tracking: 0.087 },
    value: { family: 'CardValue', ...JAKARTA },
    valueLeft: 54.5,
  },
  montserrat: {
    display: {
      family: 'CardDisplay',
      ...MONTSERRAT,
      widths: MONTSERRAT_ITALIC_WIDTHS,
      tracking: -0.059,
      pillTracking: -0.078,
    },
    label: { family: 'CardMontserratLabel', ...MONTSERRAT, tracking: 0.03 },
    value: { family: 'CardMontserratValue', ...MONTSERRAT },
    // Montserrat's capitals run wider, so its labels need more room.
    valueLeft: 58,
  },
  jakarta: {
    display: {
      family: 'CardJakartaDisplay',
      ...JAKARTA,
      widths: JAKARTA_ITALIC_WIDTHS,
      tracking: -0.02,
      pillTracking: -0.03,
    },
    label: { family: 'CardLabel', ...JAKARTA, tracking: 0.087 },
    value: { family: 'CardValue', ...JAKARTA },
    valueLeft: 54.5,
  },
};

/*
 * Capital heights of each line of the design, in card units. Every face is sized from these,
 * so swapping faces keeps the card's proportions.
 */
const CAP = { title: 7.756, pill: 4.466, label: 2.66, value: 3.554, handle: 4.783 };

/** True once the card fonts can be drawn (or failed to load, so the card still shows). */
export function useCardFonts() {
  const [loaded, error] = useFonts(CARD_FONTS);
  return loaded || error !== null;
}

export type CardTheme = 'blue' | 'pink';

/** Whether the card shows the weight of each rep or the exercise's total volume. */
export type VolumeMode = 'rep' | 'total';

const THEMES: Record<
  CardTheme,
  { background: number; pill: readonly [string, string, ...string[]]; pillText: string }
> = {
  blue: {
    background: require('../../../assets/share/card-blue.jpg'),
    pill: ['#00D6FF', '#03F0FA', '#00DDFE'],
    pillText: '#00222A',
  },
  pink: {
    background: require('../../../assets/share/card-pink.jpg'),
    pill: ['#FC66B9', '#FC66B9'],
    pillText: '#500122',
  },
};

/**
 * The picture behind the card. Shards is the default; the duo scenes are for a workout with
 * one friend. Each comes in the card's blue and pink.
 */
export type CardScene = 'shards' | 'dap' | 'side';

export const SCENES: Record<CardScene, { label: string; blue: number; pink: number }> = {
  shards: {
    label: 'Shards',
    blue: require('../../../assets/share/card-blue.jpg'),
    pink: require('../../../assets/share/card-pink.jpg'),
  },
  dap: {
    label: 'Dap-up',
    blue: require('../../../assets/share/duo-dap-blue.jpg'),
    pink: require('../../../assets/share/duo-dap-pink.jpg'),
  },
  side: {
    label: 'Side by side',
    blue: require('../../../assets/share/duo-side-blue.jpg'),
    pink: require('../../../assets/share/duo-side-pink.jpg'),
  },
};

/** True when the workout was done with exactly one friend: the duo scenes fit it. */
export function isDuo(stats: ShareStats) {
  return !!stats.party && !/\s/.test(stats.party.trim());
}

/** What a card's ref points at: the view that gets captured as the image. */
export type CardRef = ComponentRef<typeof View>;

/** One exercise from the workout, ready to headline the card. */
export type ShareLift = {
  name: string;
  sets: number;
  /** The weight lifted each rep, e.g. "315 lb", or "BW" for bodyweight work. */
  weight: string;
  /** Everything lifted across its sets, e.g. "2,835 lb". */
  volume: string;
  /** Whether a personal record was set on it this workout. */
  pr: boolean;
};

/** Everything a share card can show, worked out from the saved workout. */
export type ShareStats = {
  /** The routine's name, e.g. "Push Day". */
  routine: string;
  /** e.g. "1:15", or "42 min" under an hour. */
  duration: string;
  lifts: ShareLift[];
  /** First names of the friends in a Party Queue workout, e.g. "Maya and Jordan". */
  party: string | null;
};

/** Who's sharing: shown at the bottom of the card. */
export type ShareProfile = {
  /** Their username without the @, once they've chosen one. */
  handle: string | null;
  /** Shown in place of the username until there is one, and for the initials. */
  name: string;
  /** A square picture of them, or none to show their initials. */
  photo: ImageSourcePropType | null;
};

/** The longest a workout's name can run on the card before it's cut short. */
const TITLE_MAX_CHARS = 19;

function displayWidth(text: string, widths: Widths, tracking: number) {
  let width = 0;
  for (const char of text) width += (widths.chars[char] ?? widths.average) + tracking;
  return width - tracking + widths.overhang;
}

/**
 * The largest size up to `size` at which `text` fits in `max` (both in card units), never
 * below `min`; text that still doesn't fit there is cut short with an ellipsis.
 */
function fitDisplay(
  text: string,
  max: number,
  size: number,
  min: number,
  widths: Widths,
  tracking: number,
) {
  const natural = displayWidth(text, widths, tracking) * size;
  if (natural <= max) return { text, size };
  const fitted = (max / natural) * size;
  if (fitted >= min) return { text, size: fitted };
  let cut = text;
  while (cut.length > 1 && displayWidth(`${cut}…`, widths, tracking) * min > max) {
    cut = cut.slice(0, -1);
  }
  return { text: `${cut.trimEnd()}…`, size: min };
}

/** Cuts a name to `max` characters, ending it with an ellipsis at a clean point. */
function clip(text: string, max: number) {
  if (text.length <= max) return text;
  return `${text.slice(0, max).replace(/[\s•·,.\-–—]+$/, '')}…`;
}

function initialsOf(name: string) {
  const letters = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word[0]);
  return (letters.length > 1 ? letters[0] + letters.at(-1) : (letters[0] ?? '?')).toUpperCase();
}

type CardProps = {
  stats: ShareStats;
  /** The exercise in the highlight bar; none hides the bar. */
  lift: ShareLift | null;
  profile: ShareProfile;
  theme: CardTheme;
  volumeMode: VolumeMode;
  /** The card's width in points. Everything inside scales with it. */
  width: number;
  /** A photo used in place of the card's own background. */
  media: string | null;
  scene?: CardScene;
  typeface?: CardTypeface;
  /** The title's size against the design's, which fills the line with "PUSH DAY". */
  titleScale?: number;
};

/** The card's size options for the title, as a share of the design's. */
export const TITLE_SCALES = { large: 0.86, medium: 0.76, small: 0.66 } as const;

/**
 * The workout card: the routine's name, the highlighted lift in a bar, its sets and volume,
 * the workout's length, who it was done with, then the sharer's picture and handle.
 *
 * Every position is measured off the 941-wide design, in hundredths of the card's width, and
 * each line of type is placed by its baseline: a line's box starts one ascent above it.
 */
export const WorkoutCard = forwardRef<CardRef, CardProps>(function WorkoutCard(
  {
    stats,
    lift,
    profile,
    theme,
    volumeMode,
    width,
    media,
    scene = 'shards',
    typeface = 'mixed',
    titleScale = TITLE_SCALES.medium,
  },
  ref,
) {
  const u = width / 100;
  const look = THEMES[theme];
  const type = TYPEFACES[typeface];
  const shadow = {
    textShadowColor: 'rgba(0, 0, 30, 0.22)',
    textShadowOffset: { width: 0, height: u * 0.2 },
    textShadowRadius: u * 1.2,
  };
  /** Absolute placement for a line in `face` whose baseline sits `baseline` down the card. */
  const line = (baseline: number, size: number, face: Face) => ({
    position: 'absolute' as const,
    top: u * (baseline - face.ascent * size),
    fontFamily: face.family,
    fontSize: u * size,
    lineHeight: u * size * face.line,
  });
  const labelSize = CAP.label / type.label.cap;
  const valueSize = CAP.value / type.value.cap;
  const handleSize = CAP.handle / type.value.cap;

  const rows = [
    lift && { label: 'SETS', value: String(lift.sets) },
    lift &&
      (volumeMode === 'rep'
        ? { label: 'WEIGHT', value: lift.weight }
        : { label: 'VOLUME', value: lift.volume }),
    { label: 'WORKOUT DURATION', value: stats.duration },
  ].filter((row) => row !== null);
  // Without a highlighted lift the duration takes the first row.
  const rowBaselines = [78.41, 84.47, 90.53];
  // With nobody to name, the profile block moves up into that line's place.
  const partyShift = stats.party ? 0 : -10.2;
  const raise = lift ? 0 : -(rowBaselines[2] - rowBaselines[0]);
  const shift = partyShift + raise;

  // The title shrinks to fit a long name; past 19 characters it's cut short.
  const titleBase = (CAP.title / type.display.cap) * titleScale;
  const title = fitDisplay(
    clip(stats.routine.toUpperCase(), TITLE_MAX_CHARS),
    88,
    titleBase,
    titleBase * 0.55,
    type.display.widths,
    type.display.tracking,
  );
  const pillBase = CAP.pill / type.display.cap;
  const pill = lift
    ? fitDisplay(
        `${lift.pr ? 'NEW PR • ' : ''}${lift.name.toUpperCase()}`,
        86 - 2.3 - 2.4,
        pillBase,
        pillBase * 0.69,
        type.display.widths,
        type.display.pillTracking,
      )
    : null;
  const handle = `@${(profile.handle ?? profile.name.replace(/\s+/g, '')).toLowerCase()}`;
  const avatarStyle = {
    position: 'absolute' as const,
    left: u * 8.29,
    top: u * (103.83 + shift),
    width: u * 14.13,
    height: u * 14.13,
    borderRadius: u * 0.4,
  };
  // Sized outright: on web an image otherwise takes its file's pixel size.
  const fill = {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    width,
    height: width * CARD_ASPECT,
  };

  return (
    <View
      ref={ref}
      collapsable={false}
      style={{ width, height: width * CARD_ASPECT, overflow: 'hidden', backgroundColor: '#0045F5' }}
    >
      {media ? (
        <>
          <Image source={{ uri: media }} style={fill} resizeMode="cover" />
          {/* Darkens the photo just enough for white type to read on it. */}
          <LinearGradient
            colors={['rgba(0, 8, 30, 0.15)', 'rgba(0, 8, 30, 0.5)', 'rgba(0, 8, 30, 0.2)']}
            locations={[0, 0.6, 1]}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : scene === 'shards' ? (
        <Image source={look.background} style={fill} resizeMode="cover" />
      ) : (
        <>
          <Image source={SCENES[scene][theme]} style={fill} resizeMode="cover" />
          {/* The duo scenes are busy behind the type: a soft fall-off keeps it readable. */}
          <LinearGradient
            colors={
              theme === 'blue'
                ? ['rgba(0, 10, 40, 0)', 'rgba(0, 10, 40, 0.5)', 'rgba(0, 10, 40, 0.72)']
                : ['rgba(50, 0, 24, 0)', 'rgba(50, 0, 24, 0.45)', 'rgba(50, 0, 24, 0.68)']
            }
            locations={[0.35, 0.62, 1]}
            style={StyleSheet.absoluteFill}
          />
          {/* And a little shade down the left, where the text column runs. */}
          <LinearGradient
            colors={
              theme === 'blue'
                ? ['rgba(0, 10, 40, 0.5)', 'rgba(0, 10, 40, 0)']
                : ['rgba(50, 0, 24, 0.45)', 'rgba(50, 0, 24, 0)']
            }
            start={{ x: 0, y: 0 }}
            end={{ x: 0.8, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
        </>
      )}

      <Text
        style={[
          styles.text,
          shadow,
          line(57.49, title.size, type.display),
          {
            left: u * 7.4,
            // Room for the italic's lean, so the last letter is never clipped.
            paddingRight: u * title.size * type.display.widths.overhang,
            letterSpacing: u * title.size * type.display.tracking,
          },
        ]}
        numberOfLines={1}
        maxFontSizeMultiplier={1}
      >
        {title.text}
      </Text>

      {lift && pill && (
        <LinearGradient
          colors={look.pill}
          start={{ x: 0, y: 0.5 }}
          end={{ x: 1, y: 0.5 }}
          style={[
            styles.pill,
            {
              top: u * 61.1,
              left: u * 7.86,
              height: u * 9.46,
              paddingLeft: u * 2.3,
              paddingRight: u * 2.4,
            },
          ]}
        >
          <Text
            style={[
              styles.text,
              {
                fontFamily: type.display.family,
                color: look.pillText,
                // The capitals sit centered in the bar at any size.
                marginTop:
                  u *
                  (4.467 + (type.display.cap * pill.size) / 2 - type.display.ascent * pill.size),
                paddingRight: u * pill.size * type.display.widths.overhang,
                fontSize: u * pill.size,
                lineHeight: u * pill.size * type.display.line,
                letterSpacing: u * pill.size * type.display.pillTracking,
              },
            ]}
            numberOfLines={1}
            maxFontSizeMultiplier={1}
          >
            {pill.text}
          </Text>
        </LinearGradient>
      )}

      {rows.map((row, i) => (
        <View key={row.label} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Text
            style={[
              styles.text,
              shadow,
              line(rowBaselines[i] + raise, labelSize, type.label),
              { left: u * 8.4, letterSpacing: u * labelSize * type.label.tracking },
            ]}
            numberOfLines={1}
            maxFontSizeMultiplier={1}
          >
            {row.label}
          </Text>
          <Text
            style={[
              styles.text,
              shadow,
              line(rowBaselines[i] + raise, valueSize, type.value),
              { left: u * type.valueLeft, right: u * 4, letterSpacing: u * valueSize * 0.031 },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={1}
          >
            {row.value}
          </Text>
        </View>
      ))}

      {stats.party && (
        <Text
          style={[
            styles.text,
            shadow,
            line(98.9 + raise, valueSize, type.value),
            { left: u * 8.7, right: u * 6, letterSpacing: u * valueSize * 0.042 },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          maxFontSizeMultiplier={1}
        >
          with {stats.party}
        </Text>
      )}

      {profile.photo ? (
        <Image source={profile.photo} resizeMode="cover" style={avatarStyle} />
      ) : (
        <View style={[avatarStyle, styles.initials]}>
          <Text
            style={[
              styles.text,
              {
                fontFamily: type.value.family,
                fontSize: (u * 4.1) / type.value.cap,
                color: look.pillText,
              },
            ]}
            maxFontSizeMultiplier={1}
          >
            {initialsOf(profile.name)}
          </Text>
        </View>
      )}
      <Text
        style={[
          styles.text,
          shadow,
          line(111.69 + shift, handleSize, type.value),
          { left: u * 25.6, right: u * 6 },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1}
      >
        {handle}
      </Text>

      <Image
        source={LOGO}
        resizeMode="contain"
        style={{
          position: 'absolute',
          left: u * 8.8,
          top: u * (120.33 + shift),
          width: u * 24.65,
          height: (u * 24.65) / LOGO_RATIO,
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  text: { color: '#FFFFFF' },
  pill: { position: 'absolute', alignSelf: 'flex-start' },
  initials: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
});
