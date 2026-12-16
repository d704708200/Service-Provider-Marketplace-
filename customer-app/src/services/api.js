import axios from 'axios';
import { authStorage } from '../storage/authStorage';
import { getApiBaseUrl, API_CONFIG } from '../config/env';

const BASE_URL = getApiBaseUrl();

// Safe diagnostic log on development startup (without secrets)
if (__DEV__) {
  console.log(`[API Config] Active Base URL: ${BASE_URL}`);
}

const api = axios.create({
  baseURL: BASE_URL,
  timeout: API_CONFIG.TIMEOUT_MS,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
});

let onUnauthorizedCallback = null;

export const setOnUnauthorizedCallback = (callback) => {
  onUnauthorizedCallback = callback;
};

// Request Interceptor: Attach Bearer token and handle FormData Content-Type
api.interceptors.request.use(
  async (config) => {
    const token = await authStorage.getToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // If request payload is FormData, do NOT force Content-Type: application/json or manual multipart
    // Let the browser or React Native network client generate the multipart boundary automatically
    if (config.data instanceof FormData || (config.data && typeof config.data.getParts === 'function')) {
      delete config.headers['Content-Type'];
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Format error and handle 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    if (error.response) {
      const { status, data } = error.response;
      const message =
        data?.error?.message ||
        data?.message ||
        (status === 401
          ? 'Session expired. Please sign in again.'
          : status === 403
          ? 'Access denied: You lack permission for this action.'
          : status === 404
          ? 'The requested resource was not found.'
          : status === 409
          ? 'Conflict: State conflict or already accepted by another user.'
          : status >= 500
          ? 'Server error occurred. Please try again later.'
          : 'An unexpected error occurred.');

      error.userMessage = message;

      if (status === 401) {
        await authStorage.clearAuth();
        if (typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback(message);
        }
      }
    } else if (error.request) {
      error.userMessage =
        'Unable to connect to the backend server. Please check your network connection or verify that the API server is running at ' +
        BASE_URL;
    } else {
      error.userMessage = error.message || 'Request configuration error.';
    }

    return Promise.reject(error);
  }
);

// ==========================================
// 1. Authentication APIs
// ==========================================
export const authApi = {
  registerCustomer: async (customerData) => {
    const response = await api.post('/auth/register/customer', customerData);
    return response.data;
  },
  loginCustomer: async (credentials) => {
    const response = await api.post('/auth/login/customer', credentials);
    return response.data;
  },
  forgotPassword: async (email) => {
    const response = await api.post('/auth/forgot-password', { email });
    return response.data;
  },
  resetPassword: async ({ token, newPassword, confirmPassword }) => {
    const response = await api.post('/auth/reset-password', { token, newPassword, confirmPassword });
    return response.data;
  },
  getMe: async () => {
    const response = await api.get('/auth/me');
    return response.data;
  }
};

// ==========================================
// 2. Categories Catalog APIs
// ==========================================
export const categoryApi = {
  getAll: async (params = {}) => {
    const response = await api.get('/categories', { params });
    return response.data;
  },
  getCategories: async (params = {}) => {
    const response = await api.get('/categories', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/categories/${id}`);
    return response.data;
  },
  getCategoryById: async (id) => {
    const response = await api.get(`/categories/${id}`);
    return response.data;
  },
  getCategoryTags: async (categoryId) => {
    const response = await api.get(`/categories/${categoryId}/tags`);
    return response.data;
  }
};

// ==========================================
// 3. Services Catalog APIs
// ==========================================
export const serviceApi = {
  getAll: async (params = {}) => {
    const response = await api.get('/services', { params });
    return response.data;
  },
  getServices: async (params = {}) => {
    const response = await api.get('/services', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/services/${id}`);
    return response.data;
  },
  getServiceById: async (id) => {
    const response = await api.get(`/services/${id}`);
    return response.data;
  }
};

// ==========================================
// 4. Provider Discovery APIs
// ==========================================
export const providerApi = {
  getAll: async (params = {}) => {
    const response = await api.get('/providers', { params });
    return response.data;
  },
  getProviders: async (params = {}) => {
    const response = await api.get('/providers', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/providers/${id}`);
    return response.data;
  },
  getProviderById: async (id) => {
    const response = await api.get(`/providers/${id}`);
    return response.data;
  },
  checkSlotAvailability: async (providerId, params = {}) => {
    if (!providerId || String(providerId) === 'undefined' || String(providerId) === 'null') {
      return { success: false, data: { isAvailable: false, status: 'unavailable' } };
    }
    const response = await api.get(`/providers/${providerId}/availability-check`, { params });
    return response.data;
  },
  getByCategory: async (categoryId, params = {}) => {
    const response = await api.get(`/providers/by-category/${categoryId}`, { params });
    return response.data;
  }
};

// ==========================================
// 4b. Dynamic Service Tags APIs
// ==========================================
export const tagApi = {
  getCategoryTags: async (categoryId) => {
    const response = await api.get(`/categories/${categoryId}/tags`);
    return response.data;
  },
  getProvidersByCategoryAndTag: async (categoryId, params = {}) => {
    const response = await api.get(`/providers/by-category/${categoryId}`, { params });
    return response.data;
  }
};

// ==========================================
// 5. Booking & Scheduling APIs
// ==========================================
export const bookingApi = {
  createBooking: async (bookingData) => {
    const response = await api.post('/bookings', bookingData);
    return response.data;
  },
  getMyBookings: async (params = {}) => {
    const response = await api.get('/bookings/customer', { params });
    return response.data;
  },
  getBookingById: async (id) => {
    const response = await api.get(`/bookings/customer/${id}`);
    return response.data;
  },
  cancelBooking: async (id, cancellationReason) => {
    const response = await api.patch(`/bookings/customer/${id}/cancel`, { cancellationReason });
    return response.data;
  },
  createPaymentOrder: async (id) => {
    const response = await api.post(`/bookings/customer/${id}/payment/order`);
    return response.data;
  },
  retryPaymentOrder: async (id) => {
    const response = await api.post(`/bookings/customer/${id}/payment/retry`);
    return response.data;
  },
  verifyPayment: async (id, paymentData) => {
    const response = await api.post(`/bookings/customer/${id}/payment/verify`, paymentData);
    return response.data;
  },
  recordPaymentFailure: async (id, reason) => {
    const response = await api.post(`/bookings/customer/${id}/payment/failure`, { reason });
    return response.data;
  },
  reviewSpareParts: async (id, reviewData) => {
    const response = await api.patch(`/bookings/customer/${id}/spare-parts/review`, reviewData);
    return response.data;
  },
  setSparePartsPaymentMethod: async (id, paymentMethod) => {
    const response = await api.patch(`/bookings/customer/${id}/spare-parts/payment-method`, { paymentMethod });
    return response.data;
  },
  createSparePartsPaymentOrder: async (id) => {
    const response = await api.post(`/bookings/customer/${id}/spare-parts/payment/order`);
    return response.data;
  },
  verifySparePartsPayment: async (id, paymentData) => {
    const response = await api.post(`/bookings/customer/${id}/spare-parts/payment/verify`, paymentData);
    return response.data;
  },
  recordSparePartsPaymentFailure: async (id, reason) => {
    const response = await api.post(`/bookings/customer/${id}/spare-parts/payment/failure`, { reason });
    return response.data;
  },
  confirmCashPayment: async (id) => {
    const response = await api.patch(`/bookings/customer/${id}/cash/confirm`);
    return response.data;
  },
  selectPostServicePaymentChoice: async (id, choice) => {
    const response = await api.patch(`/bookings/customer/${id}/payment-choice`, { choice });
    return response.data;
  },
  reportCashPaymentDispute: async (id, disputeReason) => {
    const response = await api.post(`/bookings/customer/${id}/cash/dispute`, { disputeReason });
    return response.data;
  }
};

// Customer Refund APIs
export const refundApi = {
  applyForRefund: async (bookingId, payload) => {
    const response = await api.post(`/refunds/customer/bookings/${bookingId}`, payload);
    return response.data;
  },
  getBookingRefund: async (bookingId) => {
    const response = await api.get(`/refunds/customer/bookings/${bookingId}`);
    return response.data;
  },
  getMyRefunds: async () => {
    const response = await api.get('/refunds/customer');
    return response.data;
  }
};

// ==========================================
// 6. Customer Profile & Address APIs
// ==========================================
export const customerApi = {
  getProfile: async () => {
    const response = await api.get('/customers/me');
    return response.data;
  },
  updateProfile: async (data) => {
    const response = await api.put('/customers/me', data);
    return response.data;
  },
  uploadAvatar: async (formData) => {
    // Note: Do NOT manually set 'Content-Type': 'multipart/form-data' without a boundary!
    // Axios / browser / React Native automatically attaches multipart/form-data; boundary=...
    const response = await api.post('/customers/me/avatar', formData);
    return response.data;
  },
  getAddresses: async () => {
    const response = await api.get('/customers/me/addresses');
    return response.data;
  },
  addAddress: async (data) => {
    const response = await api.post('/customers/me/addresses', data);
    return response.data;
  },
  updateAddress: async (addressId, data) => {
    const response = await api.put(`/customers/me/addresses/${addressId}`, data);
    return response.data;
  },
  deleteAddress: async (addressId) => {
    const response = await api.delete(`/customers/me/addresses/${addressId}`);
    return response.data;
  },
  setDefaultAddress: async (addressId) => {
    const response = await api.patch(`/customers/me/addresses/${addressId}/default`);
    return response.data;
  },
  deleteAccount: async (password) => {
    const response = await api.delete('/customers/me', { data: { password } });
    return response.data;
  }
};

// ==========================================
// 8. Review & Rating API
// ==========================================
export const reviewApi = {
  submitReview: async (reviewData) => {
    const response = await api.post('/reviews', reviewData);
    return response.data;
  },
  getMyReviews: async () => {
    const response = await api.get('/reviews/my-reviews');
    return response.data;
  },
  getBookingReview: async (bookingId) => {
    const response = await api.get(`/reviews/booking/${bookingId}`);
    return response.data;
  },
  getProviderReviews: async (providerId, params = {}) => {
    const response = await api.get(`/reviews/provider/${providerId}`, { params });
    return response.data;
  }
};

// ==========================================
// 9. Home Promotional Banner API (Single Offer Banner - Untouched)
// ==========================================
export const bannerApi = {
  getBanner: async () => {
    const response = await api.get('/banner');
    return response.data;
  },
  getPublicBanner: async () => {
    const response = await api.get('/banner');
    return response.data;
  }
};

// ==========================================
// 9.1 Dynamic Infinite Sliding Banners API
// ==========================================
export const homeBannerApi = {
  getBanners: async () => {
    const response = await api.get('/home-banners');
    return response.data;
  }
};

// ==========================================
// 10. Notifications & Device Token API
// ==========================================
export const notificationApi = {
  registerDeviceToken: async (tokenData) => {
    const response = await api.post('/notifications/token', tokenData);
    return response.data;
  },
  unregisterDeviceToken: async (token) => {
    const response = await api.post('/notifications/token/unregister', { token });
    return response.data;
  },
  getNotifications: async (params = {}) => {
    const response = await api.get('/notifications', { params });
    return response.data;
  },
  getUnreadCount: async () => {
    const response = await api.get('/notifications/unread-count');
    return response.data;
  },
  markAsRead: async (notificationId) => {
    const response = await api.patch(`/notifications/${notificationId}/read`);
    return response.data;
  },
  markAllAsRead: async () => {
    const response = await api.patch('/notifications/read-all');
    return response.data;
  }
};

// ==========================================
// 11. Location & Geocoding Search APIs
// ==========================================
export const locationApi = {
  searchAddress: async (query) => {
    const response = await api.get('/locations/search-address', { params: { q: query } });
    return response.data;
  },
  reverseGeocode: async (lat, lon) => {
    const response = await api.get('/locations/reverse-geocode', { params: { lat, lon } });
    return response.data;
  }
};

export const negotiationApi = {
  getConfig: async () => {
    const response = await api.get('/negotiations/config');
    return response.data;
  },
  createOffer: async (payload) => {
    const response = await api.post('/negotiations/offer', payload);
    return response.data;
  },
  getMyNegotiations: async (params = {}) => {
    const response = await api.get('/negotiations/customer', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/negotiations/${id}`);
    return response.data;
  },
  respond: async (id, payload) => {
    const response = await api.post(`/negotiations/${id}/customer-respond`, payload);
    return response.data;
  },
  applyToBooking: async (id, bookingId) => {
    const response = await api.post(`/negotiations/${id}/apply-to-booking`, { bookingId });
    return response.data;
  }
};

export default api;

