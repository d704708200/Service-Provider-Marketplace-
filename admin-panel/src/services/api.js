import axios from 'axios';

// Resolve API base URL:
// 1. Explicit environment variable import.meta.env.VITE_API_URL if configured
// 2. If running on public hosting (e.g. Netlify, Vercel), default to the live production Render backend
// 3. Fall back to local development server (localhost:5000) only when developing on localhost
const resolveBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location) {
    const isLocalhost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.hostname === '[::1]';
    if (!isLocalhost) {
      // In production hosting (e.g. Netlify), use configured non-localhost VITE_API_URL or live Render backend
      const envUrl = import.meta.env.VITE_API_URL;
      if (envUrl && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
        return envUrl;
      }
      return 'https://service-provider-marketplace.onrender.com/api';
    }
  }
  return import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
};

const BASE_URL = resolveBaseUrl();

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json'
  }
});

// Callback for handling 401 unauthenticated globally in React context
let onUnauthorizedCallback = null;

export const setOnUnauthorizedCallback = (callback) => {
  onUnauthorizedCallback = callback;
};

// Request Interceptor: Attach Bearer token if present and let browser set multipart boundary for FormData
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('admin_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    if (typeof FormData !== 'undefined' && config.data instanceof FormData && config.headers) {
      if (typeof config.headers.delete === 'function') {
        config.headers.delete('Content-Type');
      }
      delete config.headers['Content-Type'];
      delete config.headers['content-type'];
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response Interceptor: Format error and handle 401/403
api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    if (error.response) {
      const { status, data } = error.response;
      
      // Extract human-friendly error message from standard backend format
      const message =
        data?.error?.message ||
        data?.message ||
        (status === 401
          ? 'Authentication required or session expired. Please sign in again.'
          : status === 403
          ? 'Access denied: You lack sufficient administrative privileges.'
          : status === 404
          ? 'Requested resource not found.'
          : status >= 500
          ? 'Server error occurred. Please try again later.'
          : 'An unexpected error occurred.');

      error.userMessage = message;

      // Handle unauthenticated (401) on protected routes, not on login attempts
      if (status === 401) {
        localStorage.removeItem('admin_token');
        const isLoginRequest = error.config?.url?.includes('/auth/login');
        if (!isLoginRequest && typeof onUnauthorizedCallback === 'function') {
          onUnauthorizedCallback(message);
        }
      }
    } else if (error.request) {
      error.userMessage = 'Unable to reach backend service. Verify server is running at ' + BASE_URL;
    } else {
      error.userMessage = error.message || 'Network request configuration failed.';
    }

    return Promise.reject(error);
  }
);

// Auth API Methods
export const authApi = {
  loginAdmin: async (credentials) => {
    const response = await api.post('/auth/login/admin', credentials);
    return response.data;
  },
  getMe: async () => {
    const response = await api.get('/auth/me');
    return response.data;
  },
  checkHealth: async () => {
    const response = await api.get('/health');
    return response.data;
  }
};

// Categories API Methods
export const categoryApi = {
  getAll: async (params = {}) => {
    try {
      const response = await api.get('/categories/admin', { params });
      return response.data;
    } catch (err) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        const fallback = await api.get('/categories', { params });
        return fallback.data;
      }
      throw err;
    }
  },
  getAdminCategories: async (params = {}) => {
    const response = await api.get('/categories/admin', { params });
    return response.data;
  },
  getCategories: async (params = {}) => {
    const response = await api.get('/categories/admin', { params });
    return response.data;
  },
  getPublicCategories: async (params = {}) => {
    const response = await api.get('/categories', { params });
    return response.data;
  },
  getCategoryById: async (id) => {
    const response = await api.get(`/categories/${id}`);
    return response.data;
  },
  createCategory: async (categoryData) => {
    const response = await api.post('/categories', categoryData);
    return response.data;
  },
  updateCategory: async (id, categoryData) => {
    const response = await api.put(`/categories/${id}`, categoryData);
    return response.data;
  },
  updateCategoryStatus: async (id, isActive) => {
    const response = await api.patch(`/categories/${id}/status`, { isActive });
    return response.data;
  },
  deleteCategory: async (id) => {
    const response = await api.delete(`/categories/${id}`);
    return response.data;
  },
  uploadCategoryIcon: async (formData, onUploadProgress) => {
    const response = await api.post('/categories/admin/upload-icon', formData, {
      onUploadProgress: (progressEvent) => {
        if (typeof onUploadProgress === 'function' && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onUploadProgress(percent);
        }
      }
    });
    return response.data;
  }
};

