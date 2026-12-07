import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  FlatList,
  Image,
  RefreshControl,
  ActivityIndicator,
  Platform
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { serviceApi, providerApi, categoryApi } from '../../services/api';
import { formatRating, formatPrice } from '../../utils/formatters';
import { CategoryIcon } from '../../components/common';
import { spacing, typography, borderRadius } from '../../theme';

const FILTER_PILLS = [
  { id: 'near_me', label: 'Near me >' },
  { id: 'category', label: 'Category >' },
  { id: 'rating', label: 'Rating 4+' },
  { id: 'price', label: 'Price' },
  { id: 'available', label: 'Available' }
];

const INITIAL_RECENT_SEARCHES = ['AC repair', 'Electrician'];

const POPULAR_GRID_ITEMS = [
  { id: 'electrician', label: 'Electrician', icon: 'flash-outline' },
  { id: 'mechanic', label: 'Mechanic', icon: 'construct-outline' },
  { id: 'plumber', label: 'Plumber', icon: 'water-outline' },
  { id: 'ac_service', label: 'AC Service', icon: 'snow-outline' }
];

export default function SearchScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [categoryItems, setCategoryItems] = useState(POPULAR_GRID_ITEMS);

  useEffect(() => {
    let mounted = true;
    categoryApi.getAll().then((res) => {
      const cats = Array.isArray(res?.data) ? res.data : [];
      if (mounted && cats.length > 0) {
        setCategoryItems(
          cats.map((c) => ({
            id: c._id || c.slug || c.name,
            label: c.name,
            icon: c.icon,
            iconImageUrl: c.iconImageUrl || null
          }))
        );
      }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const [activeFilter, setActiveFilter] = useState('near_me');
  const [recentSearches, setRecentSearches] = useState(INITIAL_RECENT_SEARCHES);
  const [providers, setProviders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [pagination, setPagination] = useState({ page: 1, limit: 12, total: 0, totalPages: 1 });

  const fetchProviders = useCallback(async (queryText = '', categoryNameOrId = null, pageNum = 1, append = false) => {
    try {
      if (pageNum === 1 && !append) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      const params = {
        page: pageNum,
        limit: 12
      };

      if (queryText && queryText.trim()) {
        params.search = queryText.trim();
      }

      if (categoryNameOrId && String(categoryNameOrId).trim()) {
        params.category = String(categoryNameOrId).trim();
      }

      const res = await providerApi.getAll(params);
      const list = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
      const paginationInfo = res?.pagination || {
        page: pageNum,
        limit: 12,
        total: list.length,
        totalPages: 1
      };

      setPagination(paginationInfo);
      setProviders((prev) => (append ? [...prev, ...list] : list));
    } catch (err) {
      if (!append) {
        setProviders([]);
        setPagination({ page: 1, limit: 12, total: 0, totalPages: 1 });
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchProviders(searchQuery, selectedCategory, 1, false);
  }, [selectedCategory]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchProviders(searchQuery, selectedCategory, 1, false);
  };

  const handleSearchSubmit = () => {
    if (searchQuery.trim() && !recentSearches.includes(searchQuery.trim())) {
      setRecentSearches([searchQuery.trim(), ...recentSearches.slice(0, 4)]);
    }
    fetchProviders(searchQuery, selectedCategory, 1, false);
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    fetchProviders('', selectedCategory, 1, false);
  };

  const handleCategorySelect = (item) => {
    // If the category is already selected, unselect it (toggle)
    if (selectedCategory === item.label) {
      setSelectedCategory(null);
    } else {
      setSelectedCategory(item.label);
    }
  };

  const handleClearCategory = () => {
    setSelectedCategory(null);
  };

  const handleLoadMore = () => {
    if (loading || loadingMore) return;
    if (pagination.page < pagination.totalPages) {
      fetchProviders(searchQuery, selectedCategory, pagination.page + 1, true);
    }
  };

  const handleRemoveRecent = (itemToRemove) => {
    setRecentSearches(recentSearches.filter((item) => item !== itemToRemove));
  };

  const handleClearAllRecent = () => {
    setRecentSearches([]);
  };

  const handleSelectRecent = (term) => {
    setSearchQuery(term);
    fetchProviders(term, selectedCategory, 1, false);
  };

  const renderProviderCard = ({ item }) => {
    const name = item.businessName || item.user?.name || 'Verified Professional';
    const category = item.categories?.[0]?.name || item.specialization || 'Home Services';
    const rating = formatRating(item.rating, '4.8');
    const totalJobs = item.stats?.completedJobs || item.completedBookings || item.completedBookingsCount || 12;
    const distance = item.distance ? `${item.distance}km` : '1.4km';
    const price = item.pricing?.basePrice || item.hourlyRate || 499;

    return (
      <TouchableOpacity
        style={styles.providerCard}
        onPress={() => navigation.navigate('ProviderDetail', { providerId: item._id })}
        activeOpacity={0.7}
      >
        {/* Avatar / Photo */}
        <View style={styles.providerAvatarContainer}>
          <Image
            source={{
              uri:
                item.avatar ||
                item.profilePicture ||
                `https://images.unsplash.com/photo-1540569014015-19a7be504e3a?w=150&auto=format&fit=crop&q=80`
            }}
            style={styles.providerAvatar}
          />
        </View>

        {/* Info Col */}
        <View style={styles.providerInfoCol}>
          <View style={styles.providerNameRow}>
            <Text style={styles.providerName} numberOfLines={1}>
              {name}
            </Text>
            <Ionicons name="checkmark-circle" size={14} color="#7C3AED" style={{ marginLeft: 4 }} />
          </View>
          <Text style={styles.providerCategory}>{category}</Text>

          <View style={styles.providerMetricsRow}>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={11} color="#F59E0B" />
              <Text style={styles.ratingText}>{rating}</Text>
            </View>
            <Text style={styles.metricDot}>•</Text>
            <Text style={styles.metricText}>{totalJobs}+ jobs</Text>
          </View>

          <View style={styles.availabilityRow}>
            <Ionicons name="location-outline" size={12} color="#9CA3AF" />
            <Text style={styles.distanceText}>{distance}</Text>
            <Text style={styles.metricDot}>•</Text>
            <Text style={styles.availableNowBadgeText}>Available today</Text>
          </View>
        </View>

        {/* Price & Action */}
        <View style={styles.providerRightCol}>
          <Text style={styles.startsAtText}>Starts at</Text>
          <Text style={styles.providerPrice}>₹{price}</Text>
          <Ionicons name="chevron-forward" size={18} color="#6B7280" style={{ marginTop: 12, alignSelf: 'flex-end' }} />
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {/* Scrollable Container with Search Header */}
      <ScrollView showsHorizontalScrollIndicator={false}
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />
        }
      >
        {/* Title: Find a Service with inline accent and responsive wrapping */}
        <View style={styles.titleSection}>
          <Text style={styles.mainTitle}>
            Find <Text style={styles.mainTitlePurple}>a</Text> Service
          </Text>
        </View>

        {/* Search Bar with filter toggle icon */}
        <View style={styles.searchBarContainer}>
          <Ionicons name="search" size={18} color="#9CA3AF" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="What service do you need?"
            placeholderTextColor="#71717A"
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearchSubmit}
            returnKeyType="search"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={handleClearSearch} style={{ padding: 4 }}>
              <Ionicons name="close-circle" size={16} color="#71717A" />
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.filterIconButton} activeOpacity={0.7}>
            <Ionicons name="options-outline" size={18} color="#A78BFA" />
          </TouchableOpacity>
        </View>

        {/* Filter Pills Horizontal Row */}
        <ScrollView showsVerticalScrollIndicator={false}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterPillsScroll}
        >
          {selectedCategory && (
            <TouchableOpacity
              style={[styles.filterPill, styles.filterPillActive, { flexDirection: 'row', alignItems: 'center' }]}
              onPress={handleClearCategory}
              activeOpacity={0.8}
            >
              <Text style={[styles.filterPillText, styles.filterPillTextActive, { marginRight: 4 }]}>
                {selectedCategory}
              </Text>
              <Ionicons name="close-circle" size={14} color="#DDD6FE" />
            </TouchableOpacity>
          )}

          {FILTER_PILLS.map((pill) => {
            const isSelected = activeFilter === pill.id;
            return (
              <TouchableOpacity
                key={pill.id}
                style={[styles.filterPill, isSelected && styles.filterPillActive]}
                onPress={() => setActiveFilter(pill.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterPillText, isSelected && styles.filterPillTextActive]}>
                  {pill.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Recent Searches Section */}
        {recentSearches.length > 0 && (
          <View style={styles.recentSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Recent searches</Text>
              <TouchableOpacity onPress={handleClearAllRecent} activeOpacity={0.7}>
                <Text style={styles.clearText}>Clear</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.recentTagsRow}>
              {recentSearches.map((term) => (
                <View key={term} style={styles.recentTag}>
                  <TouchableOpacity onPress={() => handleSelectRecent(term)} activeOpacity={0.7}>
                    <Text style={styles.recentTagText}>{term}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleRemoveRecent(term)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close" size={14} color="#9CA3AF" style={{ marginLeft: 6 }} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Popular near you Grid (4 category cards) */}
        <View style={styles.popularSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Popular near you</Text>
            {selectedCategory && (
              <TouchableOpacity onPress={handleClearCategory} activeOpacity={0.7}>
                <Text style={styles.clearText}>Show all</Text>
              </TouchableOpacity>
            )}
          </View>
          <View style={styles.popularGrid}>
            {categoryItems.map((item) => {
              const isSelected = selectedCategory === item.label;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.categoryCard, isSelected && styles.categoryCardActive]}
                  onPress={() => handleCategorySelect(item)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.categoryIconCircle, isSelected && styles.categoryIconCircleActive]}>
                    <CategoryIcon
                      iconImageUrl={item.iconImageUrl}
                      icon={item.icon}
                      name={item.label}
                      size={22}
                      circleSize={46}
                      color={isSelected ? '#FFFFFF' : '#A78BFA'}
                    />
                  </View>
                  <Text style={[styles.categoryLabel, isSelected && styles.categoryLabelActive]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Recommended Professionals Section */}
        <View style={styles.recommendedSection}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>
              {selectedCategory ? `${selectedCategory} professionals` : 'Recommended professionals'}
            </Text>
            <Text style={styles.resultsCountText}>
              {pagination.total} {pagination.total === 1 ? 'result' : 'results'}
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator size="small" color="#7C3AED" style={{ marginVertical: 24 }} />
          ) : (
            <>
              <FlatList showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}
                data={providers}
                keyExtractor={(item) => item._id}
                renderItem={renderProviderCard}
                scrollEnabled={false}
                ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Ionicons name="search-outline" size={40} color={colors.borderLight || colors.border} />
                    <Text style={styles.emptyText}>
                      No verified professionals found
                      {selectedCategory ? ` for '${selectedCategory}'` : ''}
                      {searchQuery ? ` matching '${searchQuery}'` : ''}
                    </Text>
                  </View>
                }
              />

              {/* Load More Button for pagination */}
              {pagination.page < pagination.totalPages && (
                <TouchableOpacity
                  style={styles.loadMoreButton}
                  onPress={handleLoadMore}
                  disabled={loadingMore}
                  activeOpacity={0.8}
                >
                  {loadingMore ? (
                    <ActivityIndicator size="small" color="#A78BFA" />
                  ) : (
                    <Text style={styles.loadMoreText}>
                      Load more providers ({providers.length} of {pagination.total})
                    </Text>
                  )}
                </TouchableOpacity>
              )}
            </>
          )}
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
  scrollView: {
    flex: 1
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 40
  },
  titleSection: {
    marginTop: 12,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'baseline'
  },
  mainTitle: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.textPrimary,
    letterSpacing: -0.5,
    lineHeight: 32,
    flexShrink: 1
  },
  mainTitlePurple: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.primary,
    letterSpacing: -0.5,
    lineHeight: 32
  },
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 48,
    marginBottom: 14
  },
  searchIcon: {
    marginRight: 8
  },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 14,
    paddingVertical: 8,
    backgroundColor: 'transparent',
    borderWidth: 0,
    ...(Platform.OS === 'web'
      ? {
          outlineStyle: 'none',
          outlineWidth: 0,
          boxShadow: 'none'
        }
      : {})
  },
  filterIconButton: {
    padding: 6,
    marginLeft: 6
  },
  filterPillsScroll: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 20
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: colors.cardSecondary,
    borderWidth: 1,
    borderColor: colors.border
  },
  filterPillActive: {
    backgroundColor: isDark ? '#2E1065' : '#EDE9FE',
    borderColor: colors.primary
  },
  filterPillText: {
    fontSize: 12,
    color: colors.textSecondary,
    fontWeight: '500'
  },
  filterPillTextActive: {
    color: colors.primary,
    fontWeight: '600'
  },
  recentSection: {
    marginBottom: 20
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary
  },
  clearText: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '600'
  },
  resultsCountText: {
    fontSize: 12,
    color: colors.textMuted
  },
  recentTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8
  },
  recentTag: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.cardSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 6
  },
  recentTagText: {
    fontSize: 12,
    color: colors.textPrimary
  },
  popularSection: {
    marginBottom: 22
  },
  popularGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10
  },
  categoryCard: {
    width: '23%',
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center'
  },
  categoryIconCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    overflow: 'hidden',
    backgroundColor: isDark ? '#241F36' : colors.cardSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8
  },
  categoryLabel: {
    fontSize: 11,
    color: colors.textPrimary,
    fontWeight: '500',
    textAlign: 'center'
  },
  recommendedSection: {
    marginBottom: 20
  },
  providerCard: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center'
  },
  providerAvatarContainer: {
    marginRight: 12
  },
  providerAvatar: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: colors.cardSecondary
  },
  providerInfoCol: {
    flex: 1
  },
  providerNameRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  providerName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textPrimary
  },
  providerCategory: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    marginBottom: 4
  },
  providerMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3
  },
  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3
  },
  ratingText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F59E0B'
  },
  metricDot: {
    fontSize: 11,
    color: colors.textMuted,
    marginHorizontal: 4
  },
  metricText: {
    fontSize: 11,
    color: colors.textSecondary
  },
  availabilityRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  distanceText: {
    fontSize: 11,
    color: colors.textSecondary,
    marginLeft: 2
  },
  availableNowBadgeText: {
    fontSize: 11,
    color: '#10B981',
    fontWeight: '600'
  },
  providerRightCol: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingLeft: 8
  },
  startsAtText: {
    fontSize: 10,
    color: colors.textMuted
  },
  providerPrice: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.textPrimary,
    marginTop: 1
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 32
  },
  emptyText: {
    fontSize: 13,
    color: colors.textMuted,
    marginTop: 8,
    textAlign: 'center'
  },
  categoryCardActive: {
    borderColor: colors.primary,
    backgroundColor: isDark ? '#201636' : '#EDE9FE'
  },
  categoryIconCircleActive: {
    backgroundColor: colors.primary
  },
  categoryLabelActive: {
    color: colors.primary,
    fontWeight: '700'
  },
  loadMoreButton: {
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center'
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary
  }
});
