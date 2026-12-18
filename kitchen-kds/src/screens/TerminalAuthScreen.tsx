import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { KdsApiError, kdsApiClient } from '../api/kdsClient';
import { useKdsAuthStore } from '../state/authStore';
import { KDS_ERGONOMICS, type KdsColorPalette } from '../theme/kdsTokens';

export function TerminalAuthScreen({ palette }: { palette: KdsColorPalette }) {
  const setTerminalSession = useKdsAuthStore((s) => s.setTerminalSession);
  const [phone, setPhone] = useState(
    typeof __DEV__ !== 'undefined' && __DEV__ ? '+919900000001' : '',
  );
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleRequestOtp = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await kdsApiClient.requestOtp(phone.trim());
      setChallengeId(res.challengeId);
      if (res.devOtpPreview) {
        setOtp(res.devOtpPreview);
        setHint(`Sandbox OTP ready: ${res.devOtpPreview}`);
      }
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'Unable to reach API.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!challengeId || otp.trim().length !== 6) {
      setError('Enter 6-digit OTP.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const session = await kdsApiClient.verifyOtp(challengeId, phone.trim(), otp.trim());
      setTerminalSession({
        user: session.user,
        accessToken: session.tokens.accessToken,
        refreshToken: session.tokens.refreshToken,
      });
    } catch (err) {
      setError(err instanceof KdsApiError ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.bg.canvas }]}>
      <View
        style={[
          styles.card,
          { backgroundColor: palette.bg.surface, borderColor: palette.border.strong },
        ]}
      >
        <Text style={[styles.brand, { color: palette.action.primaryBg }]}>
          KITCHENROOF OPS • KDS TABLET & MANAGER CONSOLE
        </Text>
        <Text style={[styles.title, { color: palette.text.primary }]}>
          Enroll Kitchen Terminal
        </Text>
        <Text style={{ color: palette.text.secondary, fontSize: 14 }}>
          Sign in once with your assigned kitchen pod operator number, then switch shifts via 4-digit Staff PIN.
        </Text>

        <TextInput
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="+91 99000 00001"
          placeholderTextColor={palette.text.tertiary}
          style={[
            styles.input,
            { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
          ]}
        />

        {challengeId ? (
          <TextInput
            value={otp}
            onChangeText={setOtp}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit OTP"
            placeholderTextColor={palette.text.tertiary}
            style={[
              styles.input,
              { color: palette.text.primary, backgroundColor: palette.bg.canvas, borderColor: palette.border.strong },
            ]}
          />
        ) : null}

        {hint ? <Text style={{ color: palette.sla.greenText, fontWeight: '700' }}>{hint}</Text> : null}
        {error ? <Text style={{ color: palette.sla.redText, fontWeight: '700' }}>{error}</Text> : null}

        <Pressable
          disabled={busy}
          accessibilityRole="button"
          onPress={() => void (challengeId ? handleVerifyOtp() : handleRequestOtp())}
          style={[styles.primaryBtn, { backgroundColor: palette.action.primaryBg }]}
        >
          <Text style={{ color: '#FFF', fontSize: 16, fontWeight: '900' }}>
            {challengeId ? 'VERIFY & LAUNCH KDS BOARD' : 'SEND OPERATOR OTP'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 460, borderRadius: 16, borderWidth: 1.5, padding: 24, gap: 14 },
  brand: { fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  title: { fontSize: 24, fontWeight: '900' },
  input: { minHeight: 54, borderWidth: 1, borderRadius: 10, paddingHorizontal: 14, fontSize: 17, fontWeight: '700' },
  primaryBtn: { minHeight: KDS_ERGONOMICS.touchPrimaryHeight, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
});
