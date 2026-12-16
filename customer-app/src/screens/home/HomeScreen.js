import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  FlatList,
  RefreshControl,
  TouchableOpacity,
  Image,
  Dimensions,
  ActivityIndicator
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useLocation } from '../../context/LocationContext';
import { useNotifications } from '../../context/NotificationContext';
import { categoryApi, serviceApi, providerApi, bannerApi, homeBannerApi } from '../../services/api';
import HomeSliderBanner from '../../components/home/HomeSliderBanner';
import { formatRating } from '../../utils/formatters';
import { CategoryIcon } from '../../components/common';
import colors from '../../theme/colors';

export default function HomeScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const { user } = useAuth();
  const { unreadCount } = useNotifications();
  const {
    location,
    permissionStatus,
    isLoading: isLocationLoading,
    promptLocationFlow,
    fetchCurrentLocation
  } = useLocation();

  const [categories, setCategories] = useState([]);
  const [quickServices, setQuickServices] = useState([]);
  const [popularServices, setPopularServices] = useState([]);
  const [featuredServices, setFeaturedServices] = useState([]);
  const [topRatedProviders, setTopRatedProviders] = useState([]);
  const [nearbyProviders, setNearbyProviders] = useState([]);
  const [homeBanners, setHomeBanners] = useState([]);
  const [bannerConfig, setBannerConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  // Auto-prompt location on startup (once) or check existing permission
  useEffect(() => {
    promptLocationFlow(false);
  }, []);

  // Helper to extract an array safely from any standard API response envelope
  const extractArray = (res) => {
    if (!res) return [];
    if (Array.isArray(res)) return res;
    if (Array.isArray(res.data)) return res.data;
    if (Array.isArray(res.data?.data)) return res.data.data;
    if (Array.isArray(res.data?.providers)) return res.data.providers;
    if (Array.isArray(res.data?.categories)) return res.data.categories;
    if (Array.isArray(res.data?.services)) return res.data.services;
    if (Array.isArray(res.providers)) return res.providers;
    if (Array.isArray(res.categories)) return res.categories;
    if (Array.isArray(res.services)) return res.services;
    return [];
  };

  const fetchData = useCallback(async () => {
    setError(null);
    try {
      const nearbyParams = { limit: 6 };
      if (location?.city) {
        nearbyParams.city = location.city;
      }
      if (location?.latitude && location?.longitude) {
        nearbyParams.latitude = location.latitude;
        nearbyParams.longitude = location.longitude;
      }

      const [allCatRes, quickCatRes, popCatRes, servRes, topProvRes, allProvRes, bannerRes, homeBannerRes] = await Promise.all([
        categoryApi.getAll().catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] all categories fetch failed:', e?.message);
          return { data: [] };
        }),
        categoryApi.getAll({ quickServices: true }).catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] quick services fetch failed:', e?.message);
          return { data: [] };
        }),
        categoryApi.getAll({ popularServices: true }).catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] popular services fetch failed:', e?.message);
          return { data: [] };
        }),
        serviceApi.getAll({ limit: 6 }).catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] services fetch failed:', e?.message);
          return { data: [] };
        }),
        providerApi.getAll({ topRated: true }).catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] top rated providers fetch failed:', e?.message);
          return { data: [] };
        }),
        providerApi.getAll(nearbyParams).catch((e) => {
          if (__DEV__) console.warn('[HomeScreen] nearby providers fetch failed:', e?.message);
          return { data: [] };
        }),
        bannerApi && typeof bannerApi.getBanner === 'function'
          ? bannerApi.getBanner().catch((e) => {
            if (__DEV__) console.warn('[HomeScreen] banner fetch failed:', e?.message);
            return { data: null };
          })
          : Promise.resolve({ data: null }),
        homeBannerApi && typeof homeBannerApi.getBanners === 'function'
          ? homeBannerApi.getBanners().catch((e) => {
            if (__DEV__) console.warn('[HomeScreen] dynamic home banners fetch failed:', e?.message);
            return { data: [] };
          })
          : Promise.resolve({ data: [] })
      ]);

      const allCategories = extractArray(allCatRes);
      let quickList = extractArray(quickCatRes);
      let popList = extractArray(popCatRes);
      const servicesList = extractArray(servRes);
      let topRatedList = extractArray(topProvRes);
      const allProvidersList = extractArray(allProvRes);
      const bannersList = extractArray(homeBannerRes);

      // Business logic fallbacks if specific filter flags yield empty but general active records exist
      if (quickList.length === 0 && allCategories.length > 0) {
        quickList = allCategories.slice(0, 4);
      }
      if (popList.length === 0 && allCategories.length > 0) {
        popList = allCategories.slice(0, 3);
      }
      if (topRatedList.length === 0 && allProvidersList.length > 0) {
        topRatedList = allProvidersList.slice(0, 3);
      }

      if (__DEV__) {
        console.log('[HomeScreen] API Parameters & Location Status:', {
          permissionStatus,
          coordinatesAvailable: Boolean(location?.latitude && location?.longitude),
          latitude: location?.latitude ?? null,
          longitude: location?.longitude ?? null,
          city: location?.city ?? null,
          nearbyQueryParams: nearbyParams
        });
        console.log('[HomeScreen] Data Loaded Record Counts:', {
          allCategoriesCount: allCategories.length,
          quickServicesCount: quickList.length,
          popularServicesCount: popList.length,
          servicesCount: servicesList.length,
          topRatedCount: topRatedList.length,
          nearbyProvidersCount: allProvidersList.length,
          homeBannersCount: bannersList.length
        });
      }

      setCategories(allCategories);
      setQuickServices(quickList);
      setPopularServices(popList);
      setFeaturedServices(servicesList);
      setTopRatedProviders(topRatedList);
      setNearbyProviders(allProvidersList);
      setBannerConfig(bannerRes?.data || null);
      setHomeBanners(bannersList);
    } catch (err) {
      if (__DEV__) {
        console.error('[HomeScreen] Error fetching home data:', err?.message || err);
      }
      setError('Unable to load home services. Please check your connection.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [location?.city, location?.latitude, location?.longitude]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Refetch when screen regains focus
  useFocusEffect(
    useCallback(() => {
      fetchData();
    }, [fetchData])
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchData();
  };

  const nearbyProvider = nearbyProviders[0] || null;

  // Resolve active display location string
  const displayLocation = location
    ? [location.city, location.state].filter(Boolean).join(', ')
    : 'Select Location';

  return (
    <View style={styles.container}>
      {/* Top Header Row matching Figma: Avatar, Hello Name, Location subtitle, Notification & Search Icons */}
      <View style={[styles.headerContainer, { paddingTop: insets.top + 8 }]}>
        <View style={styles.headerLeft}>
          <Image
            source={{
              uri:
                user?.avatar ||
                'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100&auto=format&fit=crop&q=80'
            }}
            style={styles.userAvatar}
          />
          <View style={styles.userTextCol}>
            <Text style={styles.greetingText}>Hello, {user?.name?.split(' ')[0] || 'Harsh'}</Text>
            <TouchableOpacity
              style={styles.locationRow}
              activeOpacity={0.7}
              onPress={() => promptLocationFlow(true)}
            >
              <Ionicons
                name="location-sharp"
                size={11}
                color={permissionStatus === 'granted' ? '#34D399' : '#A78BFA'}
              />
              <Text style={styles.locationText} numberOfLines={1}>
                {isLocationLoading ? 'Locating...' : displayLocation}
              </Text>
              <Ionicons name="chevron-forward" size={11} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.headerRight}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => navigation.navigate('SearchTab')}
            activeOpacity={0.7}
            accessibilityLabel="Search"
          >
            <Ionicons name="search-outline" size={20} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => navigation.navigate('AlertsTab')}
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
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 16) + 56 }
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={['#7C3AED']} />
        }
      >
        {/* Error message with retry button */}
        {error ? (
          <View style={styles.errorBannerBox}>
            <Ionicons name="alert-circle-outline" size={20} color="#F87171" style={{ marginRight: 8 }} />
            <Text style={styles.errorBannerText}>{error}</Text>
            <TouchableOpacity style={styles.retryButton} onPress={fetchData} activeOpacity={0.8}>
              <Text style={styles.retryButtonText}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Global Loading Indicator when initial loading */}
        {loading && !refreshing ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#7C3AED" />
            <Text style={styles.loadingText}>Loading marketplace services...</Text>
          </View>
        ) : null}

        {/* Admin-Managed Infinite Sliding Banners (Replaced Static Hero Banner at Top) */}
        <HomeSliderBanner banners={homeBanners} navigation={navigation} />

        {/* Quick Services Section matching Figma */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Quick Services</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Services')}>
              <Text style={styles.seeAllText}>See all</Text>
            </TouchableOpacity>
          </View>

          {quickServices.length === 0 ? (
            <View style={styles.emptySectionBox}>
              <Text style={styles.emptySectionText}>No quick services currently featured.</Text>
            </View>
          ) : (
            <FlatList
              data={quickServices}
              horizontal
              showsHorizontalScrollIndicator={false}
              nestedScrollEnabled
              keyExtractor={(item, idx) => String(item._id || item.id || idx)}
              contentContainerStyle={styles.quickServicesGrid}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={styles.quickServiceCard}
                  onPress={() => {
                    navigation.navigate('Providers', {
                      categoryId: item._id,
                      categoryName: item.name,
                      categoryDescription: item.description
                    });
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.quickIconCircle}>
                    <CategoryIcon
                      iconImageUrl={item.iconImageUrl}
                      icon={item.icon}
                      name={item.name}
                      size={23}
                      circleSize={48}
                      color="#A78BFA"
                    />
                  </View>
                  <Text style={styles.quickServiceTitle} numberOfLines={1}>{item.name}</Text>
                  <Text style={styles.quickServiceSubtitle} numberOfLines={1}>
                    {item.description || 'Repairs & Care'}
                  </Text>
                </TouchableOpacity>
              )}
            />
          )}
        </View>

        {/* Popular Services Section matching Figma */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Popular Services</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Services')}>
              <Text style={styles.seeAllText}>View all</Text>
            </TouchableOpacity>
          </View>

          {popularServices.length === 0 && featuredServices.length === 0 ? (
            <View style={styles.emptySectionBox}>
              <Text style={styles.emptySectionText}>No popular services currently featured.</Text>
            </View>
          ) : (
            <FlatList
              data={featuredServices.length > 0 ? featuredServices : popularServices}
              horizontal
              showsHorizontalScrollIndicator={false}
              nestedScrollEnabled
              keyExtractor={(item, idx) => String(item._id || item.id || idx)}
              contentContainerStyle={styles.popularRow}
              renderItem={({ item, index }) => {
                const defaultPrices = [299, 499, 599];
                const displayPrice = item.basePrice || item.price || defaultPrices[index % defaultPrices.length];
                const categoryObj = typeof item.category === 'object' ? item.category : null;
                const categoryId = categoryObj?._id || item.category || item._id;
                const categoryName = categoryObj?.name || item.name;

                return (
                  <TouchableOpacity
                    style={styles.popularServiceCard}
                    onPress={() => {
                      navigation.navigate('Providers', {
                        serviceId: item._id,
                        serviceName: item.name,
                        categoryId,
                        categoryName
                      });
                    }}
                    activeOpacity={0.7}
                  >
                    <View style={styles.popularIconCircle}>
                      <CategoryIcon
                        iconImageUrl={item.iconImageUrl || categoryObj?.iconImageUrl}
                        icon={item.icon || categoryObj?.icon}
                        name={item.name}
                        size={23}
                        circleSize={48}
                        color="#A78BFA"
                      />
                    </View>
                    <Text style={styles.popularCardTitle} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.popularPriceFrom}>
                      From <Text style={styles.popularPriceVal}>₹{displayPrice}</Text>
                    </Text>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>

        {/* Top Rated Professionals matching Figma */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Top Rated Professionals</Text>
            <TouchableOpacity onPress={() => navigation.navigate('SearchTab')}>
              <Text style={styles.seeAllText}>See all</Text>
            </TouchableOpacity>
          </View>

          {topRatedProviders.length === 0 ? (
            <View style={styles.emptySectionBox}>
              <Text style={styles.emptySectionText}>No top rated professionals currently featured.</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              {topRatedProviders.map((provider) => (
                <View key={provider._id} style={styles.topRatedCard}>
                  <Image
                    source={{
                      uri:
                        provider.avatar ||
                        'https://images.unsplash.com/photo-1540569014015-19a7be504e3a?w=120&auto=format&fit=crop&q=80'
                    }}
                    style={styles.topRatedAvatar}
                  />
                  <View style={styles.topRatedInfo}>
                    <View style={styles.providerTitleRow}>
                      <Text style={styles.topRatedName} numberOfLines={1}>
                        {provider.businessName || provider.user?.name || 'Professional'}
                      </Text>
                      <Ionicons name="checkmark-circle" size={13} color="#7C3AED" style={{ marginLeft: 4 }} />
                    </View>
                    <Text style={styles.topRatedCategory}>
                      {provider.specialization || (provider.categories && provider.categories[0]?.name) || 'Service Expert'}
                    </Text>
                    <View style={styles.ratingRow}>
                      <Ionicons name="star" size={11} color="#F59E0B" />
                      <Text style={styles.ratingNum}>
                        {formatRating(provider.rating, '5.0')}
                      </Text>
                      <Text style={styles.dotDivider}>•</Text>
                      <Text style={styles.expText}>{provider.experienceYears || 0} yrs exp</Text>
                    </View>
                    {provider.pricing?.basePrice ? (
                      <Text style={styles.topRatedPrice}>
                        From <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>₹{provider.pricing.basePrice}</Text>
                      </Text>
                    ) : null}
                  </View>

                  <TouchableOpacity
                    style={styles.viewBtnPurple}
                    onPress={() => navigation.navigate('ProviderDetail', { providerId: provider._id })}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.viewBtnText}>View</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Available Near You Section matching Figma */}
        <View style={styles.sectionContainer}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Available Near You</Text>
            <TouchableOpacity onPress={() => navigation.navigate('SearchTab')}>
              <Text style={styles.seeAllText}>View map</Text>
            </TouchableOpacity>
          </View>

          {nearbyProvider ? (
            <View style={styles.availableNearCard}>
              <Image
                source={{
                  uri:
                    nearbyProvider.avatar ||
                    'https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=120&auto=format&fit=crop&q=80'
                }}
                style={styles.availableAvatar}
              />
              <View style={styles.availableInfo}>
                <View style={styles.providerTitleRow}>
                  <Text style={styles.topRatedName} numberOfLines={1}>
                    {nearbyProvider.businessName || nearbyProvider.user?.name || 'Professional'}
                  </Text>
                  <Ionicons name="checkmark-circle" size={13} color="#7C3AED" style={{ marginLeft: 4 }} />
                </View>
                <Text style={styles.topRatedCategory}>
                  {nearbyProvider.specialization || (nearbyProvider.categories && nearbyProvider.categories[0]?.name) || 'Service Expert'} • {nearbyProvider.experienceYears || 0} years
                </Text>
                <View style={styles.ratingRow}>
                  <Ionicons name="star" size={11} color="#F59E0B" />
                  <Text style={styles.ratingNum}>
                    {formatRating(nearbyProvider.rating, '5.0')}
                  </Text>
                  <Text style={styles.dotDivider}>•</Text>
                  <Text style={styles.expText}>
                    {nearbyProvider.distance != null
                      ? `${typeof nearbyProvider.distance === 'number' ? nearbyProvider.distance.toFixed(1) : nearbyProvider.distance}km away`
                      : location?.city ? `Serving ${location.city}` : 'Serving your city'}
                  </Text>
                </View>
                <Text style={styles.availableNowText}>Available now</Text>
              </View>

              <TouchableOpacity
                style={styles.requestOutlineBtn}
                onPress={() => navigation.navigate('ProviderDetail', { providerId: nearbyProvider._id })}
                activeOpacity={0.8}
              >
                <Text style={styles.requestBtnText}>Request</Text>
              </TouchableOpacity>
            </View>
          ) : permissionStatus !== 'granted' ? (
            <TouchableOpacity
              style={styles.locationPromptCard}
              onPress={() => promptLocationFlow(true)}
              activeOpacity={0.8}
            >
              <View style={styles.locationPromptIconBox}>
                <Ionicons name="navigate-circle-outline" size={24} color="#A78BFA" />
              </View>
              <View style={styles.locationPromptTextCol}>
                <Text style={styles.locationPromptTitle}>Enable location for nearby providers</Text>
                <Text style={styles.locationPromptSubtitle}>
                  Tap to discover vetted professionals right around you
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
            </TouchableOpacity>
          ) : (
            <View style={styles.emptySectionBox}>
              <Text style={styles.emptySectionText}>No active providers currently in this area.</Text>
            </View>
          )}
        </View>

        {/* Promotional Coupon Banner matching Figma (Admin-Controlled - Preserved) */}
        {bannerConfig && bannerConfig.isEnabled !== false ? (
          <View style={styles.promoBanner}>
            <View style={styles.promoTextCol}>
              <Text style={styles.promoSmallTag}>
                {bannerConfig.badgeText || 'FIRST SERVICE ORDER'}
              </Text>
              <Text style={styles.promoTitle}>
                {bannerConfig.title || 'Get ₹100 OFF'}
              </Text>
              <Text style={styles.promoSub}>
                {bannerConfig.subtitle || 'Book your first service today'}
              </Text>
            </View>
            <TouchableOpacity
              style={styles.bookNowBtn}
              onPress={() => {
                const destination = bannerConfig.targetRoute || 'SearchTab';
                navigation.navigate(destination);
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.bookNowText}>
                {bannerConfig.buttonLabel || 'Book Now'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* All Services Grid matching Figma (12 categories) */}
        <View style={styles.sectionContainer}>
          <Text style={styles.sectionTitle}>All Services</Text>
          <View style={styles.allServicesGrid}>
            {(categories.length > 0 ? categories : [
              { _id: 'as1', name: 'Electrician', icon: 'flash-outline' },
              { _id: 'as2', name: 'Mechanic', icon: 'construct-outline' },
              { _id: 'as3', name: 'Electrical Tech', icon: 'bulb-outline' },
              { _id: 'as4', name: 'Mechanical Tech', icon: 'hardware-chip-outline' },
              { _id: 'as5', name: 'Plumber', icon: 'water-outline' },
              { _id: 'as6', name: 'AC Technician', icon: 'snow-outline' },
              { _id: 'as7', name: 'Appliance Repair', icon: 'tv-outline' },
              { _id: 'as8', name: 'Carpenter', icon: 'hammer-outline' },
              { _id: 'as9', name: 'Painter', icon: 'color-palette-outline' },
              { _id: 'as10', name: 'Cleaner', icon: 'sparkles-outline' },
              { _id: 'as11', name: 'Pest Control', icon: 'shield-outline' },
              { _id: 'as12', name: 'Other Services', icon: 'apps-outline' }
            ]).map((item) => (
              <TouchableOpacity
                key={item._id || item.id}
                style={styles.allServiceCard}
                onPress={() => {
                  if (item._id && !item._id.startsWith('as')) {
                    navigation.navigate('Providers', {
                      categoryId: item._id,
                      categoryName: item.name,
                      categoryDescription: item.description
                    });
                  } else {
                    navigation.navigate('SearchTab');
                  }
                }}
                activeOpacity={0.7}
              >
                <View style={styles.allServiceIconCircle}>
                  <CategoryIcon
                    iconImageUrl={item.iconImageUrl}
                    icon={item.icon}
                    name={item.name}
                    size={22}
                    circleSize={46}
                    color="#A78BFA"
                  />
                </View>
                <Text style={styles.allServiceLabel} numberOfLines={2}>
                  {item.name || item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Trust Footer matching Figma */}
        <View style={styles.trustFooter}>
          <Ionicons name="shield-checkmark-outline" size={20} color="#8B5CF6" />
          <View style={styles.trustTextCol}>
            <Text style={styles.trustTitle}>Service with confidence</Text>
            <Text style={styles.trustSubtitle}>
              Verified experts • Transparent pricing • Support when you need it
            </Text>
          </View>
        </View>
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
    backgroundColor: colors.background
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  userAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    marginRight: 10,
    backgroundColor: colors.cardSecondary
  },
  userTextCol: {
    justifyContent: 'center'
  },
  greetingText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 2
  },
  locationText: {
    fontSize: 11,
    color: colors.textSecondary,
    maxWidth: 140
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative'
  },
  headerBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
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
    fontWeight: '700',
    textAlign: 'center'
  },
  scroll: {
    flex: 1
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40
  },
  heroBanner: {
    backgroundColor: isDark ? '#1C162E' : '#EDE9FE',
    borderRadius: 18,
    padding: 18,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: isDark ? '#31284F' : '#DDD6FE'
  },
  heroBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 8
  },
  heroBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: isDark ? '#C084FC' : '#7C3AED',
    letterSpacing: 0.5
  },
  heroTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: isDark ? '#FFFFFF' : '#1E1B4B',
    lineHeight: 24,
    marginBottom: 4
  },
  heroSubtitle: {
    fontSize: 12,
    color: isDark ? '#9CA3AF' : '#6B7280',
    marginBottom: 16
  },
  heroBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center'
  },
  findServiceButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#FFFFFF' : '#7C3AED',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 6
  },
  findServiceBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: isDark ? '#161420' : '#FFFFFF'
  },
  expertsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#161224' : '#F5F3FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
    gap: 6,
    borderWidth: 1,
    borderColor: isDark ? '#292242' : '#DDD6FE'
  },
  expertsAvatarsRow: {
    flexDirection: 'row'
  },
  miniAvatar: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: isDark ? '#1C162E' : '#EDE9FE'
  },
  expertsBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    color: isDark ? '#D8B4FE' : '#6D28D9'
  },
  sectionContainer: {
    marginTop: 14
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary
  },
  quickServicesGrid: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingRight: 8
  },
  quickServiceCard: {
    width: 96,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 8,
    alignItems: 'center'
  },
  quickIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: isDark ? '#241F36' : colors.cardSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  quickServiceTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center'
  },
  quickServiceSubtitle: {
    fontSize: 9,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: 2
  },
  popularRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingRight: 8
  },
  popularServiceCard: {
    width: 118,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 12,
    alignItems: 'center'
  },
  popularIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: isDark ? '#241F36' : colors.cardSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  popularCardTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4
  },
  popularPriceFrom: {
    fontSize: 10,
    color: colors.textSecondary
  },
  popularPriceVal: {
    color: colors.textPrimary,
    fontWeight: '700'
  },
  topRatedCard: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center'
  },
  topRatedAvatar: {
    width: 52,
    height: 52,
    borderRadius: 12,
    marginRight: 12,
    backgroundColor: colors.cardSecondary
  },
  topRatedInfo: {
    flex: 1
  },
  providerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  topRatedName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary
  },
  topRatedCategory: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 3
  },
  ratingNum: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F59E0B',
    marginLeft: 3
  },
  dotDivider: {
    fontSize: 11,
    color: colors.textMuted,
    marginHorizontal: 4
  },
  expText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  topRatedPrice: {
    fontSize: 10,
    color: colors.textSecondary
  },
  viewBtnPurple: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 10
  },
  viewBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF'
  },
  availableNearCard: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center'
  },
  availableAvatar: {
    width: 52,
    height: 52,
    borderRadius: 12,
    marginRight: 12,
    backgroundColor: colors.cardSecondary
  },
  availableInfo: {
    flex: 1
  },
  availableNowText: {
    fontSize: 11,
    color: '#10B981',
    fontWeight: '600'
  },
  requestOutlineBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.cardSecondary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 10
  },
  requestBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textPrimary
  },
  promoBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: isDark ? '#1C152B' : '#F5F3FF',
    borderWidth: 1,
    borderColor: isDark ? '#2D2348' : '#DDD6FE',
    borderRadius: 16,
    padding: 16,
    marginTop: 18
  },
  promoTextCol: {
    flex: 1
  },
  promoSmallTag: {
    fontSize: 9,
    fontWeight: '700',
    color: isDark ? '#A78BFA' : '#7C3AED',
    letterSpacing: 0.5
  },
  promoTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: isDark ? '#FFFFFF' : '#1E1B4B',
    marginVertical: 2
  },
  promoSub: {
    fontSize: 11,
    color: isDark ? '#9CA3AF' : '#6B7280'
  },
  bookNowBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10
  },
  bookNowText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF'
  },
  allServicesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    gap: 8,
    marginTop: 10
  },
  allServiceCard: {
    width: '23%',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 4,
    alignItems: 'center',
    marginBottom: 8
  },
  allServiceIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    overflow: 'hidden',
    backgroundColor: isDark ? '#241F36' : colors.cardSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6
  },
  allServiceLabel: {
    fontSize: 10,
    color: colors.textPrimary,
    textAlign: 'center',
    fontWeight: '500'
  },
  trustFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? '#13111C' : colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 14,
    marginTop: 14,
    gap: 12
  },
  trustTextCol: {
    flex: 1
  },
  trustTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.textPrimary
  },
  trustSubtitle: {
    fontSize: 10,
    color: colors.textMuted,
    marginTop: 2,
    lineHeight: 14
  },
  emptySectionBox: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 4
  },
  emptySectionText: {
    fontSize: 12,
    color: colors.textMuted
  },
  loadingContainer: {
    paddingVertical: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8
  },
  loadingText: {
    fontSize: 13,
    color: colors.textSecondary
  },
  errorBannerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: isDark ? '#2A1515' : '#FEE2E2',
    borderWidth: 1,
    borderColor: isDark ? '#7F1D1D' : '#FCA5A5',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginVertical: 10
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: isDark ? '#FCA5A5' : '#B91C1C'
  },
  retryButton: {
    backgroundColor: '#DC2626',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginLeft: 10
  },
  retryButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  locationPromptCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    padding: 14,
    gap: 12,
    marginVertical: 4
  },
  locationPromptIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: isDark ? '#261F3D' : '#F3E8FF',
    alignItems: 'center',
    justifyContent: 'center'
  },
  locationPromptTextCol: {
    flex: 1
  },
  locationPromptTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2
  },
  locationPromptSubtitle: {
    fontSize: 11,
    color: colors.textSecondary,
    lineHeight: 15
  }
});

