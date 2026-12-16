import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Image,
  Alert,
  Platform
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useNotifications } from '../../context/NotificationContext';
import { useRequests } from '../../context/RequestContext';
import { bookingApi, providerApi, walletApi, negotiationApi } from '../../services/api';
import { getApiBaseUrl } from '../../config/env';
import { Card, Badge, Button } from '../../components/common';
import { spacing, typography, borderRadius } from '../../theme';

export default function DashboardScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user, profile: authProfile, checkAuthSession } = useAuth();
  const { unreadCount, refreshUnreadCount } = useNotifications();
  const { setPendingRequestsCount } = useRequests();

  const [profile, setProfile] = useState(authProfile);
  const [pendingRequests, setPendingRequests] = useState([]);
  const [activeBookings, setActiveBookings] = useState([]);
  const [completedBookings, setCompletedBookings] = useState([]);
  const [isAvailable, setIsAvailable] = useState(true);
  const [toggleLoading, setToggleLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [imageLoading, setImageLoading] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [cacheBuster, setCacheBuster] = useState(Date.now());
  const [walletSummary, setWalletSummary] = useState(null);
  const [pendingNegotiationsCount, setPendingNegotiationsCount] = useState(0);

  // Helper to format avatar URL with full backend base URL for relative paths
  const getFullAvatarUrl = useCallback((avatarPath) => {
    if (!avatarPath || typeof avatarPath !== 'string') return null;
    const trimmed = avatarPath.trim();
    if (!trimmed || trimmed === 'undefined' || trimmed === 'null') return null;
    let url = trimmed;
    if (url.startsWith('/')) {
      const baseUrl = getApiBaseUrl().replace(/\/api\/?$/, '');
      url = `${baseUrl}${url}`;
    }
    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}v=${cacheBuster}`;
  }, [cacheBuster]);

  const handlePickAndUploadPhoto = async () => {
    if (uploadingPhoto) return;

    try {
      // Android Photo Picker does not require broad media library permissions
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      if (!asset.uri) {
        Alert.alert('Upload Error', 'Selected image could not be loaded.');
        return;
      }

      setUploadingPhoto(true);
      setImageError(false);

      const formData = new FormData();
      const uri = asset.uri;
      const cleanExt = (asset.mimeType?.includes('png') || uri.endsWith('.png')) ? 'png' : 'jpg';
      const safeFilename = `provider_avatar_${Date.now()}.${cleanExt}`;
      const safeMimeType = asset.mimeType || (cleanExt === 'png' ? 'image/png' : 'image/jpeg');

      if (Platform.OS === 'web') {
        if (asset.file instanceof Blob) {
          formData.append('avatar', asset.file, safeFilename);
        } else {
          const fetchRes = await fetch(uri);
          const blob = await fetchRes.blob();
          const file = new File([blob], safeFilename, { type: safeMimeType });
          formData.append('avatar', file, safeFilename);
        }
      } else {
        formData.append('avatar', {
          uri: Platform.OS === 'android' ? uri : uri.replace('file://', ''),
          name: safeFilename,
          type: safeMimeType
        });
      }

      const res = await providerApi.uploadAvatar(formData);
      if (res?.success && res.data) {
        setProfile(res.data);
        setCacheBuster(Date.now());
        setImageError(false);
        await checkAuthSession();
        Alert.alert('Success', 'Profile photo updated successfully!');
      } else {
        Alert.alert('Upload Failed', res?.message || 'Could not update profile photo.');
      }
    } catch (err) {
      console.error('Dashboard photo upload error:', err);
      Alert.alert(
        'Upload Failed',
        err.userMessage || err.message || 'An error occurred while uploading your profile photo.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const fetchDashboardData = useCallback(async () => {
    try {
      const [profileRes, pendingRes, acceptedRes, inProgressRes, completedRes, notifsRes, walletRes, negRes] = await Promise.all([
        providerApi.getProfile().catch(() => ({ data: null })),
        bookingApi.getPendingRequests().catch(() => ({ data: [] })),
        bookingApi.getHistory({ status: 'accepted' }).catch(() => ({ data: [] })),
        bookingApi.getHistory({ status: 'in_progress' }).catch(() => ({ data: [] })),
        bookingApi.getHistory({ status: 'completed' }).catch(() => ({ data: [] })),
        bookingApi.getNotifications({ unreadOnly: 'true' }).catch(() => ({ data: [], unreadCount: 0 })),
        walletApi.getSummary().catch(() => ({ data: null })),
        negotiationApi.getMyNegotiations({ status: 'pending_provider' }).catch(() => ({ data: { pendingCount: 0 } }))
      ]);

      setPendingNegotiationsCount(Number(negRes?.data?.pendingCount || 0));

      if (walletRes?.data) {
        setWalletSummary(walletRes.data);
      }

      if (profileRes?.data) {
        setProfile(profileRes.data);
        setIsAvailable(Boolean(profileRes.data.isAvailable));
        setImageError(false);
        setCacheBuster(Date.now());
      }

      const pendingList = pendingRes?.data || [];
      setPendingRequests(pendingList);
      setPendingRequestsCount(pendingList.length);
      refreshUnreadCount();
      const active = [...(acceptedRes?.data || []), ...(inProgressRes?.data || [])];
      setActiveBookings(active);
      setCompletedBookings(completedRes?.data || []);
    } catch (err) {
      console.warn('Dashboard fetch error:', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [fetchDashboardData]);

  useFocusEffect(
    useCallback(() => {
      fetchDashboardData();
    }, [fetchDashboardData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchDashboardData();
  };

  const handleToggleAvailability = async (value) => {
    setIsAvailable(value);
    setToggleLoading(true);
    try {
      const res = await providerApi.updateProfile({ isAvailable: value });
      if (res?.success && res.data) {
        setProfile(res.data);
        setIsAvailable(Boolean(res.data.isAvailable));
      }
      await checkAuthSession();
    } catch (err) {
      // Revert if error
      setIsAvailable(!value);
    } finally {
      setToggleLoading(false);
    }
  };

  const verificationStatus = profile?.verificationStatus || 'pending';
  const providerDisplayName = profile?.businessName || profile?.user?.name || user?.name || 'Service Provider';
  const rawAvatarPath = profile?.user?.avatar || user?.avatar || profile?.avatar;
  const avatarUrl = !imageError ? getFullAvatarUrl(rawAvatarPath) : null;
  // Reset error flag when avatar source changes to allow reloading
  useEffect(() => {
    if (rawAvatarPath) {
      setImageError(false);
    }
  }, [rawAvatarPath]);

  return (
    <View style={styles.container}>
      {/* Top Header Row matching Customer App styling */}
      <View style={[styles.headerContainer, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerLeft}>
          <TouchableOpacity
            style={styles.providerAvatarCircle}
            onPress={handlePickAndUploadPhoto}
            activeOpacity={0.8}
            disabled={uploadingPhoto}
            accessibilityLabel="Update Profile Photo"
          >
            {avatarUrl ? (
              <Image
                source={{ uri: avatarUrl }}
                style={styles.avatarImage}
                onLoadStart={() => setImageLoading(true)}
                onLoadEnd={() => setImageLoading(false)}
                onError={() => {
                  setImageLoading(false);
                  setImageError(true);
                }}
              />
            ) : (
              <View style={styles.avatarFallback}>
                <Ionicons name="business" size={20} color="#A78BFA" />
              </View>
            )}

            {/* Loading Indicator Overlay */}
            {(imageLoading || uploadingPhoto) && (
              <View style={styles.avatarLoadingOverlay}>
                <ActivityIndicator size="small" color="#A78BFA" />
              </View>
            )}

            {/* Small camera edit badge */}
            <View style={styles.cameraIconBadge}>
              <Ionicons name="camera" size={10} color="#FFFFFF" />
            </View>
          </TouchableOpacity>

          <View style={styles.userTextCol}>
            <Text style={styles.greetingText}>Hello, {providerDisplayName.split(' ')[0]}</Text>
            <View style={styles.statusIndicatorRow}>
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: isAvailable ? '#10B981' : '#6B7280' }
                ]}
              />
              <Text style={styles.statusLabelText}>
                {isAvailable ? 'Online & Available' : 'Offline'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => navigation.navigate('Notifications')}
            activeOpacity={0.7}
            accessibilityLabel="Notifications"
          >
            <Ionicons name="notifications-outline" size={20} color={colors.textPrimary} />
            {unreadCount > 0 && (
              <View style={styles.headerBadge}>
                <Text style={styles.headerBadgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsHorizontalScrollIndicator={false}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#7C3AED']} />
        }
      >
        {/* Availability & Verification Banner */}
        <View style={styles.availabilityBanner}>
          <View style={styles.availabilityInfo}>
            <View style={styles.bannerBadgeRow}>
              <Badge
                label={verificationStatus.toUpperCase()}
                variant={
                  verificationStatus === 'verified'
                    ? 'success'
                    : verificationStatus === 'pending'
                    ? 'warning'
                    : 'danger'
                }
                size="sm"
              />
              <Text style={styles.dutyLabel}>
                {isAvailable ? 'RECEIVING REQUESTS' : 'PAUSED'}
              </Text>
            </View>
            <Text style={styles.bannerTitle}>
              {isAvailable ? 'You are currently Online' : 'You are currently Offline'}
            </Text>
            <Text style={styles.bannerSubtitle}>
              {isAvailable
                ? 'Nearby customers can book your active services in real time'
                : 'Turn your status online to accept incoming customer requests'}
            </Text>
          </View>
          <View style={styles.switchWrapper}>
            {toggleLoading ? (
              <ActivityIndicator size="small" color="#A78BFA" />
            ) : (
              <Switch
                value={isAvailable}
                onValueChange={handleToggleAvailability}
                trackColor={{ false: '#27272A', true: '#7C3AED' }}
                thumbColor={isAvailable ? '#FFFFFF' : '#A1A1AA'}
              />
            )}
          </View>
        </View>

        {/* Quick Wallet Glance Card */}
        <TouchableOpacity
          style={styles.walletGlanceCard}
          onPress={() => navigation.navigate('Wallet')}
          activeOpacity={0.8}
        >
          <View style={styles.walletGlanceLeft}>
            <View style={styles.walletIconCircle}>
              <Ionicons name="wallet" size={20} color={isDark ? '#C4B5FD' : colors.primary} />
            </View>
            <View>
              <Text style={styles.walletGlanceLabel}>WALLET AVAILABLE BALANCE</Text>
              <Text style={styles.walletGlanceAmount}>
                ₹{(walletSummary?.availableBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            </View>
          </View>
          <View style={styles.walletGlanceRight}>
            <View style={styles.walletPill}>
              <Text style={styles.walletPillText}>Wallet</Text>
              <Ionicons name="chevron-forward" size={14} color="#FFFFFF" />
            </View>
          </View>
        </TouchableOpacity>

        {/* Stats Grid */}
        <View style={styles.statsSection}>
          <View style={styles.statsRow}>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigation.navigate('RequestsTab')}
              activeOpacity={0.7}
            >
              <View style={styles.statIconBadge}>
                <Ionicons name="flash-outline" size={18} color="#F59E0B" />
              </View>
              <Text style={styles.statNumber}>{pendingRequests.length}</Text>
              <Text style={styles.statLabel}>Pending Requests</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigation.navigate('HistoryTab')}
              activeOpacity={0.7}
            >
              <View style={styles.statIconBadge}>
                <Ionicons name="calendar-outline" size={18} color="#7C3AED" />
              </View>
              <Text style={styles.statNumber}>{activeBookings.length}</Text>
              <Text style={styles.statLabel}>Active Bookings</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.statsRow}>
            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigation.navigate('HistoryTab')}
              activeOpacity={0.7}
            >
              <View style={styles.statIconBadge}>
                <Ionicons name="checkmark-done-outline" size={18} color="#10B981" />
              </View>
              <Text style={styles.statNumber}>
                {profile?.completedBookingsCount || completedBookings.length}
              </Text>
              <Text style={styles.statLabel}>Completed Jobs</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.statCard}
              onPress={() => navigation.navigate('Reviews')}
              activeOpacity={0.7}
            >
              <View style={styles.statIconBadge}>
                <Ionicons name="star" size={18} color="#F59E0B" />
              </View>
              <Text style={styles.statNumber}>
                {profile?.rating?.average
                  ? Number(profile.rating.average).toFixed(1)
                  : typeof profile?.rating === 'number' && profile.rating > 0
                  ? Number(profile.rating).toFixed(1)
                  : '5.0'}
              </Text>
              <Text style={styles.statLabel}>Client Rating</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Quick Management Shortcuts */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Provider Quick Actions</Text>
          </View>

          <View style={styles.quickGrid}>
            {[
              [
                {
                  key: 'requests',
                  title: 'Incoming Requests',
                  subtitle: 'Review requests',
                  icon: 'notifications-outline',
                  route: 'RequestsTab',
                  badge: pendingRequests.length,
                },
                {
                  key: 'bookings',
                  title: 'Bookings',
                  subtitle: 'Track active jobs',
                  icon: 'calendar-outline',
                  route: 'HistoryTab',
                },
                {
                  key: 'services',
                  title: 'My Services',
                  subtitle: 'Rates & catalog',
                  icon: 'pricetag-outline',
                  route: 'ServicesTab',
                },
              ],
              [
                {
                  key: 'wallet',
                  title: 'My Wallet',
                  subtitle: 'Payout & history',
                  icon: 'wallet-outline',
                  route: 'Wallet',
                },
                {
                  key: 'schedule',
                  title: 'Schedule',
                  subtitle: 'Working hours',
                  icon: 'time-outline',
                  route: 'Availability',
                },
                {
                  key: 'negotiations',
                  title: 'Negotiations',
                  subtitle: 'Price offers',
                  icon: 'pricetags-outline',
                  route: 'Negotiations',
                  badge: pendingNegotiationsCount,
                },
              ],
            ].map((row, rowIndex) => (
              <View key={`quick-row-${rowIndex}`} style={styles.quickRow}>
                {row.map((action) => (
                  <TouchableOpacity
                    key={action.key}
                    style={styles.quickActionCard}
                    onPress={() => navigation.navigate(action.route)}
                    activeOpacity={0.7}
                  >
                    {action.badge > 0 && (
                      <View style={styles.quickActionBadge}>
                        <Text style={styles.quickActionBadgeText}>
                          {action.badge > 99 ? '99+' : action.badge}
                        </Text>
                      </View>
                    )}
                    <View style={styles.quickIconCircle}>
                      <Ionicons
                        name={action.icon}
                        size={20}
                        color={isDark ? '#A78BFA' : colors.primary}
                      />
                    </View>
                    <Text
                      style={styles.quickActionTitle}
                      numberOfLines={2}
                      ellipsizeMode="tail"
                    >
                      {action.title}
                    </Text>
                    <Text
                      style={styles.quickActionSub}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                    >
                      {action.subtitle}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            ))}
          </View>
        </View>

        {/* Urgent Pending Requests Section */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Incoming Broadcasts</Text>
            <TouchableOpacity onPress={() => navigation.navigate('RequestsTab')}>
              <Text style={styles.seeAllText}>View all ({pendingRequests.length})</Text>
            </TouchableOpacity>
          </View>

          {pendingRequests.length === 0 ? (
            <Card style={styles.emptyCard}>
              <Ionicons name="radio-outline" size={32} color="#71717A" />
              <Text style={styles.emptyCardTitle}>No Pending Broadcasts</Text>
              <Text style={styles.emptyCardSub}>
                New customer service requests in your area will appear here immediately.
              </Text>
            </Card>
          ) : (
            pendingRequests.slice(0, 3).map((item) => (
              <Card
                key={item._id}
                style={styles.broadcastCard}
                onPress={() => navigation.navigate('BookingDetail', { bookingId: item._id })}
              >
                <View style={styles.cardHeaderRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.broadcastRef}>{item.bookingReference}</Text>
                    <Text style={styles.broadcastService}>
                      {item.service?.name || 'Service Request'}
                    </Text>
                  </View>
                  <Badge
                    label={item.bookingMode === 'instant' ? 'INSTANT' : 'SCHEDULED'}
                    variant={item.bookingMode === 'instant' ? 'warning' : 'primary'}
                    size="sm"
                  />
                </View>

                <View style={styles.metaRow}>
                  <Ionicons name="person-outline" size={14} color="#9CA3AF" />
                  <Text style={styles.metaText}>{item.customer?.user?.name || 'Customer'}</Text>
                </View>

                <View style={styles.metaRow}>
                  <Ionicons name="location-outline" size={14} color="#9CA3AF" />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {item.address?.city} {item.address?.zipCode ? `• ${item.address.zipCode}` : ''}
                  </Text>
                </View>

                <View style={styles.cardFooter}>
                  <Text style={styles.cardPrice}>
                    ₹{item.pricing?.totalAmount?.toLocaleString('en-IN') || 0}
                  </Text>
                  <View style={styles.viewLink}>
                    <Text style={styles.viewLinkText}>Review Request</Text>
                    <Ionicons name="arrow-forward" size={13} color="#A78BFA" />
                  </View>
                </View>
              </Card>
            ))
          )}
        </View>

        {/* Active Jobs in Progress */}
        {activeBookings.length > 0 && (
          <View style={styles.sectionContainer}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Active Scheduled Jobs</Text>
              <TouchableOpacity onPress={() => navigation.navigate('HistoryTab')}>
                <Text style={styles.seeAllText}>See all ({activeBookings.length})</Text>
              </TouchableOpacity>
            </View>

            {activeBookings.slice(0, 2).map((item) => (
              <Card
                key={item._id}
                style={styles.activeJobCard}
                onPress={() => navigation.navigate('BookingDetail', { bookingId: item._id })}
              >
                <View style={styles.cardHeaderRow}>
                  <View>
                    <Text style={styles.broadcastRef}>{item.bookingReference}</Text>
                    <Text style={styles.broadcastService}>{item.service?.name}</Text>
                  </View>
                  <Badge
                    label={item.status === 'in_progress' ? 'IN PROGRESS' : 'ACCEPTED'}
                    variant={item.status === 'in_progress' ? 'primary' : 'secondary'}
                    size="sm"
                  />
                </View>
                <View style={styles.cardFooter}>
                  <Text style={styles.cardPrice}>
                    ₹{item.pricing?.totalAmount?.toLocaleString('en-IN') || 0}
                  </Text>
                  <View style={styles.viewLink}>
                    <Text style={styles.viewLinkText}>Open Job Dashboard</Text>
                    <Ionicons name="chevron-forward" size={13} color="#A78BFA" />
                  </View>
                </View>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors, isDark) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background
  },
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.background,
    borderBottomWidth: 1,
    borderBottomColor: colors.border
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1
  },
  providerAvatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.cardSecondary,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden'
  },
  avatarImage: {
    width: 41,
    height: 41,
    borderRadius: 20.5
  },
  avatarFallback: {
    width: 41,
    height: 41,
    borderRadius: 20.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardSecondary
  },
  avatarLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 22,
    backgroundColor: 'rgba(11, 11, 14, 0.6)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  cameraIconBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primary,
    borderWidth: 1.5,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center'
  },
  userTextCol: {
    flex: 1
  },
  greetingText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  statusIndicatorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4
  },
  statusLabelText: {
    fontSize: 12,
    color: colors.textSecondary
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  headerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  headerBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#EF4444',
    borderRadius: 9,
    minWidth: 18,
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: colors.card,
    zIndex: 10
  },
  headerBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700'
  },
  scroll: {
    flex: 1
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40
  },
  availabilityBanner: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 18,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  walletGlanceCard: {
    backgroundColor: isDark ? '#1B1530' : '#F5F3FF',
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: isDark ? '#382D67' : '#DDD6FE',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  walletGlanceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12
  },
  walletIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: isDark ? '#2E1A5A' : '#EDE9FE',
    borderWidth: 1,
    borderColor: isDark ? '#432874' : '#DDD6FE',
    justifyContent: 'center',
    alignItems: 'center'
  },
  walletGlanceLabel: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 3
  },
  walletGlanceAmount: {
    color: colors.textPrimary,
    fontSize: 18,
    fontWeight: '800'
  },
  walletGlanceRight: {
    justifyContent: 'center'
  },
  walletPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    gap: 4
  },
  walletPillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700'
  },
  availabilityInfo: {
    flex: 1,
    marginRight: 12
  },
  bannerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6
  },
  dutyLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    letterSpacing: 0.5
  },
  bannerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 4
  },
  bannerSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    lineHeight: 16
  },
  switchWrapper: {
    alignItems: 'center',
    justifyContent: 'center'
  },
  statsSection: {
    marginVertical: 4,
    gap: 10
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border
  },
  statIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: colors.cardSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  statNumber: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2
  },
  statLabel: {
    fontSize: 12,
    color: colors.textSecondary
  },
  sectionContainer: {
    marginTop: 18
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary
  },
  seeAllText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600'
  },
  quickGrid: {
    gap: 10
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10
  },
  quickActionCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 112,
    backgroundColor: colors.card,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  quickActionBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5
  },
  quickActionBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  quickIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: isDark ? '#201A36' : '#EDE9FE',
    borderWidth: 1,
    borderColor: isDark ? '#362A5A' : '#DDD6FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  quickActionTitle: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    flexShrink: 1,
    minWidth: 0,
    marginBottom: 3
  },
  quickActionSub: {
    fontSize: 10,
    lineHeight: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    flexShrink: 1,
    minWidth: 0
  },
  emptyCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    alignItems: 'center',
    padding: 24,
    borderRadius: 16
  },
  emptyCardTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: 8,
    marginBottom: 4
  },
  emptyCardSub: {
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center'
  },
  broadcastCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10
  },
  activeJobCard: {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8
  },
  broadcastRef: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 2
  },
  broadcastService: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.textPrimary
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4
  },
  metaText: {
    fontSize: 12,
    color: colors.textSecondary
  },
  cardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    marginTop: 8
  },
  cardPrice: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  viewLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  viewLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary
  }
});
