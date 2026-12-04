const express = require('express');
const router = express.Router();
const bookingController = require('../controllers/bookingController');
const { authenticate, requireRole } = require('../middleware/auth');
const { enforceTermsAcceptance } = require('../middleware/termsCheck');
const {
  validateObjectId,
  validateCreateBooking,
  validateCancelBooking,
  validateProviderCancelBooking,
  validateRejectBooking,
  validateVerifyPayment,
  validateSubmitSpareParts,
  validateReviewSpareParts,
  validateSelectSparePartsPaymentMethod,
  validateSelectPostServicePaymentChoice,
  validateUpdateTeamSize
} = require('../middleware/validation');

// ==========================================
// 1. Customer Booking Routes (Role: customer)
// ==========================================

// Create booking (instant or scheduled)
router.post(
  '/',
  authenticate,
  requireRole('customer'),
  validateCreateBooking,
  bookingController.createBooking
);

// List authenticated customer's bookings
router.get(
  '/customer',
  authenticate,
  requireRole('customer'),
  bookingController.getCustomerBookings
);

// Get single customer booking details
router.get(
  '/customer/:id',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.getCustomerBookingById
);

// Cancel customer booking
router.patch(
  '/customer/:id/cancel',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateCancelBooking,
  bookingController.cancelCustomerBooking
);

// Customer reviews (approve / reject) proposed spare parts
router.patch(
  '/customer/:id/spare-parts/review',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateReviewSpareParts,
  bookingController.reviewSpareParts
);

// Customer selects payment method (online vs cash) for approved spare parts
router.patch(
  '/customer/:id/spare-parts/payment-method',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateSelectSparePartsPaymentMethod,
  bookingController.selectSparePartsPaymentMethod
);

// Customer creates Razorpay order for approved spare parts
router.post(
  '/customer/:id/spare-parts/payment/order',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.createSparePartsPaymentOrder
);

// Customer verifies Razorpay payment for approved spare parts
router.post(
  '/customer/:id/spare-parts/payment/verify',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateVerifyPayment,
  bookingController.verifySparePartsPayment
);

// Customer reports spare parts payment cancelled or failed
router.post(
  '/customer/:id/spare-parts/payment/failure',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.recordSparePartsPaymentFailure
);

// Customer selects post-service payment choice (cash vs online)
router.patch(
  '/customer/:id/payment-choice',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateSelectPostServicePaymentChoice,
  bookingController.selectPostServicePaymentChoice
);

// Initiate Razorpay payment order for customer booking
router.post(
  '/customer/:id/payment/order',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.createPaymentOrder
);

// Retry / reconcile Razorpay payment order for eligible customer booking
router.post(
  '/customer/:id/payment/retry',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.retryPaymentOrder
);

// Verify Razorpay payment signature for customer booking
router.post(
  '/customer/:id/payment/verify',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  validateVerifyPayment,
  bookingController.verifyPayment
);

// Record payment failure or cancellation for customer booking
router.post(
  '/customer/:id/payment/failure',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.recordPaymentFailure
);

// ==========================================
// 2. Provider Booking Routes (Role: provider)
// ==========================================
router.use('/provider', authenticate, requireRole('provider'), enforceTermsAcceptance);

// List pending requests (assigned + instant pool)
router.get(
  '/provider/requests',
  authenticate,
  requireRole('provider'),
  bookingController.getProviderRequests
);

// List provider booking history
router.get(
  '/provider/history',
  authenticate,
  requireRole('provider'),
  bookingController.getProviderHistory
);

// Get single booking details for provider
router.get(
  '/provider/:id',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  bookingController.getProviderBookingById
);

// Accept booking request (concurrency-safe atomic claim)
router.patch(
  '/provider/:id/accept',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  bookingController.acceptProviderBooking
);

// Update / confirm service team size (provider)
router.patch(
  '/provider/:id/team-size',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  validateUpdateTeamSize,
  bookingController.updateProviderTeamSize
);

// Reject booking request
router.patch(
  '/provider/:id/reject',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  validateRejectBooking,
  bookingController.rejectProviderBooking
);

// Cancel accepted booking (provider with mandatory reason & audit trail)
router.patch(
  '/provider/:id/cancel',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  validateProviderCancelBooking,
  bookingController.cancelProviderBooking
);

// Start service (accepted -> in_progress)
router.patch(
  '/provider/:id/start',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  bookingController.startProviderService
);

// Provider submits / updates spare parts charges (accepted or in_progress)
router.post(
  '/provider/:id/spare-parts',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  validateSubmitSpareParts,
  bookingController.submitSpareParts
);

// Provider confirms cash received on service
router.patch(
  '/provider/:id/cash/confirm',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  bookingController.confirmCashPaymentByProvider
);

// Complete service (in_progress -> completed)
router.patch(
  '/provider/:id/complete',
  authenticate,
  requireRole('provider'),
  validateObjectId('id'),
  bookingController.completeProviderService
);

// Customer confirms cash payment
router.patch(
  '/customer/:id/cash/confirm',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.confirmCashPaymentByCustomer
);

// Customer reports cash payment dispute
router.post(
  '/customer/:id/cash/dispute',
  authenticate,
  requireRole('customer'),
  validateObjectId('id'),
  bookingController.reportCashPaymentDispute
);

// ==========================================
// 3. Admin Booking Routes (Role: admin)
// ==========================================

// List all platform bookings with pagination and filters
router.get(
  '/admin',
  authenticate,
  requireRole('admin'),
  bookingController.getAdminBookings
);

// Get platform booking live statistics
router.get(
  '/admin/stats',
  authenticate,
  requireRole('admin'),
  bookingController.getAdminBookingStats
);

// View single booking details
router.get(
  '/admin/:id',
  authenticate,
  requireRole('admin'),
  validateObjectId('id'),
  bookingController.getAdminBookingById
);

// Supervised cancellation by admin
router.patch(
  '/admin/:id/cancel',
  authenticate,
  requireRole('admin'),
  validateObjectId('id'),
  validateCancelBooking,
  bookingController.cancelAdminBooking
);

// ==========================================
// 4. Notification Routes (Any authenticated user)
// ==========================================
router.get(
  '/user/notifications',
  authenticate,
  bookingController.getNotifications
);

router.patch(
  '/user/notifications/:id/read',
  authenticate,
  validateObjectId('id'),
  bookingController.markNotificationAsRead
);

module.exports = router;
