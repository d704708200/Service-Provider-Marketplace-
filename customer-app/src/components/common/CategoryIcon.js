import React, { useState, useEffect } from 'react';
import { Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getValidCategoryIcon } from '../../utils/categoryIcons';

/**
 * Renders a category's uploaded Cloudinary icon image centered with `contain` sizing,
 * falling back cleanly to the Ionicons identifier if no image is uploaded or loading fails.
 */
export default function CategoryIcon({
  iconImageUrl,
  icon,
  name,
  size = 20,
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
        style={{ width: size, height: size }}
        resizeMode="contain"
        onError={() => setImageError(true)}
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
