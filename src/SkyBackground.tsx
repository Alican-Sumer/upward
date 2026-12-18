import { LinearGradient } from 'expo-linear-gradient';
import { Image, StyleSheet, View } from 'react-native';

import { Moon } from './icons';
import { colors } from './theme';

// x is a fraction of the screen width, y is points below the status bar
const STARS = [
  { x: 0.47, y: 5, size: 2 },
  { x: 0.83, y: 24, size: 1.5 },
  { x: 0.28, y: 43, size: 1.5 },
  { x: 0.61, y: 72, size: 1.5 },
  { x: 0.08, y: 91, size: 2 },
  { x: 0.96, y: 100, size: 1.5 },
  { x: 0.41, y: 110, size: 1.5 },
  { x: 0.75, y: 119, size: 2.5 },
  { x: 0.21, y: 158, size: 2.5 },
];

export function SkyBackground({ topInset }: { topInset: number }) {
  return (
    <View
      style={[StyleSheet.absoluteFill, styles.root]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <LinearGradient
        colors={[colors.skyTop, colors.skyMiddle, colors.skyBottom]}
        locations={[0, 0.66, 0.88]}
        style={StyleSheet.absoluteFill}
      />
      {STARS.map((star) => (
        <View
          key={`${star.x}-${star.y}`}
          style={[
            styles.star,
            {
              left: `${star.x * 100}%`,
              top: topInset + star.y,
              width: star.size,
              height: star.size,
            },
          ]}
        />
      ))}
      <View style={[styles.moon, { top: topInset + 33.5 }]}>
        <Moon color="rgba(255, 255, 255, 0.9)" />
      </View>
      <Image source={require('../assets/clouds.png')} style={styles.clouds} resizeMode="cover" />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { pointerEvents: 'none', overflow: 'hidden' },
  star: { position: 'absolute', borderRadius: 2, backgroundColor: '#FFFFFF' },
  moon: { position: 'absolute', right: 88.5 },
  clouds: { position: 'absolute', top: '60%', width: '100%', height: undefined, aspectRatio: 1320 / 900 },
});
