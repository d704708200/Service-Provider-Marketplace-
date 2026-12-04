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
import {
  PROVIDER_CANCELLATION_REASONS,
  OTHER_REASON_MIN_LENGTH,
  ADDITIONAL_DETAILS_MAX_LENGTH,
  validateCancellationInput
} from '../../constants/cancellationReasons';

export default function CancelBookingModal({
  visible,
  booking,
  submitting = false,
  errorMessage = null,
  onClose,
  onConfirmCancel
}) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [step, setStep] = useState(1); // 1 = select reason, 2 = confirmation summary
  const [selectedCode, setSelectedCode] = useState(null);
  const [additionalDetails, setAdditionalDetails] = useState('');
  const [validationError, setValidationError] = useState(null);

  useEffect(() => {
    if (visible) {
      setStep(1);
      setSelectedCode(null);
      setAdditionalDetails('');
      setValidationError(null);
    }
  }, [visible, booking?._id]);

  if (!booking) return null;

  const selectedReasonObj = PROVIDER_CANCELLATION_REASONS.find((r) => r.code === selectedCode);
  const isOther = selectedCode === 'OTHER';
  const trimmedDetails = additionalDetails.trim();
  const validation = validateCancellationInput(selectedCode, additionalDetails);

  const handleContinueToConfirm = () => {
    const check = validateCancellationInput(selectedCode, additionalDetails);
    if (!check.valid) {
      setValidationError(check.error);
      return;
    }
    setValidationError(null);
    setStep(2);
  };

  const handleFinalConfirm = () => {
    if (submitting) return;
    const check = validateCancellationInput(selectedCode, additionalDetails);
    if (!check.valid) {
      setValidationError(check.error);
      setStep(1);
      return;
    }
    onConfirmCancel({
      cancellationReasonCode: check.code,
      cancellationReason: check.reason,
      cancellationAdditionalDetails: check.additionalDetails
    });
  };

  const customerName = booking.customer?.user?.name || 'Customer';
  const bookingRef = booking.bookingReference || booking._id;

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
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>
                {step === 1 ? 'Cancel this Booking?' : 'Confirm Booking Cancellation'}
              </Text>
              <Text style={styles.subtitle}>
                {step === 1
                  ? 'Please select a genuine reason for cancelling this booking.'
                  : 'Please review the cancellation details below before confirming.'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => !submitting && onClose()}
              disabled={submitting}
              style={styles.closeBtn}
              accessibilityLabel="Close cancellation modal"
            >
              <Ionicons name="close" size={20} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          {step === 1 ? (
            <>
              <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={true}
              >
                <Text style={styles.sectionLabel}>Cancellation Reason *</Text>
                <View style={styles.reasonList}>
                  {PROVIDER_CANCELLATION_REASONS.map((item) => {
                    const isSelected = selectedCode === item.code;
                    return (
                      <TouchableOpacity
                        key={item.code}
                        style={[styles.reasonRow, isSelected && styles.reasonRowSelected]}
                        activeOpacity={0.75}
                        onPress={() => {
                          setSelectedCode(item.code);
                          setValidationError(null);
                        }}
                        disabled={submitting}
                      >
                        <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                          {isSelected && <View style={styles.radioInner} />}
                        </View>
                        <Text
                          style={[
                            styles.reasonLabel,
                            isSelected && styles.reasonLabelSelected
                          ]}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.detailsSection}>
                  <View style={styles.detailsLabelRow}>
                    <Text style={styles.sectionLabel}>
                      Additional Details {isOther ? '*' : '(Optional)'}
                    </Text>
                    <Text style={styles.charCount}>
                      {additionalDetails.length}/{ADDITIONAL_DETAILS_MAX_LENGTH}
                    </Text>
                  </View>
                  <TextInput
                    style={[
                      styles.textArea,
                      validationError && styles.textAreaError
                    ]}
                    placeholder="Briefly explain why you need to cancel this booking..."
                    placeholderTextColor={colors.textMuted || '#9CA3AF'}
                    multiline
                    numberOfLines={4}
                    maxLength={ADDITIONAL_DETAILS_MAX_LENGTH}
                    textAlignVertical="top"
                    value={additionalDetails}
                    onChangeText={(text) => {
                      setAdditionalDetails(text);
                      if (validationError) setValidationError(null);
                    }}
                    editable={!submitting}
                  />
                  {isOther && (
                    <Text style={styles.helperText}>
                      Minimum {OTHER_REASON_MIN_LENGTH} characters required for Other ({trimmedDetails.length}/{OTHER_REASON_MIN_LENGTH}).
                    </Text>
                  )}
                  {(validationError || errorMessage) && (
                    <View style={styles.errorBanner}>
                      <Ionicons name="alert-circle" size={16} color="#EF4444" />
                      <Text style={styles.errorText}>{validationError || errorMessage}</Text>
                    </View>
                  )}
                </View>
              </ScrollView>

              <View style={styles.footer}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => !submitting && onClose()}
                  disabled={submitting}
                >
                  <Text style={styles.secondaryBtnText}>Go Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.primaryBtn,
                    !validation.valid && styles.primaryBtnDisabled
                  ]}
                  onPress={handleContinueToConfirm}
                  disabled={submitting}
                >
                  <Text style={styles.primaryBtnText}>Review Cancellation</Text>
                </TouchableOpacity>
              </View>
            </>
          ) : (
            <>
              <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.summaryCard}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Booking ID</Text>
                    <Text style={styles.summaryVal}>{bookingRef}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Customer Name</Text>
                    <Text style={styles.summaryVal}>{customerName}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.summaryKey}>Cancellation Reason</Text>
                    <Text style={[styles.summaryVal, { color: colors.primary }]}>
                      {selectedReasonObj?.label}
                    </Text>
                  </View>
                  {trimmedDetails ? (
                    <View style={[styles.summaryRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
                      <Text style={styles.summaryKey}>Additional Details</Text>
                      <Text style={styles.summaryVal}>{trimmedDetails}</Text>
                    </View>
                  ) : null}
                </View>

                <View style={styles.confirmBox}>
                  <Ionicons name="warning-outline" size={20} color="#F59E0B" />
                  <Text style={styles.confirmQuestion}>
                    Are you sure you want to cancel this booking? The customer will be notified with your selected reason.
                  </Text>
                </View>

                {errorMessage && (
                  <View style={styles.errorBanner}>
                    <Ionicons name="alert-circle" size={16} color="#EF4444" />
                    <Text style={styles.errorText}>{errorMessage}</Text>
                  </View>
                )}
              </ScrollView>

              <View style={styles.footer}>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={() => !submitting && setStep(1)}
                  disabled={submitting}
                >
                  <Text style={styles.secondaryBtnText}>Go Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.dangerBtn, submitting && styles.primaryBtnDisabled]}
                  onPress={handleFinalConfirm}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Confirm Cancellation</Text>
                  )}
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0, 0, 0, 0.6)',
      justifyContent: 'flex-end'
    },
    sheet: {
      backgroundColor: colors.card,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      borderWidth: 1,
      borderColor: colors.border,
      maxHeight: '90%',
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
      marginTop: 4,
      lineHeight: 18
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
      maxHeight: 460
    },
    bodyContent: {
      padding: spacing.lg,
      gap: 12
    },
    sectionLabel: {
      fontSize: 13,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: 4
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
      marginTop: 8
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
      minHeight: 96,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: borderRadius.md || 12,
      backgroundColor: isDark ? '#161420' : '#F9FAFB',
      color: colors.textPrimary,
      padding: 12,
      fontSize: 14
    },
    textAreaError: {
      borderColor: '#EF4444'
    },
    helperText: {
      fontSize: 12,
      color: colors.textSecondary,
      marginTop: 6
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      marginTop: 10,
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
    summaryCard: {
      backgroundColor: isDark ? '#161420' : '#F9FAFB',
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 10
    },
    summaryRow: {
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingBottom: 10,
      gap: 3
    },
    summaryKey: {
      fontSize: 11,
      fontWeight: '700',
      textTransform: 'uppercase',
      color: colors.textMuted || '#9CA3AF'
    },
    summaryVal: {
      fontSize: 14,
      fontWeight: '600',
      color: colors.textPrimary
    },
    confirmBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 10,
      padding: 12,
      borderRadius: 12,
      backgroundColor: isDark ? 'rgba(245, 158, 11, 0.12)' : '#FFFBEB',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(245, 158, 11, 0.35)' : '#FDE68A'
    },
    confirmQuestion: {
      flex: 1,
      fontSize: 13,
      lineHeight: 19,
      color: colors.textPrimary,
      fontWeight: '500'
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
      flex: 1,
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
    dangerBtn: {
      flex: 1.5,
      height: 46,
      borderRadius: 12,
      backgroundColor: '#DC2626',
      alignItems: 'center',
      justifyContent: 'center'
    },
    primaryBtnDisabled: {
      opacity: 0.5
    },
    primaryBtnText: {
      fontSize: 14,
      fontWeight: '700',
      color: '#FFFFFF'
    }
  });
