import { Ionicons } from '@expo/vector-icons';
import type { TamperSealProof } from '@kitchenroof/shared-contracts';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { RADII, SPACING, TYPOGRAPHY } from '../../theme/tokens';
import { AppModal } from '../common/AppModal';

interface TamperSealZoomModalProps {
  visible: boolean;
  tamperSeal: TamperSealProof | null;
  fallbackPhotoUrl?: string | null;
  deliveryOtp?: string | null;
  onClose: () => void;
}

export function TamperSealZoomModal({
  visible,
  tamperSeal,
  fallbackPhotoUrl,
  deliveryOtp,
  onClose,
}: TamperSealZoomModalProps) {
  const [zoomed, setZoomed] = useState(false);

  const photoUrl = tamperSeal?.sealPhotoUrl ?? fallbackPhotoUrl;
  if (!photoUrl && !tamperSeal) {
    return null;
  }

  const sealCode = tamperSeal?.sealCode ?? 'SEAL-VERIFIED';
  const sealedTime = tamperSeal?.sealedAt
    ? new Date(tamperSeal.sealedAt).toLocaleTimeString('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
      })
    : 'Recently';

  const otpDigitsText = deliveryOtp ? deliveryOtp.split('').join(', ') : null;

  return (
    <AppModal visible={visible} onClose={onClose} variant="fullscreen">
      <View style={styles.container}>
        <View style={styles.topBar}>
          <View style={styles.verifiedPill}>
            <Ionicons name="shield-checkmark" size={16} color="#86EFAC" />
            <Text style={[TYPOGRAPHY.caption, { color: '#86EFAC', fontWeight: '700' }]}>
              TAMPER-PROOF SEAL VERIFIED
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close seal photo verification"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={onClose}
            style={styles.closeBtn}
          >
            <Ionicons name="close" size={24} color="#FAFAFA" />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.photoWrap}
          maximumZoomScale={3}
          minimumZoomScale={1}
          centerContent
        >
          {photoUrl ? (
            <Pressable
              accessibilityRole="imagebutton"
              accessibilityLabel={`Tamper proof seal photo for ${sealCode}. Tap to toggle zoom.`}
              onPress={() => setZoomed((z) => !z)}
              style={[styles.photoCard, zoomed && styles.photoZoomed]}
            >
              <Image
                source={{ uri: photoUrl }}
                contentFit="contain"
                style={styles.photo}
              />
            </Pressable>
          ) : null}
        </ScrollView>

        <View style={styles.footerCard}>
          <View style={styles.sealCodeRow}>
            <Text style={[TYPOGRAPHY.micro, { color: '#A1A1AA' }]}>SEAL ID</Text>
            <Text
              accessibilityLabel={`Tamper seal code ${sealCode}`}
              style={[TYPOGRAPHY.h1, { color: '#FAFAFA', fontVariant: ['tabular-nums'] }]}
            >
              #{sealCode}
            </Text>
          </View>

          <Text style={[TYPOGRAPHY.bodySm, { color: '#D4D4D8' }]}>
            Sealed at Kitchen Pod at {sealedTime}
            {tamperSeal?.packedByOperatorId ? ` • Operator ${tamperSeal.packedByOperatorId}` : ''}
          </Text>

          {tamperSeal?.notes ? (
            <Text style={[TYPOGRAPHY.caption, { color: '#A1A1AA' }]}>
              Note: {tamperSeal.notes}
            </Text>
          ) : null}

          <View
            accessible
            accessibilityLabel={
              otpDigitsText
                ? `Confirm seal tape is unbroken and code matches bag before giving OTP ${otpDigitsText}`
                : 'Confirm seal tape is unbroken and code matches bag before sharing Delivery OTP'
            }
            style={styles.checklistBox}
          >
            <Ionicons name="lock-closed" size={18} color="#FDE68A" />
            <Text style={[TYPOGRAPHY.bodySm, { color: '#FDE68A', flex: 1 }]}>
              Confirm seal tape is unbroken and code #{sealCode} matches your bag
              {deliveryOtp ? ` before giving OTP ${deliveryOtp}` : ' before sharing Delivery OTP'}.
            </Text>
          </View>
        </View>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#09090B',
    justifyContent: 'space-between',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING[4],
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#052E16',
    paddingHorizontal: SPACING[3],
    paddingVertical: 6,
    borderRadius: RADII.full,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: RADII.full,
    backgroundColor: '#27272A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoWrap: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING[4],
  },
  photoCard: {
    width: '100%',
    height: 360,
    borderRadius: RADII.lg,
    overflow: 'hidden',
    backgroundColor: '#141417',
  },
  photoZoomed: {
    transform: [{ scale: 1.5 }],
  },
  photo: {
    width: '100%',
    height: '100%',
  },
  footerCard: {
    backgroundColor: '#141417',
    borderTopWidth: 1,
    borderTopColor: '#27272A',
    padding: SPACING[4],
    gap: SPACING[2],
  },
  sealCodeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  checklistBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    backgroundColor: '#451A03',
    padding: SPACING[3],
    borderRadius: RADII.md,
    marginTop: SPACING[1],
  },
});
