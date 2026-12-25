import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { Card, ScreenBackground, ScreenHeader } from '@/components';
import {
  PRIVACY_LINKS,
  PRIVACY_SECTIONS,
  PRIVACY_SERVICES,
  PRIVACY_SUMMARY,
  PRIVACY_UPDATED,
  type PrivacyService,
} from '@/legal/privacy';
import { colors, spacing, typography } from '@/theme';
import { t } from '@/i18n';

/** The privacy policy, as required for the App Store and reachable from Settings. */
export default function Privacy() {
  return (
    <ScreenBackground>
      <ScreenHeader title={t('Privacy')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
        <Card style={styles.notice}>
          <Ionicons name="shield-checkmark-outline" size={20} color={colors.positive} />
          <Text style={styles.noticeText}>{t(PRIVACY_SUMMARY)}</Text>
        </Card>

        {PRIVACY_SECTIONS.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={styles.sectionTitle}>{t(section.title)}</Text>
            <Text style={styles.sectionBody}>{t(section.body)}</Text>
          </View>
        ))}

        <ServiceList title={t('Services the app contacts')} services={PRIVACY_SERVICES} />
        <ServiceList title={t('Services that open in your browser')} services={PRIVACY_LINKS} />

        <Text style={styles.footer}>{t('Last updated {PRIVACY_UPDATED}.', { PRIVACY_UPDATED: t(PRIVACY_UPDATED) })}</Text>
      </ScrollView>
    </ScreenBackground>
  );
}

function ServiceList({ title, services }: { title: string; services: PrivacyService[] }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Card style={styles.services}>
        {services.map((service) => (
          <View key={service.host} style={styles.service}>
            <Text style={styles.serviceName}>
              {t(service.name)} <Text style={styles.serviceHost}>· {service.host}</Text>
            </Text>
            <Text style={styles.sectionBody}>{t(service.purpose)}</Text>
          </View>
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.xl, paddingBottom: spacing.xxxl },
  notice: { flexDirection: 'row', gap: spacing.md, padding: spacing.lg },
  noticeText: { ...typography.bodySmall, flex: 1, color: colors.text },
  section: { gap: spacing.sm },
  sectionTitle: { ...typography.body, color: colors.text },
  sectionBody: { ...typography.bodySmall, color: colors.textMuted },
  services: { gap: spacing.lg, padding: spacing.lg },
  service: { gap: 2 },
  serviceName: { ...typography.bodySmall, color: colors.text },
  serviceHost: { color: colors.textMuted },
  footer: { ...typography.caption, color: colors.textMuted },
});
