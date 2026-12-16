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
  pending_provider: { label: 'Awaiting Provider', color: '#F59E0B', bg: 'rgba(245,158,11,0.14)' },
  pending_customer: { label: 'Counter Offer Received', color: '#8B5CF6', bg: 'rgba(139,92,246,0.16)' },
  accepted: { label: 'Price Agreed', color: '#10B981', bg: 'rgba(16,185,129,0.16)' },
  rejected: { label: 'Declined', color: '#EF4444', bg: 'rgba(239,68,68,0.14)' },
  withdrawn: { label: 'Withdrawn', color: '#9CA3AF', bg: 'rgba(156,163,175,0.14)' },
  expired: { label: 'Expired', color: '#9CA3AF', bg: 'rgba(156,163,175,0.14)' }
};

export default function PriceNegotiationModal({
  visible,
  onClose,
  service,
  provider,
  bookingId = null,
  listedPrice = 0,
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
    if (existingNegotiation?._id) {
      setRefreshing(true);
      negotiationApi
        .getById(existingNegotiation._id)
        .then((res) => {
          if (res?.data) setNegotiation(res.data);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    } else if (bookingId) {
      // Strict booking-wise isolation: never fall back to providerId + serviceId for an existing booking
      setRefreshing(true);
      negotiationApi
        .getMyNegotiations({ bookingId })
        .then((res) => {
          const list = Array.isArray(res?.data) ? res.data : [];
          const activeOrAgreed = list.find(
            (n) =>
              String(n.booking?._id || n.booking || '') === String(bookingId) &&
              ['pending_provider', 'pending_customer', 'accepted'].includes(n.status)
          );
          if (activeOrAgreed) setNegotiation(activeOrAgreed);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    } else if (service?._id && provider?._id) {
      // Pre-booking flow: only fetch unlinked negotiations (booking: null)
      setRefreshing(true);
      negotiationApi
        .getMyNegotiations({ providerId: provider._id, serviceId: service._id, unlinkedOnly: true })
        .then((res) => {
          const list = Array.isArray(res?.data) ? res.data : [];
          const activeOrAgreed = list.find(
            (n) =>
              !n.booking &&
              ['pending_provider', 'pending_customer', 'accepted'].includes(n.status)
          );
          if (activeOrAgreed) setNegotiation(activeOrAgreed);
        })
        .catch(() => {})
        .finally(() => setRefreshing(false));
    }
  }, [visible, existingNegotiation?._id, bookingId, service?._id, provider?._id]);

  const handleSubmitInitialOffer = async () => {
    if (submitting) return;
    const resolvedServiceId = service?._id || service;
    const resolvedProviderId = provider?._id || provider;
    if (!bookingId && (!resolvedServiceId || !resolvedProviderId)) {
      setErrorText('Missing service or provider details for this negotiation.');
      return;
    }
    const numeric = Number(offerAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setErrorText('Please enter a valid positive offer amount.');
      return;
    }
    setSubmitting(true);
    setErrorText(null);
    try {
      const res = await negotiationApi.createOffer({
        serviceId: resolvedServiceId || undefined,
        providerId: resolvedProviderId || undefined,
        bookingId: bookingId || undefined,
        amount: numeric,
        message: message.trim()
      });
      if (res?.data) {
        setNegotiation(res.data);
        setOfferAmount('');
        setMessage('');
        onNegotiationUpdated?.(res.data);
        Alert.alert('Offer Sent', `Your price offer of ₹${res.data.currentOfferAmount} has been submitted.`);
      }
    } catch (err) {
      setErrorText(err?.response?.data?.error?.message || err?.message || 'Failed to submit offer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCustomerRespond = async (action) => {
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
    if (applying || !negotiation?._id) return;
    if (!bookingId) {
      await onNegotiationUpdated?.(negotiation);
      onClose?.();
      return;
    }
    setApplying(true);
    setErrorText(null);
    try {
      const res = await negotiationApi.applyToBooking(negotiation._id, bookingId);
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

  const statusMeta = STATUS_META[negotiation?.status] || STATUS_META.pending_provider;
  const displayListed = negotiation?.originalListedPrice || listedPrice || service?.price || 0;
  const roundsRemaining = negotiation
    ? Math.max(0, (negotiation.maxCounterRounds || 3) - (negotiation.counterRoundsUsed || 0))
    : 3;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Negotiate Price</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {service?.name || 'Service'} • {provider?.businessName || 'Provider'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.body}>
            <View style={styles.priceBanner}>
              <View style={styles.priceCol}>
                <Text style={styles.priceLabel}>Listed Price</Text>
                <Text style={styles.listedPrice}>₹{displayListed}</Text>
              </View>
              {negotiation ? (
                <View style={styles.priceCol}>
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

            {refreshing ? (
              <ActivityIndicator color={colors.primary} style={{ marginVertical: 16 }} />
            ) : null}

            {errorText ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle" size={16} color="#EF4444" />
                <Text style={styles.errorText}>{errorText}</Text>
              </View>
            ) : null}

            {/* Offer Timeline */}
            {negotiation?.offers?.length > 0 ? (
              <View style={styles.timelineSection}>
                <Text style={styles.sectionLabel}>Negotiation History</Text>
                {negotiation.offers.map((entry, idx) => {
                  const isCust = entry.actorRole === 'customer';
                  const isProv = entry.actorRole === 'provider';
                  return (
                    <View
                      key={entry._id || idx}
                      style={[
                        styles.timelineCard,
                        isCust ? styles.customerCard : isProv ? styles.providerCard : styles.systemCard
                      ]}
                    >
                      <View style={styles.timelineTop}>
                        <Text style={styles.actorLabel}>
                          {isCust ? 'Your Offer' : isProv ? 'Provider Counter' : 'System'}
                          {entry.round > 0 ? ` • Round ${entry.round}` : ''}
                        </Text>
                        <Text style={styles.timelineAmount}>₹{entry.amount}</Text>
                      </View>
                      {entry.message ? (
                        <Text style={styles.timelineMsg}>{entry.message}</Text>
                      ) : null}
                      <Text style={styles.timelineAction}>
                        {String(entry.action || '').replace(/_/g, ' ').toUpperCase()}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}

            {/* Form when no active negotiation OR when customer can counter */}
            {!negotiation || ['rejected', 'withdrawn', 'expired'].includes(negotiation.status) ? (
              <View style={styles.formBox}>
                <Text style={styles.sectionLabel}>Propose Your Price (₹)</Text>
                <TextInput
                  style={styles.input}
                  value={offerAmount}
                  onChangeText={setOfferAmount}
                  placeholder={`Enter amount below ₹${displayListed}`}
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
                <Text style={styles.sectionLabel}>Message (Optional)</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  value={message}
                  onChangeText={setMessage}
                  placeholder="Briefly explain your offer..."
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
                    <Text style={styles.primaryBtnText}>Send Offer</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : null}

            {negotiation?.status === 'pending_provider' ? (
              <View style={styles.waitBox}>
                <Text style={styles.waitText}>
                  Waiting for {provider?.businessName || 'the provider'} to respond to your ₹
                  {negotiation.currentOfferAmount} offer.
                </Text>
                <TouchableOpacity
                  style={styles.dangerOutlineBtn}
                  onPress={() => handleCustomerRespond('withdraw')}
                  disabled={submitting}
                >
                  <Text style={styles.dangerOutlineText}>Withdraw Offer</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {negotiation?.status === 'pending_customer' ? (
              <View style={styles.formBox}>
                <TouchableOpacity
                  style={[styles.acceptBtn, submitting && styles.disabledBtn]}
                  onPress={() => handleCustomerRespond('accept')}
                  disabled={submitting}
                >
                  <Text style={styles.primaryBtnText}>
                    Accept Counter Offer (₹{negotiation.currentOfferAmount})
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
                      placeholder="Enter counter offer ₹"
                      placeholderTextColor={colors.textMuted}
                      keyboardType="numeric"
                    />
                    <TextInput
                      style={[styles.input, styles.textArea]}
                      value={message}
                      onChangeText={setMessage}
                      placeholder="Optional note for provider..."
                      placeholderTextColor={colors.textMuted}
                      multiline
                      maxLength={500}
                    />
                    <View style={styles.actionRow}>
                      <TouchableOpacity
                        style={[styles.primaryBtn, { flex: 1 }]}
                        onPress={() => handleCustomerRespond('counter')}
                        disabled={submitting}
                      >
                        <Text style={styles.primaryBtnText}>Send Counter</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.dangerOutlineBtn}
                        onPress={() => handleCustomerRespond('reject')}
                        disabled={submitting}
                      >
                        <Text style={styles.dangerOutlineText}>Decline</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                ) : (
                  <TouchableOpacity
                    style={[styles.dangerOutlineBtn, { marginTop: 10 }]}
                    onPress={() => handleCustomerRespond('reject')}
                    disabled={submitting}
                  >
                    <Text style={styles.dangerOutlineText}>Decline Counter Offer</Text>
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
                <TouchableOpacity
                  style={[styles.acceptBtn, applying && { opacity: 0.7 }]}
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
    overlay: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.65)',
      justifyContent: 'flex-end'
    },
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
    priceCol: {},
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
    timelineCard: {
      borderRadius: 12,
      padding: 12,
      marginBottom: 8,
      borderLeftWidth: 3
    },
    customerCard: {
      backgroundColor: isDark ? '#1C1736' : '#F3E8FF',
      borderLeftColor: '#8B5CF6'
    },
    providerCard: {
      backgroundColor: isDark ? '#13242E' : '#ECFDF5',
      borderLeftColor: '#10B981'
    },
    systemCard: {
      backgroundColor: isDark ? '#1E2028' : '#F3F4F6',
      borderLeftColor: '#6B7280'
    },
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
    waitBox: {
      backgroundColor: isDark ? '#1A162D' : '#FFFBEB',
      borderRadius: 12,
      padding: 14,
      gap: 12
    },
    waitText: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
    agreedBox: {
      backgroundColor: 'rgba(16,185,129,0.12)',
      borderRadius: 14,
      padding: 16,
      alignItems: 'center',
      gap: 10
    },
    agreedText: { color: '#10B981', fontWeight: '800', fontSize: 15 }
  });
