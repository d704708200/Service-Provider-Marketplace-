const express = require('express');
const router = express.Router();
const negotiationController = require('../controllers/negotiationController');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validation');

// Public / Authenticated Config
router.get('/config', authenticate, negotiationController.getConfig);

// Customer & Provider Initial Offer Route (ownership enforced in service)
router.post('/offer', authenticate, requireRole('customer', 'provider'), negotiationController.createOffer);
router.get('/customer', authenticate, requireRole('customer'), negotiationController.getCustomerNegotiations);
router.post('/:id/customer-respond', authenticate, requireRole('customer'), validateObjectId('id'), negotiationController.customerRespond);

// Provider Routes
router.get('/provider', authenticate, requireRole('provider'), negotiationController.getProviderNegotiations);
router.post('/:id/provider-respond', authenticate, requireRole('provider'), validateObjectId('id'), negotiationController.providerRespond);
router.patch('/provider/preference', authenticate, requireRole('provider'), negotiationController.providerToggleNegotiation);

// Admin Routes
router.get('/admin/all', authenticate, requireRole('admin'), negotiationController.adminListNegotiations);
router.put('/admin/config', authenticate, requireRole('admin'), negotiationController.updateConfig);
router.patch('/admin/:id/adjust', authenticate, requireRole('admin'), validateObjectId('id'), negotiationController.adminAdjustNegotiation);
router.patch('/admin/category/:categoryId/toggle', authenticate, requireRole('admin'), validateObjectId('categoryId'), negotiationController.adminToggleCategoryNegotiation);
router.patch('/admin/service/:serviceId/toggle', authenticate, requireRole('admin'), validateObjectId('serviceId'), negotiationController.adminToggleServiceNegotiation);

// Shared Detail & Apply-to-Booking Routes (Ownership enforced inside service)
router.post('/:id/apply-to-booking', authenticate, requireRole('customer', 'provider'), validateObjectId('id'), negotiationController.applyToBooking);
router.get('/:id', authenticate, validateObjectId('id'), negotiationController.getNegotiationById);

module.exports = router;
