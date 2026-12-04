const express = require('express');
const refundController = require('../controllers/refundController');
const { authenticate, requireRole } = require('../middleware/auth');
const { validateObjectId } = require('../middleware/validation');

// Customer Refund Router (/api/refunds)
const customerRefundRouter = express.Router();
customerRefundRouter.use(authenticate, requireRole('customer'));

customerRefundRouter.get('/customer', refundController.getCustomerRefundRequests);
customerRefundRouter.get(
  '/customer/bookings/:id',
  validateObjectId('id'),
  refundController.getCustomerBookingRefund
);
customerRefundRouter.post(
  '/customer/bookings/:id',
  validateObjectId('id'),
  refundController.submitCustomerRefundRequest
);

// Admin Refund Router (/api/admin/refunds)
const adminRefundRouter = express.Router();
adminRefundRouter.use(authenticate, requireRole('admin'));

adminRefundRouter.get('/', refundController.adminListRefundRequests);
adminRefundRouter.get('/:id', validateObjectId('id'), refundController.adminGetRefundRequestById);
adminRefundRouter.post('/:id/approve', validateObjectId('id'), refundController.adminApproveRefundRequest);
adminRefundRouter.post('/:id/reject', validateObjectId('id'), refundController.adminRejectRefundRequest);

module.exports = {
  customerRefundRouter,
  adminRefundRouter
};