// Services Catalog API Methods
export const serviceApi = {
  getAdminServices: async (params = {}) => {
    const response = await api.get('/services/admin', { params });
    return response.data;
  },
  getPublicServices: async (params = {}) => {
    const response = await api.get('/services', { params });
    return response.data;
  },
  getServiceById: async (id) => {
    const response = await api.get(`/services/${id}`);
    return response.data;
  },
  createService: async (serviceData) => {
    const response = await api.post('/services', serviceData);
    return response.data;
  },
  updateService: async (id, serviceData) => {
    const response = await api.put(`/services/${id}`, serviceData);
    return response.data;
  },
  updateServiceStatus: async (id, isActive) => {
    const response = await api.patch(`/services/${id}/status`, { isActive });
    return response.data;
  },
  deleteService: async (id) => {
    const response = await api.delete(`/services/${id}`);
    return response.data;
  }
};

// Provider & Verification API Methods
export const providerApi = {
  getAdminProviders: async (params = {}) => {
    const response = await api.get('/providers/admin', { params });
    return response.data;
  },
  getPendingVerifications: async (params = {}) => {
    const response = await api.get('/providers/admin/pending', {
      params: { ...params, _t: Date.now() }
    });
    return response.data;
  },
  getAdminProviderById: async (id) => {
    const response = await api.get(`/providers/admin/${id}`, {
      params: { _t: Date.now() }
    });
    return response.data;
  },
  reviewDocument: async (providerId, documentId, reviewData) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/documents/${documentId}/status`,
      reviewData
    );
    return response.data;
  },
  reviewKYC: async (providerId, kycData) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/kyc/review`,
      kycData
    );
    return response.data;
  },
  reviewServiceCertification: async (providerId, reviewData) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/certification/review`,
      reviewData
    );
    return response.data;
  },
  updateVerification: async (providerId, verificationData) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/verification`,
      verificationData
    );
    return response.data;
  },
  updateAccountStatus: async (providerId, isActive) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/account-status`,
      { isActive }
    );
    return response.data;
  },
  updateTopRatedStatus: async (providerId, topRatedData) => {
    const response = await api.patch(
      `/providers/admin/${providerId}/top-rated`,
      topRatedData
    );
    return response.data;
  },
  deleteProvider: async (providerId) => {
    const response = await api.delete(`/providers/admin/${providerId}`);
    return response.data;
  },
  getPublicProviders: async (params = {}) => {
    const response = await api.get('/providers', { params });
    return response.data;
  },
  getPublicProviderById: async (id) => {
    const response = await api.get(`/providers/${id}`);
    return response.data;
  }
};

// Customer API Methods
export const customerApi = {
  getAdminCustomers: async (params = {}) => {
    const response = await api.get('/customers/admin', { params });
    return response.data;
  },
  deleteCustomer: async (customerId) => {
    const response = await api.delete(`/customers/admin/${customerId}`);
    return response.data;
  }
};

// Bookings & Service Requests API Methods
export const bookingApi = {
  getAdminBookings: async (params = {}) => {
    const response = await api.get('/bookings/admin', { params });
    return response.data;
  },
  getAdminBookingStats: async () => {
    const response = await api.get('/bookings/admin/stats');
    return response.data;
  },
  getAdminBookingById: async (id) => {
    const response = await api.get(`/bookings/admin/${id}`);
    return response.data;
  },
  cancelBooking: async (id, cancellationReason) => {
    const response = await api.patch(`/bookings/admin/${id}/cancel`, { cancellationReason });
    return response.data;
  }
};

// Home Promotional Banner API Methods
export const bannerApi = {
  getAdminBanner: async () => {
    const response = await api.get('/banner/admin');
    return response.data;
  },
  updateAdminBanner: async (bannerData) => {
    const response = await api.put('/banner/admin', bannerData);
    return response.data;
  },
  getPublicBanner: async () => {
    const response = await api.get('/banner');
    return response.data;
  }
};

// Dashboard & Analytics API Methods
export const dashboardApi = {
  getOverviewStats: async () => {
    // Aggregates live customer count, provider count, pending verifications, catalog count, and booking stats
    const [custRes, provRes, pendingRes, svcRes, bkStatsRes] = await Promise.all([
      customerApi.getAdminCustomers({ limit: 1 }),
      providerApi.getAdminProviders({ limit: 1 }),
      providerApi.getPendingVerifications({ limit: 1 }),
      serviceApi.getAdminServices({ limit: 1 }),
      bookingApi.getAdminBookingStats().catch(() => ({ success: false, data: null }))
    ]);

    return {
      success: true,
      data: {
        customersCount: custRes?.pagination?.total ?? (custRes?.data?.length || 0),
        providersCount: provRes?.pagination?.total ?? (provRes?.data?.length || 0),
        pendingVerificationsCount: pendingRes?.pagination?.total ?? (pendingRes?.data?.length || 0),
        servicesCount: svcRes?.pagination?.total ?? (svcRes?.data?.length || 0),
        bookingStats: bkStatsRes?.data || null
      }
    };
  },
  getRecentActivity: async () => {
    // Reuses the live bookings endpoint to generate real-time activity events
    const bkRes = await bookingApi.getAdminBookings({ limit: 8 });
    return {
      success: true,
      data: bkRes?.data || []
    };
  }
};

// Reviews & Ratings Moderation API Methods
export const reviewApi = {
  getAdminReviews: async (params = {}) => {
    const response = await api.get('/reviews/admin', { params });
    return response.data;
  },
  updateReviewVisibility: async (id, isPublic) => {
    const response = await api.patch(`/reviews/admin/${id}/visibility`, { isPublic });
    return response.data;
  },
  deleteReview: async (id) => {
    const response = await api.delete(`/reviews/admin/${id}`);
    return response.data;
  }
};

// Service Areas & Locations API Methods
export const locationApi = {
  getAdminLocations: async (params = {}) => {
    const response = await api.get('/locations/admin', { params });
    return response.data;
  },
  createLocation: async (locationData) => {
    const response = await api.post('/locations/admin', locationData);
    return response.data;
  },
  updateLocation: async (id, locationData) => {
    const response = await api.put(`/locations/admin/${id}`, locationData);
    return response.data;
  },
  toggleLocationStatus: async (id, isActive) => {
    const response = await api.patch(`/locations/admin/${id}/status`, { isActive });
    return response.data;
  },
  deleteLocation: async (id) => {
    const response = await api.delete(`/locations/admin/${id}`);
    return response.data;
  }
};

// Reports & Financial Analytics API Methods
export const reportApi = {
  getPlatformReports: async (params = {}) => {
    const response = await api.get('/reports/admin', { params });
    return response.data;
  }
};

// Home Screen Slider Banners API Methods
export const homeBannerApi = {
  getAll: async (params = {}) => {
    const response = await api.get('/admin/home-banners', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/admin/home-banners/${id}`);
    return response.data;
  },
  create: async (data, onUploadProgress) => {
    const response = await api.post('/admin/home-banners', data, {
      onUploadProgress: (progressEvent) => {
        if (typeof onUploadProgress === 'function' && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onUploadProgress(percent);
        }
      }
    });
    return response.data;
  },
  update: async (id, data, onUploadProgress) => {
    const response = await api.put(`/admin/home-banners/${id}`, data, {
      onUploadProgress: (progressEvent) => {
        if (typeof onUploadProgress === 'function' && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onUploadProgress(percent);
        }
      }
    });
    return response.data;
  },
  delete: async (id) => {
    const response = await api.delete(`/admin/home-banners/${id}`);
    return response.data;
  },
  toggleStatus: async (id, isActive) => {
    const response = await api.patch(`/admin/home-banners/${id}/status`, { isActive });
    return response.data;
  },
  reorder: async (orderedIds) => {
    const response = await api.patch('/admin/home-banners/reorder', { orderedIds });
    return response.data;
  }
};

