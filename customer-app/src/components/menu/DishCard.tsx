import { Ionicons } from '@expo/vector-icons';
import { type MenuItem, formatInrPaise } from '@kitchenroof/shared-contracts';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import React, { useCallback } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeProvider';
import {
  RADII,
  SPACING,
  TYPOGRAPHY,
  type VirtualBrandTheme,
  getElevationStyle,
} from '../../theme/tokens';
import { AllergenPill, formatAllergenName } from '../dietary/AllergenPill';
import { DietaryTagPill, FssaiMark, getFssaiLabel } from '../dietary/FssaiMark';
import { MacroBadge } from '../dietary/MacroBadge';
import { SpicePill } from '../dietary/SpicePill';

interface DishCardProps {
  item: MenuItem;
  brandTheme?: VirtualBrandTheme;
  showBrandBadge?: boolean;
  brandClosed?: boolean;
  cartQuantity?: number;
  onPressCard: (item: MenuItem) => void;
  onQuickAdd?: (item: MenuItem) => void;
  onIncrement?: (item: MenuItem) => void;
  onDecrement?: (item: MenuItem) => void;
  onSeeSimilar?: (item: MenuItem) => void;
  onPressBrand?: (brandSlug: string) => void;
}

const IMAGE_PLACEHOLDER_BLURHASH = 'L6PZfSi_.AyE_3t7t7R**0o#DgR4';

