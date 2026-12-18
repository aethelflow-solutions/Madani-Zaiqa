import { Ionicons } from '@expo/vector-icons';
import { normalizeIndianPhone } from '@kitchenroof/shared-contracts';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiError } from '../../src/api/client';
import { useRequestOtpMutation, useVerifyOtpMutation } from '../../src/api/hooks';
import { ErrorBanner } from '../../src/components/common/ErrorBanner';
import { useTheme } from '../../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../../src/theme/tokens';

export default function OtpAuthScreen() {
  const router = useRouter();
  const { redirectTo } = useLocalSearchParams<{ redirectTo?: string }>();
  const { palette } = useTheme();

  const requestOtp = useRequestOtpMutation();
  const verifyOtp = useVerifyOtpMutation();

  const [phoneInput, setPhoneInput] = useState('9876543210');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [devPreview, setDevPreview] = useState<string | null>(null);
  const [otpInput, setOtpInput] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const handleSendOtp = async () => {
    const normalized = normalizeIndianPhone(phoneInput);
    if (!normalized) {
      setErrorMsg('Enter a valid 10-digit Indian +91 mobile number starting with 6–9.');
      return;
    }
    setErrorMsg(null);
    try {
      const res = await requestOtp.mutateAsync({ phone: normalized });
      setChallengeId(res.challengeId);
      setCooldownSec(res.resendAfterSeconds);
      if (res.devOtpPreview) {
        setDevPreview(res.devOtpPreview);
        setOtpInput(res.devOtpPreview);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.retryAfterSeconds) {
          setCooldownSec(err.retryAfterSeconds);
        }
      } else {
        setErrorMsg('Unable to send OTP right now.');
      }
    }
  };

  const handleVerifyOtp = async () => {
    if (!challengeId) return;
    if (!/^\d{6}$/.test(otpInput.trim())) {
      setErrorMsg('Enter the 6-digit OTP.');
      return;
    }
    setErrorMsg(null);
    try {
      await verifyOtp.mutateAsync({
        challengeId,
        phone: phoneInput,
        otp: otpInput.trim(),
        deviceInfo: `${Platform.OS}-customer-app`,
      });
      if (redirectTo && redirectTo.startsWith('/')) {
        router.replace(redirectTo as never);
      } else {
        router.back();
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        if (err.retryAfterSeconds) {
          setCooldownSec(err.retryAfterSeconds);
        }
      } else {
        setErrorMsg('OTP verification failed.');
      }
    }
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.container}
      >
        <View style={styles.topRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close sign in"
            onPress={() => router.back()}
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={24} color={palette.text.primary} />
          </Pressable>
        </View>

        <View style={styles.body}>
          <Text style={[TYPOGRAPHY.display, { color: palette.text.primary }]}>
            Sign in to KitchenRoof
          </Text>
          <Text style={[TYPOGRAPHY.body, { color: palette.text.secondary }]}>
            Earn 5% Kitchen Coins across every virtual brand and track your sealed bag live.
          </Text>

          {errorMsg ? <ErrorBanner message={errorMsg} /> : null}

          <View style={styles.fieldBlock}>
            <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, fontWeight: '700' }]}>
              INDIAN MOBILE NUMBER
            </Text>
            <View
              style={[
                styles.phoneRow,
                { backgroundColor: palette.bg.surface, borderColor: palette.border.control },
              ]}
            >
              <Text style={[TYPOGRAPHY.h3, { color: palette.text.primary }]}>+91</Text>
              <TextInput
                value={phoneInput}
                onChangeText={setPhoneInput}
                keyboardType="phone-pad"
                maxLength={14}
                editable={!challengeId}
                placeholder="9876543210"
                placeholderTextColor={palette.text.tertiary}
                accessibilityLabel="10-digit Indian mobile number"
                style={[styles.phoneInput, { color: palette.text.primary }]}
              />
              {challengeId ? (
                <Pressable onPress={() => { setChallengeId(null); setOtpInput(''); }}>
                  <Text style={[TYPOGRAPHY.caption, { color: palette.brand.platformPrimary, fontWeight: '700' }]}>
                    Edit
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          {!challengeId ? (
            <Pressable
              accessibilityRole="button"
              disabled={requestOtp.isPending || cooldownSec > 0}
              onPress={() => void handleSendOtp()}
              style={[styles.cta, { backgroundColor: palette.brand.platformPrimary }]}
            >
              <Text style={[TYPOGRAPHY.bodyLg, { color: palette.brand.platformPrimaryText, fontWeight: '800' }]}>
                {requestOtp.isPending
                  ? 'Sending OTP...'
                  : cooldownSec > 0
                    ? `Wait ${cooldownSec}s`
                    : 'Send 6-Digit OTP'}
              </Text>
            </Pressable>
          ) : (
            <View style={styles.fieldBlock}>
              {devPreview ? (
                <View style={[styles.devBanner, { backgroundColor: palette.status.infoBg }]}>
                  <Ionicons name="information-circle" size={16} color={palette.status.infoText} />
                  <Text style={[TYPOGRAPHY.caption, { color: palette.status.infoText, fontWeight: '700' }]}>
                    Sandbox OTP Preview: {devPreview}
                  </Text>
                </View>
              ) : null}

              <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary, fontWeight: '700' }]}>
                ENTER 6-DIGIT OTP
              </Text>
              <TextInput
                value={otpInput}
                onChangeText={setOtpInput}
                keyboardType="number-pad"
                maxLength={6}
                textContentType="oneTimeCode"
                autoComplete="sms-otp"
                placeholder="123456"
                placeholderTextColor={palette.text.tertiary}
                accessibilityLabel="6-digit OTP input"
                style={[
                  styles.otpInput,
                  {
                    backgroundColor: palette.bg.surface,
                    borderColor: palette.border.control,
                    color: palette.text.primary,
                  },
                ]}
              />

              <Pressable
                accessibilityRole="button"
                disabled={verifyOtp.isPending}
                onPress={() => void handleVerifyOtp()}
                style={[styles.cta, { backgroundColor: palette.brand.platformPrimary }]}
              >
                <Text style={[TYPOGRAPHY.bodyLg, { color: palette.brand.platformPrimaryText, fontWeight: '800' }]}>
                  {verifyOtp.isPending ? 'Verifying...' : 'Verify & Continue'}
                </Text>
              </Pressable>

              <Pressable
                disabled={cooldownSec > 0 || requestOtp.isPending}
                onPress={() => void handleSendOtp()}
                style={{ alignSelf: 'center', marginTop: SPACING[2] }}
              >
                <Text
                  style={[
                    TYPOGRAPHY.bodySm,
                    {
                      color:
                        cooldownSec > 0 ? palette.text.tertiary : palette.brand.platformPrimary,
                      fontWeight: '700',
                    },
                  ]}
                >
                  {cooldownSec > 0 ? `Resend OTP in ${cooldownSec}s` : 'Resend OTP'}
                </Text>
              </Pressable>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  container: { flex: 1, padding: SPACING[4] },
  topRow: { alignItems: 'flex-end' },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    gap: SPACING[4],
    marginTop: SPACING[2],
  },
  fieldBlock: { gap: SPACING[2] },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    minHeight: 52,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.md,
    borderWidth: 1.5,
  },
  phoneInput: {
    flex: 1,
    ...TYPOGRAPHY.h3,
    fontVariant: ['tabular-nums'],
  },
  devBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: SPACING[2],
    borderRadius: RADII.sm,
  },
  otpInput: {
    minHeight: 54,
    paddingHorizontal: SPACING[4],
    borderRadius: RADII.md,
    borderWidth: 1.5,
    ...TYPOGRAPHY.monoOtp,
    textAlign: 'center',
  },
  cta: {
    minHeight: 52,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING[1],
  },
});
