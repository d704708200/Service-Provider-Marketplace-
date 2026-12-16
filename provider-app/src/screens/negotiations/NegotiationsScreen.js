import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  Switch,
  Alert,
  ActivityIndicator
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { negotiationApi } from '../../services/api';
import { Header, Card, Badge, LoadingScreen } from '../../components/common';

const STATUS_BADGE = {
  pending_provider: { label: 'Awaiting Your Response', variant: 'warning' },
  pending_customer: { label: 'Counter Sent', variant: 'primary' },
  accepted: { label: 'Agreed', variant: 'success' },
  rejected: { label: 'Rejected', variant: 'danger' },
  withdrawn: { label: 'Withdrawn', variant: 'secondary' },
  expired: { label: 'Expired', variant: 'secondary' }
};

export default function NegotiationsScreen({ navigation }) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

  const [negotiations, setNegotiations] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [acceptsNegotiation, setAcceptsNegotiation] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeCounterId, setActiveCounterId] = useState(null);
  const [counterAmount, setCounterAmount] = useState('');
  const [counterMessage, setCounterMessage] = useState('');
  const [submittingId, setSubmittingId] = useState(null);

  const fetchNegotiations = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) setRefreshing(true);
      const res = await negotiationApi.getMyNegotiations();
      const data = res?.data || {};
      setNegotiations(Array.isArray(data.negotiations) ? data.negotiations : []);
      setPendingCount(Number(data.pendingCount || 0));
      if (data.acceptsNegotiation !== undefined) {
        setAcceptsNegotiation(Boolean(data.acceptsNegotiation));
      }
    } catch (err) {
      Alert.alert('Error', err?.response?.data?.error?.message || 'Failed to load negotiations.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      fetchNegotiations();
    }, [fetchNegotiations])
  );

  const handleTogglePreference = async (val) => {
    setAcceptsNegotiation(val);
    try {
      await negotiationApi.togglePreference(val);
    } catch (err) {
      setAcceptsNegotiation(!val);
      Alert.alert('Update Failed', err?.response?.data?.error?.message || 'Could not update preference.');
    }
  };

  const handleRespond = async (negId, action) => {
    if (submittingId) return;
    if (action === 'counter') {
      const numeric = Number(counterAmount);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        Alert.alert('Invalid Amount', 'Please enter a valid positive counter-offer amount.');
        return;
      }
    }
    setSubmittingId(negId);
    try {
      await negotiationApi.respond(negId, {
        action,
        message: counterMessage.trim(),
        ...(action === 'counter' ? { amount: Number(counterAmount) } : {})
      });
      setActiveCounterId(null);
      setCounterAmount('');
      setCounterMessage('');
      await fetchNegotiations();
    } catch (err) {
      Alert.alert('Action Failed', err?.response?.data?.error?.message || err?.message || 'Could not process response.');
    } finally {
      setSubmittingId(null);
    }
  };

  const renderItem = ({ item }) => {
    const meta = STATUS_BADGE[item.status] || STATUS_BADGE.pending_provider;
    const customerName = item.customer?.user?.name || 'Customer';
    const isBusy = submittingId === item._id;
    const roundsLeft = Math.max(0, (item.maxCounterRounds || 3) - (item.counterRoundsUsed || 0));
    const isCounterOpen = activeCounterId === item._id;

    return (
      <Card style={styles.card}>
        <View style={styles.topRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.serviceTitle}>{item.service?.name || 'Service'}</Text>
            <Text style={styles.subText}>
              {customerName} • {item.negotiationReference}
            </Text>
          </View>
          <Badge label={meta.label} variant={meta.variant} size="sm" />
        </View>

        {item.booking?.bookingReference ? (
          <Text style={styles.bookingRef}>Booking: {item.booking.bookingReference}</Text>
        ) : null}

        <View style={styles.priceBox}>
          <View>
            <Text style={styles.priceCaption}>Listed Price</Text>
            <Text style={styles.listedVal}>₹{item.originalListedPrice}</Text>
          </View>
          <View>
            <Text style={styles.priceCaption}>
              {item.status === 'accepted' ? 'Final Agreed' : 'Current Offer'}
            </Text>
            <Text style={styles.offerVal}>₹{item.finalAgreedPrice || item.currentOfferAmount}</Text>
          </View>
          <View>
            <Text style={styles.priceCaption}>Expires</Text>
            <Text style={styles.expiryText}>
              {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString('en-IN') : '-'}
            </Text>
          </View>
        </View>

        {/* Full Offer Timeline */}
        {Array.isArray(item.offers) && item.offers.length > 0 ? (
          <View style={styles.historyWrap}>
            {item.offers.map((o, idx) => (
              <View
                key={o._id || idx}
                style={[
                  styles.offerRow,
                  o.actorRole === 'customer' ? styles.custBubble : styles.provBubble
                ]}
              >
                <View style={styles.offerRowHeader}>
                  <Text style={styles.offerActor}>
                    {o.actorRole === 'customer' ? 'Customer' : o.actorRole === 'provider' ? 'You' : 'System'}
                    {o.round > 0 ? ` (Round ${o.round})` : ''}
                  </Text>
                  <Text style={styles.offerRowAmt}>₹{o.amount}</Text>
                </View>
                {o.message ? <Text style={styles.offerRowMsg}>{o.message}</Text> : null}
              </View>
            ))}
          </View>
        ) : null}

        {item.status === 'pending_provider' ? (
          <View style={styles.actionsWrap}>
            {isCounterOpen ? (
              <View style={styles.counterForm}>
                <TextInput
                  style={styles.input}
                  value={counterAmount}
                  onChangeText={setCounterAmount}
                  placeholder={`Counter amount (₹${item.minAllowedPrice} - ₹${item.originalListedPrice})`}
                  placeholderTextColor={colors.textMuted}
                  keyboardType="numeric"
                />
                <TextInput
                  style={styles.input}
                  value={counterMessage}
                  onChangeText={setCounterMessage}
                  placeholder="Optional message to customer..."
                  placeholderTextColor={colors.textMuted}
                />
                <View style={styles.btnRow}>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1 }]}
                    onPress={() => handleRespond(item._id, 'counter')}
                    disabled={isBusy}
                  >
                    {isBusy ? <ActivityIndicator color="#FFF" /> : <Text style={styles.btnText}>Send Counter</Text>}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => setActiveCounterId(null)}
                    disabled={isBusy}
                  >
                    <Text style={styles.outlineText}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[styles.acceptBtn, { flex: 1 }]}
                  onPress={() => handleRespond(item._id, 'accept')}
                  disabled={isBusy}
                >
                  <Text style={styles.btnText}>Accept ₹{item.currentOfferAmount}</Text>
                </TouchableOpacity>
                {roundsLeft > 0 ? (
                  <TouchableOpacity
                    style={[styles.primaryBtn, { flex: 1 }]}
                    onPress={() => {
                      setActiveCounterId(item._id);
                      setCounterAmount('');
                      setCounterMessage('');
                    }}
                    disabled={isBusy}
                  >
                    <Text style={styles.btnText}>Counter</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.rejectBtn}
                  onPress={() => handleRespond(item._id, 'reject')}
                  disabled={isBusy}
                >
                  <Text style={styles.rejectText}>Reject</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : null}
      </Card>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <Header
        title={`Price Negotiations${pendingCount > 0 ? ` (${pendingCount})` : ''}`}
        showBack
        onBack={() => navigation.goBack()}
      />

      <View style={styles.prefBar}>
        <View style={{ flex: 1 }}>
          <Text style={styles.prefTitle}>Accept Price Negotiations</Text>
          <Text style={styles.prefSub}>Allow customers to send offers on eligible services</Text>
        </View>
        <Switch
          value={acceptsNegotiation}
          onValueChange={handleTogglePreference}
          trackColor={{ false: '#3F3F46', true: '#7C3AED' }}
          thumbColor="#FFFFFF"
        />
      </View>

      {loading ? (
        <LoadingScreen message="Loading price negotiations..." />
      ) : (
        <FlatList
          data={negotiations}
          keyExtractor={(item) => item._id}
          renderItem={renderItem}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(24, insets.bottom + 16) }
          ]}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={() => fetchNegotiations(true)} />
          }
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="pricetags-outline" size={44} color={colors.textMuted} />
              <Text style={styles.emptyText}>No price negotiation requests yet.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const createStyles = (colors, isDark) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    prefBar: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingVertical: 12,
      backgroundColor: isDark ? '#1A162D' : '#F5F3FF',
      borderBottomWidth: 1,
      borderBottomColor: colors.border
    },
    prefTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
    prefSub: { fontSize: 11, color: colors.textSecondary, marginTop: 2 },
    listContent: { padding: 16, paddingBottom: 40 },
    card: { marginBottom: 14, padding: 14 },
    topRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
    serviceTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary },
    subText: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    bookingRef: { fontSize: 12, color: '#8B5CF6', fontWeight: '600', marginTop: 6 },
    priceBox: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      backgroundColor: isDark ? '#120F21' : '#F9FAFB',
      borderRadius: 10,
      padding: 10,
      marginTop: 10
    },
    priceCaption: { fontSize: 10, color: colors.textSecondary, fontWeight: '600' },
    listedVal: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginTop: 2 },
    offerVal: { fontSize: 16, fontWeight: '800', color: '#8B5CF6', marginTop: 2 },
    expiryText: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
    historyWrap: { marginTop: 10, gap: 6 },
    offerRow: { borderRadius: 8, padding: 8, borderLeftWidth: 3 },
    custBubble: { backgroundColor: isDark ? '#1E1938' : '#F3E8FF', borderLeftColor: '#8B5CF6' },
    provBubble: { backgroundColor: isDark ? '#12262D' : '#ECFDF5', borderLeftColor: '#10B981' },
    offerRowHeader: { flexDirection: 'row', justifyContent: 'space-between' },
    offerActor: { fontSize: 11, fontWeight: '700', color: colors.textPrimary },
    offerRowAmt: { fontSize: 12, fontWeight: '800', color: colors.textPrimary },
    offerRowMsg: { fontSize: 11, color: colors.textSecondary, marginTop: 3 },
    actionsWrap: { marginTop: 12 },
    btnRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    acceptBtn: { backgroundColor: '#10B981', paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
    primaryBtn: { backgroundColor: '#7C3AED', paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
    btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
    rejectBtn: {
      borderWidth: 1,
      borderColor: '#EF4444',
      paddingVertical: 9,
      paddingHorizontal: 14,
      borderRadius: 10,
      alignItems: 'center'
    },
    rejectText: { color: '#EF4444', fontWeight: '700', fontSize: 13 },
    outlineBtn: {
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 10
    },
    outlineText: { color: colors.textSecondary, fontWeight: '600', fontSize: 13 },
    counterForm: { gap: 8 },
    input: {
      backgroundColor: isDark ? '#0D0B18' : '#FFFFFF',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      color: colors.textPrimary,
      fontSize: 13
    },
    emptyBox: { alignItems: 'center', marginTop: 60, gap: 10 },
    emptyText: { color: colors.textSecondary, fontSize: 14 }
  });
