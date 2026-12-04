const PROVIDER_CANCELLATION_REASONS = [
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

const REASON_BY_CODE = new Map(PROVIDER_CANCELLATION_REASONS.map((r) => [r.code, r]));
const REASON_BY_LABEL = new Map(
  PROVIDER_CANCELLATION_REASONS.map((r) => [r.label.toLowerCase(), r])
);

const OTHER_REASON_MIN_LENGTH = 10;
const ADDITIONAL_DETAILS_MAX_LENGTH = 500;

const isMeaningfulText = (text) => {
  if (typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  // Must contain at least 2 alphanumeric / letter characters
  const alphaNumMatches = trimmed.match(/[A-Za-z0-9\u0900-\u097F]/g);
  if (!alphaNumMatches || alphaNumMatches.length < 2) return false;
  // Reject repeated single character spam (e.g. "aaaaaaaaaa" or "1111111111")
  const uniqueChars = new Set(trimmed.toLowerCase().replace(/\s+/g, ''));
  if (uniqueChars.size <= 1) return false;
  return true;
};

/**
 * Validates and normalizes a provider booking cancellation payload.
 * @param {Object} payload
 * @returns {{ valid: boolean, error?: string, code?: string, reason?: string, additionalDetails?: string|null }}
 */
const validateProviderCancellationPayload = (payload = {}) => {
  const rawCodeInput = payload.cancellationReasonCode ?? payload.code;
  const rawReasonInput = payload.cancellationReason ?? payload.reason;
  const rawCode = typeof rawCodeInput === 'string'
    ? rawCodeInput.trim().toUpperCase()
    : '';
  const rawReason = typeof rawReasonInput === 'string'
    ? rawReasonInput.trim()
    : '';

  let matchedReason = rawCode ? REASON_BY_CODE.get(rawCode) : null;
  if (!matchedReason && rawReason) {
    matchedReason = REASON_BY_LABEL.get(rawReason.toLowerCase()) || null;
  }

  if (!matchedReason) {
    return {
      valid: false,
      error: 'Please select a valid cancellation reason.'
    };
  }

  const rawDetails = payload.cancellationAdditionalDetails !== undefined
    ? payload.cancellationAdditionalDetails
    : payload.additionalDetails;

  if (rawDetails !== undefined && rawDetails !== null && typeof rawDetails !== 'string') {
    return {
      valid: false,
      error: 'Additional details must be a text string.'
    };
  }

  const trimmedDetails = typeof rawDetails === 'string' ? rawDetails.trim() : '';

  if (trimmedDetails.length > ADDITIONAL_DETAILS_MAX_LENGTH) {
    return {
      valid: false,
      error: `Additional details cannot exceed ${ADDITIONAL_DETAILS_MAX_LENGTH} characters.`
    };
  }

  if (matchedReason.code === 'OTHER') {
    if (!trimmedDetails) {
      return {
        valid: false,
        error: 'Please provide additional details when selecting "Other (please specify)".'
      };
    }
    if (trimmedDetails.length < OTHER_REASON_MIN_LENGTH) {
      return {
        valid: false,
        error: `Please provide at least ${OTHER_REASON_MIN_LENGTH} characters explaining why you need to cancel.`
      };
    }
    if (!isMeaningfulText(trimmedDetails)) {
      return {
        valid: false,
        error: 'Please enter a meaningful cancellation explanation.'
      };
    }
  } else if (trimmedDetails.length > 0 && !isMeaningfulText(trimmedDetails)) {
    return {
      valid: false,
      error: 'Additional details must contain meaningful text.'
    };
  }

  return {
    valid: true,
    code: matchedReason.code,
    reason: matchedReason.label,
    additionalDetails: trimmedDetails || null
  };
};

module.exports = {
  PROVIDER_CANCELLATION_REASONS,
  OTHER_REASON_MIN_LENGTH,
  ADDITIONAL_DETAILS_MAX_LENGTH,
  isMeaningfulText,
  validateProviderCancellationPayload
};
