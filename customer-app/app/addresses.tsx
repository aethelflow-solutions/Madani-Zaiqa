import { Ionicons } from '@expo/vector-icons';
import type { AddressTag } from '@kitchenroof/shared-contracts';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  useAddressesQuery,
  useCreateAddressMutation,
  useDeleteAddressMutation,
  useUpdateAddressMutation,
} from '../src/api/hooks';
import { ErrorBanner } from '../src/components/common/ErrorBanner';
import { useCartStore } from '../src/state/cartStore';
import { useTheme } from '../src/theme/ThemeProvider';
import { RADII, SPACING, TYPOGRAPHY } from '../src/theme/tokens';

const KITCHEN_LAT = 12.9716;
const KITCHEN_LNG = 77.6412;

function calcDistanceKm(lat: number, lng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat - KITCHEN_LAT);
  const dLng = toRad(lng - KITCHEN_LNG);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(KITCHEN_LAT)) * Math.cos(toRad(lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 100) / 100;
}

export default function AddressesScreen() {
  const router = useRouter();
  const { palette } = useTheme();
  const selectedAddressId = useCartStore((s) => s.addressId);
  const setAddressId = useCartStore((s) => s.setAddressId);

  const addressesQuery = useAddressesQuery();
  const createAddress = useCreateAddressMutation();
  const updateAddress = useUpdateAddressMutation();
  const deleteAddress = useDeleteAddressMutation();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [tag, setTag] = useState<AddressTag>('HOSTEL');
  const [label, setLabel] = useState('');
  const [flatRoomFloor, setFlatRoomFloor] = useState('');
  const [buildingHostelName, setBuildingHostelName] = useState('');
  const [streetLandmark, setStreetLandmark] = useState('');
  const [pinCode, setPinCode] = useState('560038');
  const [contactless, setContactless] = useState('Leave with Security Guard');
  const [lat, setLat] = useState(12.9738);
  const [lng, setLng] = useState(77.6382);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewDistKm = useMemo(() => calcDistanceKm(lat, lng), [lat, lng]);
  const isPreviewServiceable = previewDistKm <= 7.0;

  const handleUseGps = async () => {
    setErrorMsg(null);
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      setErrorMsg('Location permission denied. Adjust the pin manually below.');
      return;
    }
    const loc = await Location.getCurrentPositionAsync({});
    setLat(Number(loc.coords.latitude.toFixed(5)));
    setLng(Number(loc.coords.longitude.toFixed(5)));
  };

  const handleSave = async () => {
    if (!flatRoomFloor.trim() || !buildingHostelName.trim() || !/^\d{6}$/.test(pinCode.trim())) {
      setErrorMsg('Enter flat/room, building/hostel name, and a valid 6-digit PIN code.');
      return;
    }
    if (!isPreviewServiceable) {
      setErrorMsg(`Location is ${previewDistKm.toFixed(1)} km away (outside 7 km delivery zone).`);
      return;
    }
    setErrorMsg(null);
    const payload = {
      tag,
      label: label.trim() || `${tag.charAt(0)}${tag.slice(1).toLowerCase()} Pin`,
      flatRoomFloor: flatRoomFloor.trim(),
      buildingHostelName: buildingHostelName.trim(),
      streetLandmark: streetLandmark.trim() || 'Indiranagar',
      pinCode: pinCode.trim(),
      city: 'Bengaluru',
      lat,
      lng,
      contactlessInstruction: contactless.trim() || null,
      isDefault: true,
    };
    if (editingId) {
      const updated = await updateAddress.mutateAsync({ id: editingId, body: payload });
      setAddressId(updated.address.id);
    } else {
      const res = await createAddress.mutateAsync(payload);
      setAddressId(res.address.id);
    }
    router.back();
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safe, { backgroundColor: palette.bg.canvas }]}>
      <View style={[styles.topBar, { borderBottomColor: palette.border.subtle }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close addresses"
          onPress={() => router.back()}
          style={styles.iconBtn}
        >
          <Ionicons name="close" size={24} color={palette.text.primary} />
        </Pressable>
        <Text style={[TYPOGRAPHY.h2, { color: palette.text.primary }]}>Delivery Addresses</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody}>
        {errorMsg ? <ErrorBanner message={errorMsg} /> : null}

        {(addressesQuery.data?.addresses ?? []).map((addr) => {
          const isSelected = addr.id === selectedAddressId || (!selectedAddressId && addr.isDefault);
          return (
            <Pressable
              key={addr.id}
              onPress={() => {
                setAddressId(addr.id);
                void updateAddress.mutateAsync({ id: addr.id, body: { isDefault: true } });
                router.back();
              }}
              style={[
                styles.addrCard,
                {
                  backgroundColor: palette.bg.surface,
                  borderColor: isSelected ? palette.brand.platformPrimary : palette.border.subtle,
                  borderWidth: isSelected ? 1.5 : 1,
                },
              ]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={[styles.tagPill, { backgroundColor: palette.status.infoBg }]}>
                    <Text style={[TYPOGRAPHY.micro, { color: palette.status.infoText }]}>
                      {addr.tag}
                    </Text>
                  </View>
                  <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.primary, fontWeight: '700' }]}>
                    {addr.label} • {addr.distanceKm.toFixed(1)} km
                  </Text>
                </View>
                <Text style={[TYPOGRAPHY.caption, { color: palette.text.secondary }]}>
                  {addr.flatRoomFloor}, {addr.buildingHostelName}, {addr.streetLandmark} {addr.pinCode}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${addr.label}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() => {
                    setEditingId(addr.id);
                    setTag(addr.tag);
                    setLabel(addr.label);
                    setFlatRoomFloor(addr.flatRoomFloor);
                    setBuildingHostelName(addr.buildingHostelName);
                    setStreetLandmark(addr.streetLandmark);
                    setPinCode(addr.pinCode);
                    setContactless(addr.contactlessInstruction ?? '');
                    setLat(addr.lat);
                    setLng(addr.lng);
                  }}
                >
                  <Ionicons name="create-outline" size={18} color={palette.brand.platformPrimary} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${addr.label}`}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  onPress={() => void deleteAddress.mutate(addr.id)}
                >
                  <Ionicons name="trash-outline" size={18} color={palette.status.errorText} />
                </Pressable>
              </View>
            </Pressable>
          );
        })}

        {/* Add & Pin New Address */}
        <View style={[styles.formCard, { backgroundColor: palette.bg.surface, borderColor: palette.border.subtle }]}>
          <Text style={[TYPOGRAPHY.micro, { color: palette.text.secondary }]}>
            {editingId ? 'EDIT PINNED ADDRESS (7 KM POD ZONE)' : 'PIN NEW ADDRESS (7 KM POD ZONE)'}
          </Text>

          <View style={[styles.pinMapCard, { backgroundColor: palette.bg.surfaceSubtle }]}>
            <View style={styles.pinTopRow}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.primary, fontWeight: '700' }]}>
                Pin: {lat.toFixed(4)}, {lng.toFixed(4)} ({previewDistKm.toFixed(2)} km)
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleUseGps()}
                style={[styles.gpsBtn, { backgroundColor: palette.brand.platformPrimary }]}
              >
                <Ionicons name="locate" size={14} color={palette.brand.platformPrimaryText} />
                <Text style={[TYPOGRAPHY.micro, { color: palette.brand.platformPrimaryText }]}>
                  Use GPS
                </Text>
              </Pressable>
            </View>
            <View style={styles.nudgeRow}>
              {[
                { label: 'North', dLat: 0.004, dLng: 0 },
                { label: 'South', dLat: -0.004, dLng: 0 },
                { label: 'East', dLat: 0, dLng: 0.004 },
                { label: 'West', dLat: 0, dLng: -0.004 },
              ].map((n) => (
                <Pressable
                  key={n.label}
                  onPress={() => {
                    setLat((v) => Number((v + n.dLat).toFixed(5)));
                    setLng((v) => Number((v + n.dLng).toFixed(5)));
                  }}
                  style={[styles.nudgeBtn, { borderColor: palette.border.control }]}
                >
                  <Text style={[TYPOGRAPHY.micro, { color: palette.text.primary }]}>
                    Pin {n.label}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Text
              style={[
                TYPOGRAPHY.caption,
                {
                  color: isPreviewServiceable ? palette.status.successText : palette.status.errorText,
                  fontWeight: '700',
                },
              ]}
            >
              {isPreviewServiceable
                ? 'Inside Indiranagar 7 km delivery zone'
                : 'Outside current 7 km delivery zone'}
            </Text>
          </View>

          <View style={styles.tagsRow}>
            {(['HOME', 'WORK', 'HOSTEL', 'OTHER'] as AddressTag[]).map((t) => (
              <Pressable
                key={t}
                onPress={() => setTag(t)}
                style={[
                  styles.tagChip,
                  {
                    backgroundColor: tag === t ? palette.brand.platformPrimary : palette.bg.surfaceSubtle,
                    borderColor: tag === t ? palette.brand.platformPrimary : palette.border.control,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: tag === t ? palette.brand.platformPrimaryText : palette.text.primary, fontWeight: '700' },
                  ]}
                >
                  {t}
                </Text>
              </Pressable>
            ))}
          </View>

          <TextInput
            value={label}
            onChangeText={setLabel}
            placeholder="Tag Label (e.g. Scholars Hostel)"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />
          <TextInput
            value={flatRoomFloor}
            onChangeText={setFlatRoomFloor}
            placeholder="Flat / Room / Block *"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />
          <TextInput
            value={buildingHostelName}
            onChangeText={setBuildingHostelName}
            placeholder="Building / Hostel / Campus Name *"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />
          <TextInput
            value={streetLandmark}
            onChangeText={setStreetLandmark}
            placeholder="Landmark / Gate"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />
          <TextInput
            value={pinCode}
            onChangeText={setPinCode}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-Digit PIN Code *"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />
          <TextInput
            value={contactless}
            onChangeText={setContactless}
            placeholder="Contactless instruction"
            placeholderTextColor={palette.text.tertiary}
            style={[styles.input, { borderColor: palette.border.control, color: palette.text.primary }]}
          />

          <Pressable
            accessibilityRole="button"
            disabled={!isPreviewServiceable || createAddress.isPending}
            onPress={() => void handleSave()}
            style={[
              styles.saveBtn,
              {
                backgroundColor: isPreviewServiceable
                  ? palette.brand.platformPrimary
                  : palette.bg.surfaceSubtle,
              },
            ]}
          >
            <Text
              style={[
                TYPOGRAPHY.bodyLg,
                {
                  color: isPreviewServiceable
                    ? palette.brand.platformPrimaryText
                    : palette.text.disabled,
                  fontWeight: '800',
                },
              ]}
            >
              {createAddress.isPending || updateAddress.isPending
                ? 'Saving...'
                : editingId
                  ? 'Update Address'
                  : 'Save & Use Address'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[3],
    paddingHorizontal: SPACING[4],
    paddingVertical: SPACING[3],
    borderBottomWidth: 1,
  },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  scrollBody: { padding: SPACING[4], gap: SPACING[3], paddingBottom: 40 },
  addrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING[2],
    padding: SPACING[3],
    borderRadius: RADII.md,
  },
  tagPill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: RADII.xs },
  formCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: SPACING[3],
    gap: SPACING[2],
  },
  pinMapCard: { padding: SPACING[3], borderRadius: RADII.md, gap: SPACING[2] },
  pinTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  gpsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.sm,
  },
  nudgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  nudgeBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: RADII.xs, borderWidth: 1 },
  tagsRow: { flexDirection: 'row', gap: SPACING[2] },
  tagChip: {
    flex: 1,
    minHeight: 36,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    minHeight: 46,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: SPACING[3],
    ...TYPOGRAPHY.body,
  },
  saveBtn: {
    minHeight: 50,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING[1],
  },
});
