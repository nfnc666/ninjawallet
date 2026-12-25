import React, { useState } from 'react';
import { Animated, Dimensions, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { NinjaWordmark } from '@/components';
import { Pop, PressableScale, Rise, useLoop } from '@/motion';
import { colors, layout, spacing, typography } from '@/theme';
import { t, msg } from '@/i18n';

const { width, height } = Dimensions.get('window');

/** The design's dome: a circle far wider than the screen, cut by its top edge. */
const DOME = width * 1.7;
/** figma: the dome's lower edge sits a little above the middle of the screen. */
const DOME_VISIBLE = height * 0.44;
/** Where the visible part of the dome starts, as a fraction of its height. */
const DOME_CUT = 1 - DOME_VISIBLE / DOME;


const SLIDES = [
  {
    title: msg('Effortless to Exchange'),
    body: msg('Select the assets you wish to sell and receive, enter the amount, and proceed with the exchange.'),
    preview: 'swap',
  },
  {
    title: msg('Send and receive in seconds'),
    body: msg('Scan a code or paste an address. You see the real network fee before anything is signed.'),
    preview: 'send',
  },
  {
    title: msg('Your keys stay with you'),
    body: msg('Twelve words, generated on this phone, encrypted with your passcode. No account and no server.'),
    preview: 'keys',
  },
] as const;

/**
 * figma 249:466 ("continue screen") and 249:2560 ("animated container").
 *
 * The brand on its gradient dome with a pulsing continue button, then three
 * slides on what the wallet does, then the welcome screen. Shown only while
 * there is no wallet on the device.
 *
 * The design's slides show a photographed phone. The artwork is not reachable
 * from here, so the phone is drawn: a frame with the screen's essentials in
 * it, built from the same components the real screens use.
 */
export default function Intro() {
  const [slide, setSlide] = useState<number | null>(null);

  const finish = () => router.replace('/(onboarding)/welcome');

  return (
    <View style={styles.root}>
      <Dome />

      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        {slide === null ? (
          <>
            <Pop style={styles.brand}>
              <NinjaWordmark width={230} />
            </Pop>

            <Rise delay={250} style={styles.continueBlock}>
              <Text style={styles.continueLabel}>{t('CONTINUE')}</Text>
              <ContinueButton onPress={() => setSlide(0)} />
            </Rise>
          </>
        ) : (
          <Slide
            key={slide}
            index={slide}
            onNext={() => (slide + 1 < SLIDES.length ? setSlide(slide + 1) : finish())}
            onSkip={finish}
          />
        )}
      </SafeAreaView>
    </View>
  );
}

function Dome() {
  return (
    <View style={styles.domeWrap} pointerEvents="none">
      <LinearGradient
        colors={colors.gradientHero}
        // Only the part below DOME_CUT is on screen, so that is where the
        // gradient runs: violet at the top edge to orange at the rim.
        locations={[DOME_CUT, DOME_CUT + (1 - DOME_CUT) * 0.55, 1]}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={styles.dome}
      />
      <View style={styles.domeRing} />
    </View>
  );
}

/** figma: a white disc with chevrons inside two translucent rings, breathing. */
function ContinueButton({ onPress }: { onPress: () => void }) {
  const breath = useLoop(2400);
  const scale = breath.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.12, 1] });
  const fade = breath.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.35, 0.15, 0.35] });

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={t('Continue')}
      onPress={onPress}
      pressedScale={0.92}
      style={styles.continueButton}
    >
      <Animated.View style={[styles.outerRing, { opacity: fade, transform: [{ scale }] }]} />
      <View style={styles.innerRing} />
      <View style={styles.disc}>
        <Ionicons name="chevron-forward" size={18} color={colors.textInverse} />
        <Ionicons
          name="chevron-forward"
          size={18}
          color={colors.textInverse}
          style={styles.secondChevron}
        />
      </View>
    </PressableScale>
  );
}