// Admin Wallet Management APIs
export const walletApi = {
  getWallets: async (params = {}) => {
    const response = await api.get('/admin/wallets', { params });
    return response.data;
  },
  getWithdrawals: async (params = {}) => {
    const response = await api.get('/admin/wallets/withdrawals', { params });
    return response.data;
  },
  approveWithdrawal: async (id, note) => {
    const response = await api.post(`/admin/wallets/withdrawals/${id}/approve`, { note });
    return response.data;
  },
  rejectWithdrawal: async (id, reason) => {
    const response = await api.post(`/admin/wallets/withdrawals/${id}/reject`, { reason });
    return response.data;
  },
  payoutWithdrawal: async (id, data) => {
    const response = await api.post(`/admin/wallets/withdrawals/${id}/payout`, data);
    return response.data;
  },
  adjustWallet: async (id, data) => {
    const response = await api.post(`/admin/wallets/${id}/adjust`, data);
    return response.data;
  },
  // Commission Payable Endpoints
  getCommissions: async (params = {}) => {
    const response = await api.get('/admin/wallets/commissions', { params });
    return response.data;
  },
  toggleAutoCommissionAdjustment: async (providerId, enabled) => {
    const response = await api.patch(`/admin/wallets/providers/${providerId}/commission/auto-adjustment`, { enabled });
    return response.data;
  },
  settleCommission: async (providerId, data) => {
    const response = await api.post(`/admin/wallets/providers/${providerId}/commission/settle`, data);
    return response.data;
  },
  waiveCommission: async (providerId, data) => {
    const response = await api.post(`/admin/wallets/providers/${providerId}/commission/waive`, data);
    return response.data;
  },
  adjustCommission: async (providerId, data) => {
    const response = await api.post(`/admin/wallets/providers/${providerId}/commission/adjust`, data);
    return response.data;
  }
};

