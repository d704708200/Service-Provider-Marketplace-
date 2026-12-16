import React, { useState, useEffect, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { negotiationApi } from '../../services/api';

const STATUS_META = {
  pending_provider: { label: 'Awaiting Your Response', color: '#F59E0B', bg: 'rgba(245,158,11,0.14)' },
  pending_customer: { label: 'Awaiting Customer', color: '#8B5CF6', bg: 'rgba(139,92,246,0.16)' },
  accepted: { label: 'Price Agreed', color: '#10B981', bg: 'rgba(16,185,129,0.16)' },
  rejected: { label: 'Rejected', color: '#EF4444', bg: 'rgba(239,68,68,0.14)' },
  withdrawn: { label: 'Withdrawn', color: '#9CA3AF', bg: 'rgba(156,163,175,0.14)' },
  expired: { label: 'Expired', color: '#9CA3AF', bg: 'rgba(156,163,175,0.14)' }
};

export default function ProviderNegotiationModal({
  visible,
  onClose,
  booking,
  existingNegotiation = null,
  onNegotiationUpdated
}) {
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [negotiation, setNegotiation] = useState(existingNegotiation);
  const [offerAmount, setOfferAmount] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [applying, setApplying] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorText, setErrorText] = useState(null);

  useEffect(() => {
    setNegotiation(existingNegotiation);
    setErrorText(null);
    setOfferAmount('');
    setMessage('');
  }, [existingNegotiation, visible]);

  useEffect(() => {
    if (!visible) return;
    const negId = existingNegotiation?._id || booking?.negotiation?._id || booking?.negotiation;
    if (negId) {
      setRefreshing(true);
      negotiationApi
        .getById(negId)
        .then((res) => {
          if (res?.data) setNegotiation(res.data);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    } else if (booking?._id) {
      setRefreshing(true);
      negotiationApi
        .getMyNegotiations({ bookingId: booking._id })
        .then((res) => {
          const list = Array.isArray(res?.data?.negotiations) ? res.data.negotiations : [];
          const activeOrAgreed = list.find((n) =>
            ['pending_provider', 'pending_customer', 'accepted'].includes(n.status)
          );
          if (activeOrAgreed) setNegotiation(activeOrAgreed);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    }
  }, [visible, existingNegotiation?._id, booking?._id]);

  const handleSubmitInitialOffer = async () => {
    if (submitting || !booking?._id) return;
    const numeric = Number(offerAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setErrorText('Please enter a valid positive offer amount.');
      return;
    }
    setSubmitting(true);
    setErrorText(null);
    try {
      const res = await negotiationApi.createOffer({
        bookingId: booking._id,
        serviceId: booking.service?._id || booking.service,
        providerId: booking.provider?._id || booking.provider,
        amount: numeric,
        message: message.trim()
      });
      if (res?.data) {
        setNegotiation(res.data);
        setOfferAmount('');
        setMessage('');
        onNegotiationUpdated?.(res.data);
        Alert.alert('Offer Sent', `Your offer of ₹${res.data.currentOfferAmount} was sent to the customer.`);
      }
    } catch (err) {
      setErrorText(err?.response?.data?.error?.message || err?.message || 'Failed to submit offer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProviderRespond = async (action) => {
    if (submitting || !negotiation?._id) return;
    if (action === 'counter') {
      const numeric = Number(offerAmount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        setErrorText('Please enter a valid positive counter-offer amount.');
        return;
      }
    }
    setSubmitting(true);
    setErrorText(null);
    try {
      const payload = {
        action,
        message: message.trim(),
        ...(action === 'counter' ? { amount: Number(offerAmount) } : {})
      };
      const res = await negotiationApi.respond(negotiation._id, payload);
      if (res?.data) {
        setNegotiation(res.data);
        setOfferAmount('');
        setMessage('');
        onNegotiationUpdated?.(res.data);
        if (res.data.status === 'accepted') {
          Alert.alert('Price Agreed', `Final agreed price: ₹${res.data.finalAgreedPrice}`);
        }
      }
    } catch (err) {
      setErrorText(err?.response?.data?.error?.message || err?.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyAgreedPrice = async () => {
    if (applying || !negotiation?._id || !booking?._id) return;
    setApplying(true);
    setErrorText(null);
    try {
      const res = await negotiationApi.applyToBooking(negotiation._id, booking._id);
      const updatedNeg = res?.data?.negotiation || negotiation;
      setNegotiation(updatedNeg);
      await onNegotiationUpdated?.(updatedNeg, res?.data?.booking);
      Alert.alert(
        'Price Applied',
        `Booking price updated to ₹${updatedNeg.finalAgreedPrice}.`
      );
      onClose?.();
    } catch (err) {
      setErrorText(
        err?.response?.data?.error?.message ||
          err?.message ||
          'Failed to apply agreed price to booking.'
      );
    } finally {
      setApplying(false);
    }
  };

  const statusMeta = STATUS_META[negotiation?.status] || STATUS_META.pending_customer;
  const displayListed =
    negotiation?.originalListedPrice ||
    booking?.originalServicePrice ||
    booking?.pricing?.basePrice ||
    booking?.service?.price ||
    0;
  const roundsRemaining = negotiation
    ? Math.max(0, (negotiation.maxCounterRounds || 3) - (negotiation.counterRoundsUsed || 0))
    : 3;

  const canModifyBooking =
    ['pending', 'accepted'].includes(booking?.status) && booking?.paymentStatus !== 'paid';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
              <Text style={styles.title}>Negotiate Price</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {booking?.bookingReference || ''} • {booking?.service?.name || 'Service'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={styles.priceBanner}>
              <View>
                <Text style={styles.priceLabel}>Listed Price</Text>
                <Text style={styles.listedPrice}>₹{displayListed}</Text>
              </View>
              {negotiation ? (
                <View>
                  <Text style={styles.priceLabel}>
                    {negotiation.status === 'accepted' ? 'Agreed Price' : 'Current Offer'}
                  </Text>
                  <Text style={styles.offerHighlight}>
                    ₹{negotiation.finalAgreedPrice || negotiation.currentOfferAmount}
                  </Text>
                </View>
              ) : null}
              {negotiation ? (
                <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                  <Text style={[styles.statusText, { color: statusMeta.color }]}>
                    {statusMeta.label}
                  </Text>
                </View>
              ) : null}
            </View>

            {refreshing ? <ActivityIndicator color={colors.primary} style={{ marginVertical: 14 }} /> : null}

            {errorText ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            ) : null}

            {negotiation?.offers?.length > 0 ? (
              <View style={styles.timelineSection}>
                <Text style={styles.sectionLabel}>Offer History</Text>
                {negotiation.offers.map((entry, idx) => {
                  const isCust = entry.actorRole === 'customer';
                  const isProv = entry.actorRole === 'provider';
                  return (
                    <View
                      key={entry._id || idx}
                      style={[
                        styles.timelineCard,
                        isProv ? styles.providerCard : isCust ? styles.customerCard : styles.systemCard
                      ]}
                    >
                      <View style={styles.timelineTop}>
                        <Text style={styles.actorLabel}>
                          {isProv ? 'Your Offer' : isCust ? 'Customer Offer' : 'System'}
                          {entry.round > 0 ? ` • Round ${entry.round}` : ''}
                        </Text>
                        <Text style={styles.timelineAmount}>₹{entry.amount}</Text>
                      </View>
                      {entry.message ? <Text style={styles.timelineMsg}>{entry.message}</Text> : null}
                      <Text style={styles.timelineAction}>
                        {String(entry.action || '').replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {canModifyBooking &&
            (!negotiation || ['rejected', 'withdrawn', 'expired'].includes(negotiation.status)) ? (
              <View style={styles.formBox}>
                <Text style={styles.sectionLabel}>Your Offer Amount (₹)</Text>
                <TextInput
                  style={styles.input}
                  value={offerAmount}
                  onChangeText={setOfferAmount}
                  placeholder={`Enter amount (up to ₹${displayListed})`}
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
                <Text style={styles.sectionLabel}>Optional Message</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={message}
                  onChangeText={setMessage}
                  placeholder="Add an optional note for the customer..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                  maxLength={500}
                />
                <TouchableOpacity
                  style={[styles.primaryBtn, submitting && styles.disabledBtn]}
                  onPress={handleSubmitInitialOffer}
                  disabled={submitting}
                >
                  {submitting ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryBtnText}>Send Price Offer</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            {canModifyBooking && negotiation?.status === 'pending_customer' ? (
              <View style={styles.waitBox}>
                <Text style={styles.waitText}>
                  Waiting for customer response to ₹{negotiation.currentOfferAmount}. ({roundsRemaining}{' '}
                  counter-offer rounds remaining)
                </Text>
              </View>
            ) : null}

            {canModifyBooking && negotiation?.status === 'pending_provider' ? (
              <View style={styles.formBox}>
                <TouchableOpacity
                  style={[styles.acceptBtn, submitting && styles.disabledBtn]}
                  onPress={() => handleProviderRespond('accept')}
                  disabled={submitting}
                >
                  <Text style={styles.primaryBtnText}>
                    Accept Customer Offer (₹{negotiation.currentOfferAmount})
                  </Text>
                </TouchableOpacity>

                {roundsRemaining > 0 ? (
                  <>
                    <Text style={[styles.sectionLabel, { marginTop: 14 }]}>
                      Or Send Counter Offer ({roundsRemaining} rounds left)
                    </Text>
                    <TextInput
                      style={styles.input}
                      value={offerAmount}
                      onChangeText={setOfferAmount}
                      placeholder={`Counter amount (up to ₹${displayListed})`}
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                    />
                    <TextInput
                      style={[styles.input, styles.textArea]}
                      value={message}
                      onChangeText={setMessage}
                      placeholder="Optional note for customer..."
                      placeholderTextColor={colors.textMuted}
                      multiline
                      maxLength={500}
                    />
                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { flex: 1 }]}
                        onPress={() => handleProviderRespond('counter')}
                        disabled={submitting}
                      >
                        <Text style={styles.primaryBtnText}>Send Counter</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.dangerOutlineBtn}
                        onPress={() => handleProviderRespond('reject')}
                        disabled={submitting}
                      >
                        <Text style={styles.dangerOutlineText}>Reject</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <TouchableOpacity
                    style={[styles.dangerOutlineBtn, { marginTop: 10 }]}
                    onPress={() => handleProviderRespond('reject')}
                    disabled={submitting}
                  >
                    <Text style={styles.dangerOutlineText}>Reject Offer</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : null}

            {negotiation?.status === 'accepted' ? (
              <View style={styles.agreedBox}>
                <Ionicons name="checkmark-circle" size={22} color="#10B981" />
                <Text style={styles.agreedText}>
                  Final Agreed Price: ₹{negotiation.finalAgreedPrice} (immutable)
                </Text>
                {booking?._id && canModifyBooking ? (
                  <TouchableOpacity
                    style={[styles.acceptBtn, { marginTop: 6, alignSelf: 'stretch' }, applying && { opacity: 0.7 }]}
                    onPress={handleApplyAgreedPrice}
                    disabled={applying}
                  >
                    {applying ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.primaryBtnText}>
                        Use ₹{negotiation.finalAgreedPrice}
                      </Text>
                    )}
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.card || (isDark ? '#141125' : '#FFFFFF'),
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      maxHeight: '88%',
      paddingBottom: 24
    },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: 18,
      borderBottomWidth: 1,
      borderBottomColor: colors.border
    },
    title: { fontSize: 18, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    closeBtn: { padding: 4 },
    body: { padding: 18 },
    priceBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: isDark ? '#1D1833' : '#F5F3FF',
      borderRadius: 14,
      padding: 14,
      marginBottom: 14
    },
    priceLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
    listedPrice: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
    offerHighlight: { fontSize: 19, fontWeight: '800', color: '#8B5CF6', marginTop: 2 },
    statusBadge: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
    statusText: { fontSize: 11, fontWeight: '700' },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      backgroundColor: 'rgba(239,68,68,0.12)',
      padding: 10,
      borderRadius: 10,
      marginBottom: 12
    },
    errorText: { color: '#EF4444', fontSize: 12, flex: 1 },
    timelineSection: { marginBottom: 14 },
    sectionLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 },
    timelineCard: { borderRadius: 12, padding: 12, marginBottom: 8, borderLeftWidth: 3 },
    providerCard: { backgroundColor: isDark ? '#13242E' : '#ECFDF5', borderLeftColor: '#10B981' },
    customerCard: { backgroundColor: isDark ? '#1C1736' : '#F3E8FF', borderLeftColor: '#8B5CF6' },
    systemCard: { backgroundColor: isDark ? '#1E2028' : '#F3F4F6', borderLeftColor: '#6B7280' },
    timelineTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    actorLabel: { fontSize: 12, fontWeight: '700', color: colors.textPrimary },
    timelineAmount: { fontSize: 15, fontWeight: '800', color: colors.textPrimary },
    timelineMsg: { fontSize: 12, color: colors.textSecondary, marginTop: 4 },
    timelineAction: { fontSize: 10, fontWeight: '700', color: colors.textMuted, marginTop: 4 },
    formBox: { marginTop: 4 },
    input: {
      backgroundColor: isDark ? '#0E0C1A' : '#F9FAFB',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: colors.textPrimary,
      fontSize: 14,
      marginBottom: 10
    },
    textArea: { minHeight: 68, textAlignVertical: 'top' },
    primaryBtn: {
      backgroundColor: '#7C3AED',
      paddingVertical: 13,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center'
    },
    acceptBtn: {
      backgroundColor: '#10B981',
      paddingVertical: 13,
      paddingHorizontal: 18,
      borderRadius: 12,
      alignItems: 'center',
      justifyContent: 'center'
    },
    primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
    disabledBtn: { opacity: 0.6 },
    actionRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
    dangerOutlineBtn: {
      borderWidth: 1,
      borderColor: '#EF4444',
      paddingVertical: 12,
      paddingHorizontal: 16,
      borderRadius: 12,
      alignItems: 'center'
    },
    dangerOutlineText: { color: '#EF4444', fontWeight: '700', fontSize: 13 },
    waitBox: { backgroundColor: isDark ? '#1A162D' : '#FFFBEB', borderRadius: 12, padding: 14 },
    waitText: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
    agreedBox: {
      backgroundColor: 'rgba(16,185,129,0.12)',
      borderRadius: 14,
      padding: 16,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8
    },
    agreedText: { color: '#10B981', fontWeight: '800', fontSize: 15 }
  });
