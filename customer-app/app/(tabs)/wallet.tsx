import { Ionicons } from '@expo/vector-icons';
import {
  type WalletLedgerEntry,
  formatIndianPhoneDisplay,
  formatInrPaise,
} from '@kitchenroof/shared-contracts';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useUpdatePreferencesMutation, useWalletQuery } from '../../src/api/hooks';
import { EmptyState } from '../../src/components/common/EmptyState';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { useAuthStore } from '../../src/state/authStore';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY, type ThemePreference } from '../../src/theme/tokens';

export default function WalletScreen() {
  const router = useRouter();
  const { palette, preference, setPreference } = useTheme();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const walletQuery = useWalletQuery();
  const updatePrefs = useUpdatePreferencesMutation();

  const renderHeader = () => (
    <View style={styles.headerBlock}>
      <Text style={[TYPOGRAPHY.h1, { color: palette.text.primary }]}>
        Kitchen Wallet & Settings
      </Text>

      {user ? (
        <>
          <View style={[styles.balanceCard, { backgroundColor: palette.bg.surfaceInverse }]}>
            <Text style={[TYPOGRAPHY.micro, { color: palette.cartBar.ctaBg }]}>
              CROSS-BRAND WALLET • EARN ON ANY BRAND, SPEND ON ANY BRAND
            </Text>
            <Text
              style={[
                TYPOGRAPHY.display,
                { color: '#FFFFFF', marginTop: 4, fontVariant: ['tabular-nums'] },
              ]}
            >
              {formatInrPaise(walletQuery.data?.totalBalancePaise ?? 0, { forceDecimals: true })}
            </Text>

            <View style={styles.bucketRow}>
              <View style={styles.bucketChip}>
                <Text style={[TYPOGRAPHY.micro, { color: '#D4D4D8' }]}>REFUND CREDITS (100%)</Text>
                <Text
                  style={[
                    TYPOGRAPHY.h3,
                    { color: '#FFFFFF', fontVariant: ['tabular-nums'] },
                  ]}
                >
                  {formatInrPaise(walletQuery.data?.refundCreditBalancePaise ?? 0)}
                </Text>
              </View>
              <View style={styles.bucketChip}>
                <Text style={[TYPOGRAPHY.micro, { color: '#D4D4D8' }]}>LOYALTY COINS (25%)</Text>
                <Text
                  style={[
                    TYPOGRAPHY.h3,
                    { color: palette.cartBar.ctaBg, fontVariant: ['tabular-nums'] },
                  ]}
                >
                  {formatInrPaise(walletQuery.data?.loyaltyCoinBalancePaise ?? 0)}
                </Text>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.card,
              { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
            ]}
          >
            <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
              ACCOUNT ({formatIndianPhoneDisplay(user.phoneE164)})
            </Text>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
                  Push Order Milestones
                </Text>
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  FCM/APNs live cooking, seal & OTP alerts
                </Text>
              </View>
              <Switch
                accessibilityLabel="Push order alerts"
                value={user.pushOptIn}
                onValueChange={(next) => void updatePrefs.mutate({ pushOptIn: next })}
                trackColor={{ true: palette.brand.platformPrimary, false: palette.border.control }}
              />
            </View>

            <View style={styles.toggleRow}>
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
                  WhatsApp Alerts (DPDP Opt-in)
                </Text>
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  Receive seal badge & delivery OTP on WhatsApp
                </Text>
              </View>
              <Switch
                accessibilityLabel="WhatsApp order alerts opt-in"
                value={user.whatsappOptIn}
                onValueChange={(next) => void updatePrefs.mutate({ whatsappOptIn: next })}
                trackColor={{ true: palette.brand.platformPrimary, false: palette.border.control }}
              />
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Manage saved addresses"
              onPress={() => router.push('/addresses')}
              style={[styles.linkRow, { borderTopColor: palette.border.subtle }]}
            >
              <Ionicons name="location-outline" size={18} color={palette.text.primary} />
              <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, flex: 1, fontWeight: '600' }]}>
                Saved Addresses (Home / Work / Hostel)
              </Text>
              <Ionicons name="chevron-forward" size={18} color={palette.text.tertiary} />
            </Pressable>
          </View>
        </>
      ) : (
        <EmptyState
          icon="wallet-outline"
          title="Sign in to access Kitchen Wallet"
          description="Earn 5% Kitchen Coins across every brand and redeem them seamlessly at checkout."
          actionLabel="Sign in with +91 OTP"
          onAction={() => router.push('/auth/otp?redirectTo=/(tabs)/wallet')}
        />
      )}

      {/* Appearance Switcher (Works for Guests & Logged-in users) */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
        ]}
      >
        <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>APPEARANCE THEME</Text>
        <View style={styles.themeRow}>
          {(['system', 'light', 'dark'] as ThemePreference[]).map((opt) => {
            const active = preference === opt;
            return (
              <Pressable
                key={opt}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setPreference(opt)}
                style={[
                  styles.themeChip,
                  {
                    backgroundColor: active
                      ? palette.brand.platformPrimary
                      : palette.bg.surfaceSubtle,
                    borderColor: active ? palette.brand.platformPrimary : palette.border.control,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    {
                      color: active ? palette.brand.platformPrimaryText : palette.text.primary,
                      fontWeight: '700',
                    },
                  ]}
                >
                  {opt.charAt(0).toUpperCase() + opt.slice(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {user ? (
        <View style={styles.ledgerHeader}>
          <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>Wallet Ledger</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={() => void logout(true)}
          >
            <Text style={[TYPOGRAPHY.bodySm, { color: palette.status.errorText, fontWeight: '700' }]}>
              Sign Out
            </Text>
          </Pressable>
        </View>
      ) : null}

      {walletQuery.isError ? (
        <ErrorBanner
          message="Could not refresh wallet ledger."
          onRetry={() => void walletQuery.refetch()}
        />
      ) : null}
    </View>
  );

  const entries = user ? (walletQuery.data?.entries ?? []) : [];

  return (
    <SafeAreaView edges={['top']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <FlashList<WalletLedgerEntry>
        data={entries}
        keyExtractor={(e) => e.id}
        getItemType={() => 'wallet_entry'}
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={renderHeader}
        ListEmptyComponent={
          user && !walletQuery.isLoading ? (
            <EmptyState
              icon="sparkles-outline"
              title="No wallet activity yet"
              description="Complete an order to earn 5% cashback in Kitchen Coins."
            />
          ) : null
        }
        renderItem={({ item }) => {
          const isPositive = item.deltaPaise >= 0;
          return (
            <View
              style={[
                styles.entryRow,
                { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '600' }]}>
                  {item.description}
                </Text>
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.tertiary }]}>
                  {item.bucket === 'REFUND_CREDIT' ? 'Refund Credit' : 'Loyalty Coins'} •{' '}
                  {new Date(item.createdAt).toLocaleDateString('en-IN')}
                </Text>
              </View>
              <Text
                style={[
                  TYPOGRAPHY.h3,
                  {
                    color: isPositive ? palette.status.successText : palette.text.primary,
                    fontVariant: ['tabular-nums'],
                  },
                ]}
              >
                {formatInrPaise(item.deltaPaise, { includeSign: true })}
              </Text>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  listContent: {
    paddingHorizontal: SPACING[4],
    paddingBottom: 112,
  },
  headerBlock: {
    paddingTop: SPACING[2],
    gap: SPACING[3],
    marginBottom: SPACING[2],
  },
  balanceCard: {
    borderRadius: RADII.lg,
    padding: SPACING[4],
  },
  bucketRow: {
    flexDirection: 'row',
    gap: SPACING[3],
    marginTop: SPACING[3],
  },
  bucketChip: {
    flex: 1,
    padding: SPACING[2],
    borderRadius: RADII.md,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[3],
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    borderTopWidth: 1,
    paddingTop: SPACING[3],
    minHeight: 44,
  },
  themeRow: {
    flexDirection: 'row',
    gap: SPACING[2],
  },
  themeChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ledgerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING[1],
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    padding: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1,
    marginBottom: SPACING[2],
  },
});