function Slide({
  index,
  onNext,
  onSkip,
}: {
  index: number;
  onNext: () => void;
  onSkip: () => void;
}) {
  const slide = SLIDES[index] ?? SLIDES[0];
  const last = index === SLIDES.length - 1;

  return (
    <View style={styles.slide}>
      <Pressable accessibilityRole="button" onPress={onSkip} hitSlop={12} style={styles.skip}>
        <Text style={styles.skipText}>{t('Skip')}</Text>
      </Pressable>

      <Rise style={styles.phoneWrap} distance={30}>
        <Phone preview={slide.preview} />
      </Rise>

      <Rise delay={120} style={styles.copy}>
        <Text style={styles.title}>{t(slide.title)}</Text>
        <Text style={styles.body}>{t(slide.body)}</Text>
      </Rise>

      <View style={styles.dots}>
        {SLIDES.map((entry, dot) => (
          <View key={entry.title} style={[styles.dot, dot === index && styles.dotActive]} />
        ))}
      </View>

      <Pressable accessibilityRole="button" onPress={onNext} hitSlop={12}>
        <Text style={styles.next}>{last ? t('Get started') : t('Continue')}</Text>
      </Pressable>
    </View>
  );
}

/**
 * The app's own screens in a phone, as in the design. Rendered from the real
 * screens (see assets/intro/README.md), not drawn: what the slides show is
 * what the app looks like.
 */
const PHONE_IMAGES = {
  swap: require('../../assets/intro/phone-swap.png'),
  send: require('../../assets/intro/phone-send.png'),
  keys: require('../../assets/intro/phone-keys.png'),
} as const;

function Phone({ preview }: { preview: (typeof SLIDES)[number]['preview'] }) {
  return (
    <Image
      source={PHONE_IMAGES[preview]}
      style={styles.phoneImage}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  safe: { flex: 1, paddingHorizontal: layout.screenPadding },
  domeWrap: {
    position: 'absolute',
    top: DOME_VISIBLE - DOME,
    left: (width - DOME) / 2,
    width: DOME,
    height: DOME,
  },
  dome: { width: DOME, height: DOME, borderRadius: DOME / 2 },
  domeRing: {
    position: 'absolute',
    top: 18,
    left: 18,
    width: DOME - 36,
    height: DOME - 36,
    borderRadius: (DOME - 36) / 2,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  brand: { marginTop: DOME_VISIBLE * 0.3, alignItems: 'center' },
  continueBlock: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.lg,
    paddingBottom: spacing.xxxl * 2,
  },
  continueLabel: { ...typography.caption, color: colors.text, letterSpacing: 4 },
  continueButton: { width: 110, height: 110, alignItems: 'center', justifyContent: 'center' },
  outerRing: {
    position: 'absolute',
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: colors.text,
  },
  innerRing: {
    position: 'absolute',
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  disc: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.text,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondChevron: { marginLeft: -10 },
  slide: { flex: 1, alignItems: 'center' },
  skip: { alignSelf: 'flex-end', paddingVertical: spacing.md },
  // The phone is centred in whatever height the copy leaves, so the screen
  // is balanced top to bottom instead of leaving a gap above the button.
  skipText: { ...typography.bodySmall, color: colors.text },
  phoneWrap: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  phoneImage: { width: '100%', height: '100%' },
  // Room for a two-line title on every slide, so the phone above does not
  // jump when one title wraps and the next does not.
  copy: { alignItems: 'center', gap: spacing.md, marginTop: spacing.lg, minHeight: 132 },
  title: { ...typography.headline, color: colors.text, textAlign: 'center' },
  body: { ...typography.bodySmall, color: colors.textMuted, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl, marginBottom: spacing.lg },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.border },
  dotActive: { width: 22, backgroundColor: colors.text },
  next: {
    ...typography.title,
    color: colors.gradient[1],
    marginBottom: spacing.xxl,
  },
});
