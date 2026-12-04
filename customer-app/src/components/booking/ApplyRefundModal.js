import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  ActivityIndicator
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { spacing, borderRadius } from '../../theme';

export const CUSTOMER_REFUND_REASONS = [
  { code: 'PROVIDER_CANCELLED', label: 'Provider cancelled my booking.' },
  { code: 'SERVICE_NOT_PROVIDED', label: 'Service was not provided.' },
  { code: 'PAYMENT_RETURN_NEEDED', label: 'I need the payment returned.' },
  { code: 'OTHER', label: 'Other.' }
];

export default function ApplyRefundModal({
  visible,
  booking,
  submitting = false,
  errorMessage = null,
  onClose,
  onSubmitRefund
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [selectedCode, setSelectedCode] = useState('PROVIDER_CANCELLED');
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [validationError, setValidationError] = useState(null);

  useEffect(() => {
    if (visible) {
      setSelectedCode('PROVIDER_CANCELLED');
      setAdditionalDetails('');
      setValidationError(null);
    }
  }, [visible, booking?._id]);

  if (!booking) return null;

  const bookingRef = booking.bookingReference || booking._id;
  const serviceName = booking.service?.name || 'Service';
  const providerName =
    booking.provider?.businessName || booking.provider?.user?.name || 'Service Provider';
  const originalAmount = Number(booking.pricing?.totalAmount || 0);
  const eligibleAmount =
    originalAmount +
    (booking.spareParts?.status === 'approved' &&
    booking.spareParts?.paymentStatus === 'paid' &&
    booking.spareParts?.paymentDetails?.razorpayPaymentId ===
      booking.paymentDetails?.razorpayPaymentId
      ? Number(booking.spareParts?.totalAdditionalAmount || 0)
      : 0);
  const paymentRef = booking.paymentDetails?.razorpayPaymentId || 'N/A';
  const providerCancelReason = booking.cancellationReason || 'Provider cancelled booking';

  const handleSubmit = () => {
    if (submitting) return;
    const reasonObj = CUSTOMER_REFUND_REASONS.find((r) => r.code === selectedCode);
    if (!reasonObj) {
      setValidationError('Please select a refund reason.');
      return;
    }
    const trimmed = additionalDetails.trim();
    if (selectedCode === 'OTHER' && trimmed.length < 5) {
      setValidationError('Please provide brief details when selecting "Other."');
      return;
    }
    setValidationError(null);
    onSubmitRefund({
      refundReasonCode: reasonObj.code,
      refundReason: reasonObj.label,
      refundAdditionalDetails: trimmed
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => !submitting && onClose()}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.md) }]}>
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Apply for Refund</Text>
              <Text style={styles.subtitle}>
                Review your booking payment details and submit a refund request.
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => !submitting && onClose()}
              disabled={submitting}
              style={styles.closeBtn}
            >
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={true}
          >
            {/* Summary Card */}
            <View style={styles.summaryCard}>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Booking ID</Text>
                <Text style={styles.summaryVal}>{bookingRef}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Service</Text>
                <Text style={styles.summaryVal}>{serviceName}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Provider</Text>
                <Text style={styles.summaryVal}>{providerName}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Original Amount Paid</Text>
                <Text style={styles.summaryVal}>₹{originalAmount.toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Eligible Refund Amount</Text>
                <Text style={[styles.summaryVal, { color: '#10B981', fontWeight: '800' }]}>
                  ₹{eligibleAmount.toLocaleString('en-IN')}
                </Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.summaryKey}>Payment Reference</Text>
                <Text style={styles.summaryVal}>{paymentRef}</Text>
              </View>
              <View style={[styles.summaryRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                <Text style={styles.summaryKey}>Provider Cancellation Reason</Text>
                <Text style={[styles.summaryVal, { color: '#EF4444' }]}>
                  {providerCancelReason}
                </Text>
              </View>
            </View>

            {/* Customer Refund Reason Selection */}
            <Text style={styles.sectionLabel}>Refund Reason *</Text>
            <View style={styles.reasonList}>
              {CUSTOMER_REFUND_REASONS.map((item) => {
                const isSelected = selectedCode === item.code;
                return (
                  <TouchableOpacity
                    key={item.code}
                    style={[styles.reasonRow, isSelected && styles.reasonRowSelected]}
                    onPress={() => {
                      setSelectedCode(item.code);
                      setValidationError(null);
                    }}
                    disabled={submitting}
                    activeOpacity={0.75}
                  >
                    <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                      {isSelected && <View style={styles.radioInner} />}
                    </View>
                    <Text style={[styles.reasonLabel, isSelected && styles.reasonLabelSelected]}>
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Additional Details */}
            <View style={styles.detailsSection}>
              <View style={styles.detailsLabelRow}>
                <Text style={styles.sectionLabel}>
                  Additional Details {selectedCode === 'OTHER' ? '*' : '(Optional)'}
                </Text>
                <Text style={styles.charCount}>{additionalDetails.length}/500</Text>
              </View>
              <TextInput
                style={styles.textArea}
                placeholder="Add any helpful context for your refund request..."
                placeholderTextColor={colors.textMuted || '#9CA3AF'}
                multiline
                numberOfLines={3}
                maxLength={500}
                textAlignVertical="top"
                value={additionalDetails}
                onChangeText={(text) => {
                  setAdditionalDetails(text);
                  if (validationError) setValidationError(null);
                }}
                editable={!submitting}
              />
            </View>

            <View style={styles.noticeBox}>
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.primary || '#7C3AED'} />
              <Text style={styles.noticeText}>
                Your refund request will be reviewed by MENDROO. Refund processing begins after approval.
              </Text>
            </View>

            {(validationError || errorMessage) && (
              <View style={styles.errorBanner}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorText}>{validationError || errorMessage}</Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={() => !submitting && onClose()}
              disabled={submitting}
            >
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.primaryBtn, submitting && styles.disabledBtn]}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryBtnText}>Submit Refund Request</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.6)',
      justifyContent: 'flex-end'
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      maxHeight: '92%',
      overflow: 'hidden'
    },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.md,
      borderBottomWidth: 1,
      borderBottomColor: colors.border
    },
    headerTextWrap: {
      flex: 1,
      paddingRight: spacing.md
    },
    title: {
      fontSize: 18,
      fontWeight: '700',
      color: colors.textPrimary
    },
    subtitle: {
      fontSize: 13,
      color: colors.textSecondary,
      marginTop: 4
    },
    closeBtn: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: isDark ? '#252136' : '#F3F4F6',
      alignItems: 'center',
      justifyContent: 'center'
    },
    body: {
      maxHeight: 480
    },
    bodyContent: {
      padding: spacing.lg,
      gap: 12
    },
    summaryCard: {
      backgroundColor: isDark ? '#161420' : '#F9FAFB',
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 8
    },
    summaryRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'flex-start',
      gap: 12,
      paddingBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: colors.border
    },
    summaryKey: {
      fontSize: 12,
      color: colors.textSecondary,
      flex: 0.9
    },
    summaryVal: {
      fontSize: 13,
      fontWeight: '600',
      color: colors.textPrimary,
      flex: 1.1,
      textAlign: 'right'
    },
    sectionLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
      marginTop: 4
    },
    reasonList: {
      gap: 8
    },
    reasonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: 11,
      paddingHorizontal: 12,
      borderRadius: borderRadius.md || 12,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: isDark ? '#161420' : '#F9FAFB',
      gap: 10
    },
    reasonRowSelected: {
      borderColor: colors.primary || '#7C3AED',
      backgroundColor: isDark ? 'rgba(124, 58, 237, 0.16)' : 'rgba(124, 58, 237, 0.08)'
    },
    radioOuter: {
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 2,
      borderColor: colors.textMuted || '#9CA3AF',
      alignItems: 'center',
      justifyContent: 'center'
    },
    radioOuterSelected: {
      borderColor: colors.primary || '#7C3AED'
    },
    radioInner: {
      width: 10,
      height: 10,
      borderRadius: 5,
      backgroundColor: colors.primary || '#7C3AED'
    },
    reasonLabel: {
      flex: 1,
      fontSize: 14,
      color: colors.textPrimary,
      fontWeight: '500'
    },
    reasonLabelSelected: {
      fontWeight: '700',
      color: isDark ? '#DDD6FE' : '#5B21B6'
    },
    detailsSection: {
      marginTop: 4
    },
    detailsLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6
    },
    charCount: {
      fontSize: 12,
      color: colors.textMuted || '#9CA3AF'
    },
    textArea: {
      minHeight: 84,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: borderRadius.md || 12,
      backgroundColor: isDark ? '#161420' : '#F9FAFB',
      color: colors.textPrimary,
      padding: 12,
      fontSize: 14
    },
    noticeBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(124, 58, 237, 0.12)' : '#F5F3FF',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(124, 58, 237, 0.35)' : '#DDD6FE'
    },
    noticeText: {
      flex: 1,
      fontSize: 12,
      lineHeight: 18,
      color: colors.textPrimary,
      fontWeight: '500'
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      padding: 10,
      borderRadius: 10,
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#FEF2F2',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#FECACA'
    },
    errorText: {
      flex: 1,
      fontSize: 12,
      color: '#EF4444',
      fontWeight: '600'
    },
    footer: {
      flexDirection: 'row',
      gap: 10,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.border
    },
    secondaryBtn: {
      flex: 0.85,
      height: 46,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: isDark ? '#1E1B2E' : '#FFFFFF'
    },
    secondaryBtnText: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textPrimary
    },
    primaryBtn: {
      flex: 1.5,
      height: 46,
      borderRadius: 12,
      backgroundColor: colors.primary || '#7C3AED',
      alignItems: 'center',
      justifyContent: 'center'
    },
    disabledBtn: {
      opacity: 0.55
    },
    primaryBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF'
    }
  });
