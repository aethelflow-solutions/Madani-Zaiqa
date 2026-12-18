import type { KdsStationTicketDTO, PrepStation } from '@kitchenroof/shared-contracts';
import React, { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import {
  KDS_ERGONOMICS,
  STATION_META,
  type KdsColorPalette,
} from '../theme/kdsTokens';

interface TicketCardProps {
  ticket: KdsStationTicketDTO;
  palette: KdsColorPalette;
  activeStation: PrepStation | 'ALL';
  nowMs: number;
  columnWidth?: number;
  onStartOrBump: (ticket: KdsStationTicketDTO) => void;
  onPrintKot: (ticket: KdsStationTicketDTO) => void;
  onRecall: (ticket: KdsStationTicketDTO) => void;
  onOpenExpo: (ticket: KdsStationTicketDTO) => void;
  onFireEarly: (ticket: KdsStationTicketDTO) => void;
}

function formatTimerMmSs(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export const TicketCard = React.memo(function TicketCard({
  ticket,
  palette,
  activeStation,
  nowMs,
  onStartOrBump,
  onPrintKot,
  onRecall,
  onOpenExpo,
  onFireEarly,
}: TicketCardProps) {
  const channelKey = ticket.channel ?? 'D2C';
  const chMeta = palette.channel[channelKey] ?? palette.channel.D2C;
  const elapsedSec = Math.max(0, Math.floor((nowMs - Date.parse(ticket.createdAt)) / 1000));

  const targetSlaSec =
    activeStation !== 'ALL'
      ? STATION_META[activeStation].slaTargetSeconds
      : Math.max(
          ...ticket.brandSegments.map((s) => STATION_META[s.prepStation].slaTargetSeconds),
          720,
        );

  const ratio = elapsedSec / targetSlaSec;
  const isHeld = ticket.status === 'SCHEDULED_HELD';
  const isHotFired = Boolean(ticket.isGeofenceHotFired);
  const isOverdue = ratio >= 1 && !isHeld;
  const reduceMotion = useReducedMotion();
  const pulseOpacity = useSharedValue(1);

  useEffect(() => {
    if (isOverdue && !reduceMotion) {
      pulseOpacity.value = withRepeat(
        withSequence(
          withTiming(0.68, { duration: 480 }),
          withTiming(1, { duration: 480 }),
        ),
        -1,
        false,
      );
      return () => {
        cancelAnimation(pulseOpacity);
      };
    }
    cancelAnimation(pulseOpacity);
    pulseOpacity.value = 1;
    return undefined;
  }, [isOverdue, reduceMotion, pulseOpacity]);

  const pulseAnimatedStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.value,
  }));

  const slaMeta = isHeld
    ? {
        bg: palette.sla.heldBg,
        border: palette.sla.heldBorder,
        text: palette.sla.heldText,
        glyph: '◷ HELD',
      }
    : isHotFired
      ? {
          bg: palette.sla.hotFireBg,
          border: palette.sla.hotFireBorder,
          text: palette.sla.hotFireText,
          glyph: '◈ HOT FIRE',
        }
      : ratio >= 1
        ? {
            bg: palette.sla.redBg,
            border: palette.sla.redBorder,
            text: palette.sla.redText,
            glyph: '⯃ OVERDUE',
          }
        : ratio >= 0.65
          ? {
              bg: palette.sla.amberBg,
              border: palette.sla.amberBorder,
              text: palette.sla.amberText,
              glyph: '▲ DUE SOON',
            }
          : {
              bg: palette.sla.greenBg,
              border: palette.sla.greenBorder,
              text: palette.sla.greenText,
              glyph: '● ON TRACK',
            };

  const visibleSegments =
    activeStation === 'ALL' || activeStation === 'STATION_PACKING'
      ? ticket.brandSegments
      : ticket.brandSegments.filter((s) => s.prepStation === activeStation);

  const isExpoStage =
    ticket.status === 'PACKED_AND_SEALED' ||
    ticket.status === 'RIDER_PICKED_UP' ||
    ticket.status === 'ARRIVING';

  const primaryLabel = isHeld
    ? 'FIRE SCHEDULED NOW'
    : ticket.status === 'ORDER_ACCEPTED'
      ? 'START PREP'
      : ticket.status === 'COOKING_AT_STATION'
        ? activeStation === 'ALL' || activeStation === 'STATION_PACKING'
          ? 'OPEN EXPO & SEAL'
          : 'BUMP STATION'
        : 'EXPO / HANDOVER';

  return (
    <Animated.View
      testID={`kds-ticket-${ticket.orderNumber}`}
      style={[
        styles.card,
        {
          backgroundColor: palette.bg.surface,
          borderColor: ratio >= 1 && !isHeld ? slaMeta.border : palette.border.strong,
          borderLeftColor: chMeta.stripe,
          borderLeftWidth: 6,
        },
        pulseAnimatedStyle,
      ]}
    >
      {/* Top Row: Order #, Channel, Rack, SLA */}
      <View style={styles.headerRow}>
        <View style={styles.orderIdBlock}>
          <Text style={[styles.orderNumber, { color: palette.text.primary }]}>
            #{ticket.orderNumber}
          </Text>
          <View style={[styles.channelBadge, { backgroundColor: chMeta.badgeBg }]}>
            <Text style={[styles.channelBadgeText, { color: chMeta.badgeText }]}>
              {chMeta.label}
            </Text>
          </View>
          {ticket.rackSlot ? (
            <View style={[styles.rackBadge, { backgroundColor: palette.bg.surfaceElevated }]}>
              <Text style={[styles.rackText, { color: palette.text.primary }]}>
                RACK {ticket.rackSlot}
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.slaPill,
            { backgroundColor: slaMeta.bg, borderColor: slaMeta.border },
          ]}
        >
          <Text style={[styles.slaGlyph, { color: slaMeta.text }]}>{slaMeta.glyph}</Text>
          <Text style={[styles.slaTime, { color: slaMeta.text }]}>
            {isHeld && ticket.fireAt
              ? `Fires in ${formatTimerMmSs(
                  Math.max(0, Math.floor((Date.parse(ticket.fireAt) - nowMs) / 1000)),
                )}`
              : formatTimerMmSs(elapsedSec)}
          </Text>
        </View>
      </View>

      <Text style={[styles.customerLine, { color: palette.text.secondary }]} numberOfLines={1}>
        {ticket.customerDisplayMasked}
        {ticket.externalDisplayId && ticket.externalDisplayId !== ticket.orderNumber
          ? ` • Ref ${ticket.externalDisplayId}`
          : ''}
      </Text>

      {/* Brand Segments & Items */}
      <View style={styles.body}>
        {visibleSegments.map((seg) => (
          <View
            key={seg.id}
            style={[
              styles.segmentBox,
              {
                borderColor: palette.border.subtle,
                backgroundColor: palette.bg.canvas,
              },
            ]}
          >
            <View style={styles.segmentHeader}>
              <View style={[styles.brandDot, { backgroundColor: seg.brandAccentHex }]} />
              <Text style={[styles.brandName, { color: palette.text.primary }]}>
                {seg.brandName}
              </Text>
              <Text style={[styles.stationState, { color: palette.text.tertiary }]}>
                {STATION_META[seg.prepStation].shortLabel} • {seg.kdsTicketState}
              </Text>
            </View>

            {seg.items.map((item) => {
              const fssaiPrefix =
                item.fssaiMark === 'VEG' ? '[V]' : item.fssaiMark === 'EGG' ? '[E]' : '[NV]';
              return (
                <View key={item.id} style={styles.itemRow}>
                  <Text style={[styles.itemQtyName, { color: palette.text.primary }]}>
                    {item.quantity}x {item.name}{' '}
                    <Text style={{ color: palette.text.tertiary, fontSize: 12 }}>
                      {fssaiPrefix}
                    </Text>
                  </Text>
                  {item.selectedModifiers.map((mod) => (
                    <Text
                      key={`${item.id}-${mod.optionId}`}
                      style={[styles.modifierLine, { color: palette.text.secondary }]}
                    >
                      + {mod.name}
                    </Text>
                  ))}
                  {item.comboTitle ? (
                    <Text style={[styles.comboLine, { color: palette.sla.heldText }]}>
                      ★ Meal: {item.comboTitle}
                    </Text>
                  ) : null}
                  {item.specialInstructions ? (
                    <View style={[styles.noteBox, { backgroundColor: palette.sla.amberBg }]}>
                      <Text style={[styles.noteText, { color: palette.sla.amberText }]}>
                        NOTE: {item.specialInstructions}
                      </Text>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
      </View>

      {/* Primary Gloved 64dp Action */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${primaryLabel} order ${ticket.orderNumber}`}
        onPress={() => {
          if (isHeld) {
            onFireEarly(ticket);
          } else if (
            isExpoStage ||
            (ticket.status === 'COOKING_AT_STATION' &&
              (activeStation === 'ALL' || activeStation === 'STATION_PACKING'))
          ) {
            onOpenExpo(ticket);
          } else {
            onStartOrBump(ticket);
          }
        }}
        style={({ pressed }) => [
          styles.primaryBtn,
          {
            backgroundColor: isHeld
              ? palette.sla.heldBorder
              : isExpoStage
                ? palette.action.warningBg
                : palette.action.primaryBg,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Text style={[styles.primaryBtnText, { color: palette.action.primaryText }]}>
          {primaryLabel}
        </Text>
      </Pressable>

      {/* Secondary 56dp Utility Row */}
      <View style={styles.secondaryRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Print 80mm KOT for ${ticket.orderNumber}`}
          onPress={() => onPrintKot(ticket)}
          style={[
            styles.secondaryBtn,
            { backgroundColor: palette.action.secondaryBg, borderColor: palette.border.subtle },
          ]}
        >
          <Text style={[styles.secondaryBtnText, { color: palette.action.secondaryText }]}>
            Print KOT
          </Text>
        </Pressable>

        {!isHeld && ticket.status !== 'ORDER_ACCEPTED' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Recall ${ticket.orderNumber}`}
            onPress={() => onRecall(ticket)}
            style={[
              styles.secondaryBtn,
              { backgroundColor: palette.bg.surfaceElevated, borderColor: palette.border.strong },
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: palette.sla.amberText }]}>
              Recall
            </Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Expo details ${ticket.orderNumber}`}
            onPress={() => onOpenExpo(ticket)}
            style={[
              styles.secondaryBtn,
              { backgroundColor: palette.bg.surfaceElevated, borderColor: palette.border.subtle },
            ]}
          >
            <Text style={[styles.secondaryBtnText, { color: palette.text.secondary }]}>
              Expo Info
            </Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderRadius: KDS_ERGONOMICS.cardRadius,
    borderWidth: 1.5,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  orderIdBlock: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  orderNumber: {
    fontSize: 22,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  channelBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: KDS_ERGONOMICS.badgeRadius,
  },
  channelBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  rackBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: KDS_ERGONOMICS.badgeRadius,
  },
  rackText: {
    fontSize: 11,
    fontWeight: '700',
  },
  slaPill: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    alignItems: 'flex-end',
  },
  slaGlyph: {
    fontSize: 10,
    fontWeight: '800',
  },
  slaTime: {
    fontSize: 17,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  customerLine: {
    fontSize: 13,
    fontWeight: '600',
  },
  body: {
    gap: 8,
  },
  segmentBox: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 9,
    gap: 5,
  },
  segmentHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  brandDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  brandName: {
    fontSize: 13,
    fontWeight: '800',
    flex: 1,
  },
  stationState: {
    fontSize: 11,
    fontWeight: '700',
  },
  itemRow: {
    gap: 2,
  },
  itemQtyName: {
    fontSize: 16,
    fontWeight: '700',
  },
  modifierLine: {
    fontSize: 13,
    paddingLeft: 12,
  },
  comboLine: {
    fontSize: 13,
    fontWeight: '700',
    paddingLeft: 12,
  },
  noteBox: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    marginTop: 3,
  },
  noteText: {
    fontSize: 12,
    fontWeight: '800',
  },
  primaryBtn: {
    minHeight: KDS_ERGONOMICS.touchPrimaryHeight,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 0.4,
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: KDS_ERGONOMICS.buttonGap,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: KDS_ERGONOMICS.touchSecondaryHeight,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
