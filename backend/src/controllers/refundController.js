const refundService = require('../services/refundService');

// Customer endpoints
const submitCustomerRefundRequest = async (req, res, next) => {
  try {
    const data = await refundService.submitCustomerRefundRequest(
      req.user._id,
      req.params.id,
      req.body
    );
    res.status(201).json({
      success: true,
      message: 'Refund request submitted successfully.',
      data
    });
  } catch (error) {
    next(error);
  }
};

const getCustomerBookingRefund = async (req, res, next) => {
  try {
    const data = await refundService.getCustomerBookingRefund(req.user._id, req.params.id);
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

const getCustomerRefundRequests = async (req, res, next) => {
  try {
    const data = await refundService.getCustomerRefundRequests(req.user._id);
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

// Admin endpoints
const adminListRefundRequests = async (req, res, next) => {
  try {
    const result = await refundService.getAdminRefundRequests(req.query);
    res.status(200).json({
      success: true,
      data: result.requests,
      pagination: result.pagination
    });
  } catch (error) {
    next(error);
  }
};

const adminGetRefundRequestById = async (req, res, next) => {
  try {
    const data = await refundService.getAdminRefundRequestById(req.params.id);
    res.status(200).json({
      success: true,
      data
    });
  } catch (error) {
    next(error);
  }
};

const adminApproveRefundRequest = async (req, res, next) => {
  try {
    const data = await refundService.approveAndInitiateRefund(req.user._id, req.params.id);
    res.status(200).json({
      success: true,
      message:
        data.refundStatus === 'PROCESSED'
          ? 'Refund approved and processed successfully.'
          : 'Refund approved and submitted to Razorpay for processing.',
      data
    });
  } catch (error) {
    next(error);
  }
};

const adminRejectRefundRequest = async (req, res, next) => {
  try {
    const data = await refundService.rejectRefundRequest(
      req.user._id,
      req.params.id,
      req.body?.rejectionReason
    );
    res.status(200).json({
      success: true,
      message: 'Refund request rejected.',
      data
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  submitCustomerRefundRequest,
  getCustomerBookingRefund,
  getCustomerRefundRequests,
  adminListRefundRequests,
  adminGetRefundRequestById,
  adminApproveRefundRequest,
  adminRejectRefundRequest
};
