import React, { useState } from 'react';
import { Animated, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CoinIcon, NinjaWordmark } from '@/components';
import { Pop, PressableScale, Rise, useLoop } from '@/motion';
import { colors, layout, radius, spacing, typography } from '@/theme';

const { width, height } = Dimensions.get('window');

/** The design's dome: a circle far wider than the screen, cut by its top edge. */
const DOME = width * 1.7;
/** figma: the dome's lower edge sits a little above the middle of the screen. */
const DOME_VISIBLE = height * 0.44;
/** Where the visible part of the dome starts, as a fraction of its height. */
const DOME_CUT = 1 - DOME_VISIBLE / DOME;

/**
 * figma 249:2560: the phone takes a little over half the screen's height and
 * has a real phone's proportions. Sized from both dimensions so it neither
 * crowds the copy on a short screen nor shrinks on a tall one.
 */
const PHONE_RATIO = 0.5;
const PHONE_WIDTH = Math.min(width * 0.7, height * 0.6 * PHONE_RATIO);

const SLIDES = [
  {
    title: 'Effortless to Exchange',
    body: 'Select the assets you wish to sell and receive, enter the amount, and proceed with the exchange.',
    preview: 'swap',
  },
  {
    title: 'Send and receive in seconds',
    body: 'Scan a code or paste an address. You see the real network fee before anything is signed.',
    preview: 'send',
  },
  {
    title: 'Your keys stay with you',
    body: 'Twelve words, generated on this phone, encrypted with your passcode. No account and no server.',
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
              <Text style={styles.continueLabel}>CONTINUE</Text>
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
      accessibilityLabel="Continue"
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
        <Text style={styles.skipText}>Skip</Text>
      </Pressable>

      <Rise style={styles.phoneWrap} distance={30}>
        <Phone preview={slide.preview} />
      </Rise>

      <Rise delay={120} style={styles.copy}>
        <Text style={styles.title}>{slide.title}</Text>
        <Text style={styles.body}>{slide.body}</Text>
      </Rise>

      <View style={styles.dots}>
        {SLIDES.map((entry, dot) => (
          <View key={entry.title} style={[styles.dot, dot === index && styles.dotActive]} />
        ))}
      </View>

      <Pressable accessibilityRole="button" onPress={onNext} hitSlop={12}>
        <Text style={styles.next}>{last ? 'Get started' : 'Continue'}</Text>
      </Pressable>
    </View>
  );
}

/** A drawn phone showing the essentials of one screen. */
function Phone({ preview }: { preview: (typeof SLIDES)[number]['preview'] }) {
  const header = preview === 'swap' ? 'SWAP' : preview === 'send' ? 'SEND' : 'BACKUP';
  return (
    <View style={styles.phone}>
      <View style={styles.notch} />
      <View style={styles.phoneHeader}>
        <Ionicons name="arrow-back" size={14} color={colors.text} />
        <Text style={styles.phoneHeaderText}>{header}</Text>
      </View>
      <View style={styles.phoneScreen}>
        {preview === 'swap' ? (
          <>
            <View style={styles.phoneBadge}>
              <Ionicons name="swap-horizontal" size={22} color={colors.gradient[1]} />
            </View>
            <Text style={styles.phoneTitle}>Swap</Text>
            <MiniCard label="From" symbol="BTC" />
            <LinearGradient colors={colors.gradient} style={styles.miniFlip}>
              <Ionicons name="swap-vertical" size={16} color={colors.text} />
            </LinearGradient>
            <MiniCard label="To" symbol="ETH" />
            <LinearGradient
              colors={colors.gradient}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.miniButton}
            >
              <Text style={styles.miniButtonText}>Swap</Text>
            </LinearGradient>
          </>
        ) : preview === 'send' ? (
          <>
            <CoinIcon symbol="ETH" size={56} />
            <Text style={styles.phoneTitle}>Send</Text>
            <View style={styles.miniField}>
              <Ionicons name="qr-code-outline" size={14} color={colors.textMuted} />
              <Text style={styles.miniFieldText}>0x6Fac…b9C0</Text>
            </View>
            <View style={styles.miniField}>
              <Ionicons name="flash-outline" size={14} color={colors.textMuted} />
              <Text style={styles.miniFieldText}>Network fee shown first</Text>
            </View>
            <LinearGradient
              colors={colors.gradient}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.miniButton}
            >
              <Text style={styles.miniButtonText}>Review</Text>
            </LinearGradient>
          </>
        ) : (
          <>
            <View style={styles.phoneBadge}>
              <Ionicons name="lock-closed" size={22} color={colors.gradient[1]} />
            </View>
            <Text style={styles.phoneTitle}>Recovery phrase</Text>
            <View style={styles.miniGrid}>
              {Array.from({ length: 12 }, (_, word) => (
                <View key={word} style={styles.miniWord}>
                  <Text style={styles.miniWordText}>{word + 1} ••••</Text>
                </View>
              ))}
            </View>
            <LinearGradient
              colors={colors.gradient}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.miniButton}
            >
              <Text style={styles.miniButtonText}>I wrote it down</Text>
            </LinearGradient>
          </>
        )}
      </View>
      <View style={styles.homeBar} />
    </View>
  );
}

function MiniCard({ label, symbol }: { label: string; symbol: string }) {
  return (
    <View style={styles.miniCard}>
      <Text style={styles.miniLabel}>{label}</Text>
      <View style={styles.miniCoin}>
        <CoinIcon symbol={symbol} size={18} />
        <Text style={styles.miniCoinText}>{symbol}</Text>
      </View>
    </View>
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
  phone: {
    width: PHONE_WIDTH,
    aspectRatio: PHONE_RATIO,
    borderRadius: PHONE_WIDTH * 0.16,
    borderWidth: 6,
    borderColor: '#2A2A2E',
    backgroundColor: '#140B1C',
    overflow: 'hidden',
    alignItems: 'center',
  },
  notch: {
    width: 74,
    height: 20,
    marginTop: 8,
    borderRadius: 10,
    backgroundColor: '#000000',
  },
  phoneHeader: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  phoneHeaderText: { ...typography.caption, fontSize: 10, color: colors.text, letterSpacing: 1 },
  phoneScreen: {
    flex: 1,
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'space-evenly',
    paddingHorizontal: spacing.md,
  },
  phoneBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surfacePressed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneTitle: { ...typography.title, color: colors.text },
  homeBar: {
    width: 90,
    height: 4,
    borderRadius: 2,
    marginBottom: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.6)',
  },
  miniCard: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
  },
  miniLabel: { ...typography.caption, color: colors.textMuted },
  miniCoin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surfacePressed,
  },
  miniCoinText: { ...typography.caption, color: colors.text },
  miniFlip: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniButton: {
    alignSelf: 'stretch',
    height: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniButtonText: { ...typography.caption, color: colors.text },
  miniField: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: spacing.sm,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  miniFieldText: { ...typography.caption, fontSize: 11, color: colors.textMuted },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  miniWord: {
    width: '30%',
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: colors.surface,
    alignItems: 'center',
  },
  miniWordText: { ...typography.caption, fontSize: 10, color: colors.textMuted },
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