function DishCardInner({
  item,
  brandTheme,
  showBrandBadge = true,
  brandClosed = false,
  cartQuantity = 0,
  onPressCard,
  onQuickAdd,
  onIncrement,
  onDecrement,
  onSeeSimilar,
  onPressBrand,
}: DishCardProps) {
  const { palette, mode, resolveBrand } = useTheme();
  const isReducedMotion = useReducedMotion();
  const resolvedBrand = brandTheme ?? resolveBrand(item.brandSlug, null, item.brandName, item.brandId);

  const btnScale = useSharedValue(1);
  const btnOpacity = useSharedValue(1);

  const animatedBtnStyle = useAnimatedStyle(() => ({
    transform: [{ scale: btnScale.value }],
    opacity: btnOpacity.value,
  }));

  const triggerBounce = useCallback(() => {
    if (isReducedMotion) {
      btnOpacity.value = withSequence(
        withTiming(0.72, { duration: 60 }),
        withTiming(1, { duration: 120 }),
      );
      return;
    }
    btnScale.value = withSequence(
      withTiming(0.92, { duration: 60 }),
      withTiming(1.06, { duration: 110 }),
      withSpring(1, { damping: 14, stiffness: 260 }),
    );
  }, [btnOpacity, btnScale, isReducedMotion]);

  const isAuto86 = !item.isAvailable;
  const isDisabled = isAuto86 || brandClosed;
  const hasCustomization = item.modifierGroups.length > 0 || Boolean(item.comboOffer);

  const handleAddPress = useCallback(() => {
    if (isDisabled) return;
    triggerBounce();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (hasCustomization || !onQuickAdd) {
      onPressCard(item);
    } else {
      onQuickAdd(item);
    }
  }, [hasCustomization, isDisabled, item, onPressCard, onQuickAdd, triggerBounce]);

  const handleStepIncrement = useCallback(() => {
    if (isDisabled) return;
    triggerBounce();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (hasCustomization || !onIncrement) {
      onPressCard(item);
    } else {
      onIncrement(item);
    }
  }, [hasCustomization, isDisabled, item, onIncrement, onPressCard, triggerBounce]);

  const handleStepDecrement = useCallback(() => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    if (onDecrement) {
      onDecrement(item);
    }
  }, [item, onDecrement]);

  const allergenSummary =
    item.allergens.length > 0
      ? `Contains ${item.allergens.map(formatAllergenName).join(', ')}.`
      : '';
  const priceRupees = Math.round(item.basePricePaise / 100);
  const cardAccessibilityLabel = isAuto86
    ? `Sold out, Auto-86. ${item.name} from ${item.brandName}. ${item.auto86Reason ?? 'Currently out of stock.'}`
    : `${getFssaiLabel(item.fssaiMark)}. ${item.name} from ${item.brandName}. ${Math.round(item.macros.proteinGrams)} grams protein. ${allergenSummary} ${priceRupees} rupees.`;

  const disabledPillBg = mode === 'dark' ? '#27272A' : '#E4E4E7';

  return (
    <View
      style={[
        styles.card,
        getElevationStyle(mode, 'sm'),
        {
          backgroundColor: palette.bg.surface,
          borderColor: palette.border.subtle,
        },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={cardAccessibilityLabel}
        onPress={() => {
          if (isAuto86) {
            onSeeSimilar?.(item);
          } else {
            onPressCard(item);
          }
        }}
        style={styles.leftColumn}
      >
        {showBrandBadge ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.brandName} storefront`}
            hitSlop={{ top: 6, bottom: 6, left: 4, right: 8 }}
            onPress={() => onPressBrand?.(item.brandSlug)}
            style={[styles.brandChip, { backgroundColor: resolvedBrand.softBg }]}
          >
            <View
              style={[styles.brandDot, { backgroundColor: resolvedBrand.accentDecorative }]}
            />
            <Text style={[TYPOGRAPHY.micro, { color: resolvedBrand.softText }]} numberOfLines={1}>
              {item.brandName}
            </Text>
          </Pressable>
        ) : null}

        <View style={styles.markRow}>
          <FssaiMark mark={item.fssaiMark} />
          {item.isBestseller ? (
            <View style={[styles.bestsellerBadge, { backgroundColor: palette.status.warningBg }]}>
              <Ionicons name="star" size={10} color={palette.status.warningText} />
              <Text style={[TYPOGRAPHY.micro, { color: palette.status.warningText }]}>
                Bestseller
              </Text>
            </View>
          ) : null}
          {item.dietaryTags.map((tag) =>
            tag === 'VEGAN' || tag === 'HALAL' ? (
              <DietaryTagPill key={tag} tag={tag} />
            ) : null,
          )}
        </View>

        <Text
          style={[
            TYPOGRAPHY.h3,
            { color: isAuto86 ? palette.text.secondary : palette.text.primary },
          ]}
          numberOfLines={2}
        >
          {item.name}
        </Text>

        <View style={styles.priceRow}>
          <Text
            style={[
              TYPOGRAPHY.bodyLg,
              styles.priceText,
              { color: isAuto86 ? palette.text.secondary : palette.text.primary },
            ]}
          >
            {formatInrPaise(item.basePricePaise)}
          </Text>
          {item.comboOffer && item.comboOffer.isAvailable && !isAuto86 ? (
            <View style={[styles.mealHint, { backgroundColor: resolvedBrand.softBg }]}>
              <Text style={[TYPOGRAPHY.micro, { color: resolvedBrand.softText }]}>
                Meal +Save {formatInrPaise(item.comboOffer.savingsPaise)}
              </Text>
            </View>
          ) : null}
        </View>

        <View style={styles.pillsRow}>
          <SpicePill level={item.spiceLevel} />
          <MacroBadge macros={item.macros} />
        </View>

        {item.allergens.length > 0 ? (
          <View style={styles.pillsRow}>
            {item.allergens.map((allergen) => (
              <AllergenPill key={allergen} allergen={allergen} />
            ))}
          </View>
        ) : null}

        <Text style={[TYPOGRAPHY.bodySm, { color: palette.text.secondary }]} numberOfLines={2}>
          {item.description}
        </Text>

        {isAuto86 ? (
          <View style={styles.auto86Footer}>
            <View style={[styles.soldOutBadge, { backgroundColor: disabledPillBg }]}>
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.disabled, fontWeight: '700' }]}>
                Sold Out (Auto-86)
              </Text>
            </View>
            {onSeeSimilar ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`See similar in-stock dishes for ${item.name}`}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                onPress={() => onSeeSimilar(item)}
              >
                <Text
                  style={[
                    TYPOGRAPHY.caption,
                    { color: palette.status.infoText, fontWeight: '700' },
                  ]}
                >
                  See similar in-stock →
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Pressable>

      <View style={styles.rightColumn}>
        <View style={styles.imageContainer}>
          <Image
            source={{ uri: item.imageUrl }}
            recyclingKey={item.id}
            cachePolicy="memory-disk"
            contentFit="cover"
            placeholder={{ blurhash: IMAGE_PLACEHOLDER_BLURHASH }}
            transition={150}
            style={[styles.image, isAuto86 && styles.imageGrayed]}
          />
          {isAuto86 ? (
            <View style={styles.imageOverlay}>
              <Text style={[TYPOGRAPHY.micro, styles.overlayText]}>86&apos;D</Text>
            </View>
          ) : null}
        </View>

        <Animated.View style={[styles.ctaAnchor, animatedBtnStyle]}>
          {isAuto86 ? (
            <Pressable
              disabled
              accessibilityRole="button"
              accessibilityLabel={`${item.name} is Sold Out (Auto-86)`}
              accessibilityState={{ disabled: true }}
              style={[styles.addBtn, { backgroundColor: disabledPillBg, borderColor: palette.border.subtle }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.disabled, fontWeight: '700' }]}>
                Sold Out
              </Text>
            </Pressable>
          ) : brandClosed ? (
            <Pressable
              disabled
              accessibilityRole="button"
              accessibilityLabel={`${item.brandName} is currently closed`}
              accessibilityState={{ disabled: true }}
              style={[styles.addBtn, { backgroundColor: disabledPillBg, borderColor: palette.border.subtle }]}
            >
              <Text style={[TYPOGRAPHY.caption, { color: palette.text.disabled, fontWeight: '700' }]}>
                Closed
              </Text>
            </Pressable>
          ) : cartQuantity > 0 && !hasCustomization ? (
            <View style={[styles.stepper, { backgroundColor: resolvedBrand.ctaBg }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Decrease quantity of ${item.name}`}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                onPress={handleStepDecrement}
                style={styles.stepperBtn}
              >
                <Ionicons name="remove" size={16} color={resolvedBrand.ctaText} />
              </Pressable>
              <Text
                accessibilityValue={{ text: `${cartQuantity} in cart` }}
                style={[TYPOGRAPHY.bodySm, { color: resolvedBrand.ctaText, fontWeight: '700' }]}
              >
                {cartQuantity}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Increase quantity of ${item.name}`}
                hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                onPress={handleStepIncrement}
                style={styles.stepperBtn}
              >
                <Ionicons name="add" size={16} color={resolvedBrand.ctaText} />
              </Pressable>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                cartQuantity > 0
                  ? `Customize and add ${item.name}, currently ${cartQuantity} in cart`
                  : `Add ${item.name}`
              }
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              onPress={handleAddPress}
              style={[styles.addBtn, { backgroundColor: resolvedBrand.ctaBg }]}
            >
              <Text style={[TYPOGRAPHY.bodySm, { color: resolvedBrand.ctaText, fontWeight: '700' }]}>
                {cartQuantity > 0 ? `+ ADD (${cartQuantity})` : '+ ADD'}
              </Text>
            </Pressable>
          )}
        </Animated.View>

        {hasCustomization && !isDisabled ? (
          <Text style={[TYPOGRAPHY.micro, styles.customizableText, { color: palette.text.tertiary }]}>
            Customizable
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const DishCard = React.memo(DishCardInner);

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: SPACING[3],
    marginBottom: SPACING[3],
    gap: SPACING[3],
  },
  leftColumn: {
    flex: 1,
    gap: 5,
  },
  brandChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.full,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  markRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  bestsellerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    height: 20,
    borderRadius: 6,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  priceText: {
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  mealHint: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  pillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  auto86Footer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  soldOutBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.xs,
  },
  rightColumn: {
    width: 108,
    alignItems: 'center',
  },
  imageContainer: {
    width: 104,
    height: 104,
    borderRadius: RADII.md,
    overflow: 'hidden',
    position: 'relative',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageGrayed: {
    opacity: 0.45,
  },
  imageOverlay: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    backgroundColor: 'rgba(24, 24, 27, 0.8)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADII.xs,
  },
  overlayText: {
    color: '#FFFFFF',
  },
  ctaAnchor: {
    marginTop: -16,
    minWidth: 92,
  },
  addBtn: {
    minHeight: 36,
    paddingHorizontal: SPACING[3],
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  stepper: {
    minHeight: 36,
    minWidth: 94,
    borderRadius: RADII.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  stepperBtn: {
    width: 28,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customizableText: {
    marginTop: 4,
    fontSize: 10,
  },
});