// Admin & Public Service Tags Management APIs
export const tagApi = {
  getTags: async (params = {}) => {
    const response = await api.get('/tags', { params });
    return response.data;
  },
  getTagById: async (id) => {
    const response = await api.get(`/tags/${id}`);
    return response.data;
  },
  createTag: async (data) => {
    const response = await api.post('/tags', data);
    return response.data;
  },
  updateTag: async (id, data) => {
    const response = await api.put(`/tags/${id}`, data);
    return response.data;
  },
  updateStatus: async (id, statusData) => {
    const response = await api.patch(`/tags/${id}/status`, statusData);
    return response.data;
  },
  deleteTag: async (id) => {
    const response = await api.delete(`/tags/${id}`);
    return response.data;
  },
  getTagProviders: async (id, params = {}) => {
    const response = await api.get(`/tags/${id}/providers`, { params });
    return response.data;
  },
  getCategoryTags: async (categoryId) => {
    const response = await api.get(`/categories/${categoryId}/tags`);
    return response.data;
  }
};

export const settingApi = {
  getCommissionSetting: async () => {
    const response = await api.get('/admin/settings/commission');
    return response.data;
  },
  updateCommissionSetting: async (data) => {
    const response = await api.put('/admin/settings/commission', data);
    return response.data;
  },
  getLabourCommissionSetting: async () => {
    const response = await api.get('/admin/settings/commission/labour');
    return response.data;
  },
  updateLabourCommissionSetting: async (data) => {
    const response = await api.put('/admin/settings/commission/labour', data);
    return response.data;
  }
};

