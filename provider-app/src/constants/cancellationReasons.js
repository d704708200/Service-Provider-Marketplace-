export const PROVIDER_CANCELLATION_REASONS = [
  { code: 'CUSTOMER_REQUESTED_CANCELLATION', label: 'Customer requested cancellation' },
  { code: 'UNABLE_TO_CONTACT_CUSTOMER', label: 'Unable to contact customer' },
  { code: 'INCORRECT_OR_INCOMPLETE_ADDRESS', label: 'Incorrect or incomplete service address' },
  { code: 'OUTSIDE_SERVICE_AREA', label: 'Customer location outside my service area' },
  { code: 'TOOLS_OR_MATERIALS_UNAVAILABLE', label: 'Required tools or materials unavailable' },
  { code: 'MEDICAL_EMERGENCY', label: 'Medical emergency or sudden illness' },
  { code: 'FAMILY_EMERGENCY', label: 'Family emergency' },
  { code: 'VEHICLE_OR_TRANSPORT_ISSUE', label: 'Vehicle breakdown or transport issue' },
  { code: 'PREVIOUS_JOB_DELAYED', label: 'Previous job taking longer than expected' },
  { code: 'SAFETY_CONCERN_AT_LOCATION', label: 'Safety concern at service location' },
  { code: 'SERVICE_REQUIREMENTS_DIFFER', label: 'Service requirements differ from booking details' },
  { code: 'SEVERE_WEATHER_OR_UNSAFE_CONDITIONS', label: 'Severe weather or unsafe working conditions' },
  { code: 'DUPLICATE_BOOKING', label: 'Duplicate booking' },
  { code: 'OTHER', label: 'Other (please specify)' }
];

export const OTHER_REASON_MIN_LENGTH = 10;
export const ADDITIONAL_DETAILS_MAX_LENGTH = 500;

export const isMeaningfulCancellationText = (text) => {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  const alphaNumMatches = trimmed.match(/[A-Za-z0-9\u0900-\u097F]/g);
  if (!alphaNumMatches || alphaNumMatches.length < 2) return false;
  const uniqueChars = new Set(trimmed.toLowerCase().replace(/\s+/g, ''));
  if (uniqueChars.size <= 1) return false;
  return true;
};

export const validateCancellationInput = (selectedCode, additionalDetails) => {
  const matched = PROVIDER_CANCELLATION_REASONS.find((r) => r.code === selectedCode);
  if (!matched) {
    return { valid: false, error: 'Please select a cancellation reason.' };
  }

  const trimmed = typeof additionalDetails === 'string' ? additionalDetails.trim() : '';

  if (trimmed.length > ADDITIONAL_DETAILS_MAX_LENGTH) {
    return {
      valid: false,
      error: `Additional details cannot exceed ${ADDITIONAL_DETAILS_MAX_LENGTH} characters.`
    };
  }

  if (matched.code === 'OTHER') {
    if (!trimmed) {
      return {
        valid: false,
        error: 'Please explain why you need to cancel when selecting "Other".'
      };
    }
    if (trimmed.length < OTHER_REASON_MIN_LENGTH) {
      return {
        valid: false,
        error: `Please enter at least ${OTHER_REASON_MIN_LENGTH} characters (${trimmed.length}/${OTHER_REASON_MIN_LENGTH}).`
      };
    }
    if (!isMeaningfulCancellationText(trimmed)) {
      return {
        valid: false,
        error: 'Please enter a meaningful cancellation explanation.'
      };
    }
  } else if (trimmed.length > 0 && !isMeaningfulCancellationText(trimmed)) {
    return {
      valid: false,
      error: 'Additional details must contain meaningful text.'
    };
  }

  return {
    valid: true,
    code: matched.code,
    reason: matched.label,
    additionalDetails: trimmed || ''
  };
};
