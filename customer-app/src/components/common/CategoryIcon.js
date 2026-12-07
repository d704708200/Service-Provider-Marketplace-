import React, { useState, useEffect } from 'react';
import { Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getValidCategoryIcon } from '../../utils/categoryIcons';

/**
 * Renders a category's uploaded Cloudinary icon image filling 100% of its circular container
 * with `cover` sizing and circular clipping, falling back to Ionicons if missing or loading fails.
 */
export default function CategoryIcon({
  iconImageUrl,
  icon,
  name,
  size = 22,
  circleSize,
  color = '#A78BFA'
}) {
  const [imageError, setImageError] = useState(false);

  useEffect(() => {
    setImageError(false);
  }, [iconImageUrl]);

  const trimmedUrl = typeof iconImageUrl === 'string' ? iconImageUrl.trim() : '';
  if (trimmedUrl && !imageError) {
    return (
      <Image
        source={{ uri: trimmedUrl }}
        style={{
          width: '100%',
          height: '100%',
          borderRadius: circleSize ? circleSize / 2 : 9999
        }}
        resizeMode="cover"
        onError={() => {
          if (__DEV__) {
            console.warn('[CategoryIcon] Failed to load icon image, falling back to Ionicons:', name || 'category');
          }
          setImageError(true);
        }}
      />
    );
  }

  return (
    <Ionicons
      name={getValidCategoryIcon(icon, name)}
      size={size}
      color={color}
    />
  );
}