export const serviceRadiusApi = {
  getAll: async (params = {}) => {
    const response = await api.get('/service-radii', { params });
    return response.data;
  },
  list: async (params = {}) => {
    const response = await api.get('/service-radii', { params });
    return response.data;
  },
  getById: async (id) => {
    const response = await api.get(`/service-radii/${id}`);
    return response.data;
  },
  create: async (data) => {
    const response = await api.post('/service-radii', data);
    return response.data;
  },
  update: async (id, data) => {
    const response = await api.put(`/service-radii/${id}`, data);
    return response.data;
  },
  addRadiusOption: async (id, data) => {
    const response = await api.post(`/service-radii/${id}/radii`, data);
    return response.data;
  },
  toggleRadiusOptionStatus: async (id, radiusId, isActive) => {
    const response = await api.patch(`/service-radii/${id}/radii/${radiusId}/status`, { isActive });
    return response.data;
  },
  deleteRadiusOption: async (id, radiusId) => {
    const response = await api.delete(`/service-radii/${id}/radii/${radiusId}`);
    return response.data;
  },
  getProviders: async (id, params = {}) => {
    const response = await api.get(`/service-radii/${id}/providers`, { params });
    return response.data;
  },
  delete: async (id) => {
    const response = await api.delete(`/service-radii/${id}`);
    return response.data;
  }
};

// Dual Platform Commission Deduction Monitoring APIs
export const commissionMonitoringApi = {
  getDashboard: async (params = {}) => {
    const response = await api.get('/admin/commissions/dashboard', { params });
    return response.data;
  },
  getTransactions: async (params = {}) => {
    const response = await api.get('/admin/commissions/transactions', { params });
    return response.data;
  },
  exportCsv: async (params = {}) => {
    const response = await api.get('/admin/commissions/export', { params, responseType: 'blob' });
    return response.data;
  },
  getBookingBreakdown: async (bookingId) => {
    const response = await api.get(`/admin/commissions/booking/${bookingId}`);
    return response.data;
  },
  adjustTransaction: async (id, data) => {
    const response = await api.post(`/admin/commissions/transactions/${id}/adjust`, data);
    return response.data;
  },
  reconcileHistorical: async () => {
    const response = await api.post('/admin/commissions/reconcile');
    return response.data;
  }
};

// City-wise Booking Analytics APIs
export const cityAnalyticsApi = {
  getCities: async (params = {}) => {
    const response = await api.get('/admin/analytics/cities', { params });
    return response.data;
  },
  getCityBookings: async (city, params = {}) => {
    const response = await api.get(`/admin/analytics/cities/${encodeURIComponent(city)}/bookings`, { params });
    return response.data;
  },
  getCitySummary: async (city, params = {}) => {
    const response = await api.get(`/admin/analytics/cities/${encodeURIComponent(city)}/summary`, { params });
    return response.data;
  },
  exportCSV: async (params = {}) => {
    const response = await api.get('/admin/analytics/cities/export', { params, responseType: 'blob' });
    return response.data;
  }
};

// Admin Refund Requests APIs
export const refundApi = {
  getAdminRefunds: async (params = {}) => {
    const response = await api.get('/admin/refunds', { params });
    return response.data;
  },
  getAdminRefundById: async (id) => {
    const response = await api.get(`/admin/refunds/${id}`);
    return response.data;
  },
  approveRefund: async (id) => {
    const response = await api.post(`/admin/refunds/${id}/approve`);
    return response.data;
  },
  rejectRefund: async (id, rejectionReason) => {
    const response = await api.post(`/admin/refunds/${id}/reject`, { rejectionReason });
    return response.data;
  }
};

export const negotiationApi = {
  listAll: async (params = {}) => {
    const response = await api.get('/negotiations/admin/all', { params });
    return response.data;
  },
  getConfig: async () => {
    const response = await api.get('/negotiations/config');
    return response.data;
  },
  updateConfig: async (payload) => {
    const response = await api.put('/negotiations/admin/config', payload);
    return response.data;
  },
  adjustPrice: async (id, payload) => {
    const response = await api.patch(`/negotiations/admin/${id}/adjust`, payload);
    return response.data;
  },
  toggleCategory: async (categoryId, payload) => {
    const response = await api.patch(`/negotiations/admin/category/${categoryId}/toggle`, payload);
    return response.data;
  },
  toggleService: async (serviceId, payload) => {
    const response = await api.patch(`/negotiations/admin/service/${serviceId}/toggle`, payload);
    return response.data;
  }
};

export default api;

