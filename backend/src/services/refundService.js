const Booking = require('../models/Booking');
const Customer = require('../models/Customer');
const Provider = require('../models/Provider');
const RefundRequest = require('../models/RefundRequest');
const { REFUND_STATUSES, CUSTOMER_REFUND_REASONS } = require('../models/RefundRequest');
const paymentService = require('./paymentService');
const notificationService = require('./notificationService');
const commissionLedgerService = require('./commissionLedgerService');

const REASON_MAP = new Map(CUSTOMER_REFUND_REASONS.map((r) => [r.code, r.label]));
const REASON_LABEL_MAP = new Map(CUSTOMER_REFUND_REASONS.map((r) => [r.label.toLowerCase(), r]));
const ACTIVE_OR_DONE_STATUSES = ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'PROCESSED'];

const createHttpError = (message, statusCode) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Server-side eligibility & eligible refund amount calculation.
 * Never trusts client-submitted amounts.
 */
const computeRefundEligibility = async (booking) => {
  if (!booking) {
    throw createHttpError('Booking not found', 404);
  }
  if (booking.status !== 'cancelled') {
    throw createHttpError('Refund requests are only available for cancelled bookings.', 400);
  }
  const cancelledByProvider =
    booking.cancelledBy === 'provider' || booking.cancellationActorRole === 'PROVIDER';
  if (!cancelledByProvider) {
    throw createHttpError(
      'Refund requests via this flow are only eligible for bookings cancelled by the provider.',
      400
    );
  }
  if (booking.paymentMethod !== 'online') {
    throw createHttpError('Cash bookings are not eligible for online Razorpay refunds.', 400);
  }
  if (booking.paymentStatus === 'refunded') {
    throw createHttpError('This booking has already been refunded.', 400);
  }
  if (booking.paymentStatus !== 'paid') {
    throw createHttpError('Only captured and paid online bookings are eligible for a refund.', 400);
  }

  const razorpayPaymentId = booking.paymentDetails?.razorpayPaymentId
    ? String(booking.paymentDetails.razorpayPaymentId).trim()
    : '';
  if (!razorpayPaymentId) {
    throw createHttpError('No captured Razorpay payment reference found for this booking.', 400);
  }

  const originalOrderOrPaymentId =
    booking.paymentDetails?.razorpayOrderId || razorpayPaymentId;

  let expectedPaidRupees = Number(booking.pricing?.totalAmount || 0);
  if (
    booking.spareParts?.status === 'approved' &&
    booking.spareParts?.paymentStatus === 'paid' &&
    booking.spareParts?.paymentDetails?.razorpayPaymentId === razorpayPaymentId
  ) {
    expectedPaidRupees += Number(booking.spareParts?.totalAdditionalAmount || 0);
  }

  // Verify captured status directly with Razorpay when keys are configured
  let capturedRupees = expectedPaidRupees;
  let alreadyRefundedRupees = 0;

  try {
    const gatewayPayment = await paymentService.fetchPayment(razorpayPaymentId);
    if (gatewayPayment) {
      if (gatewayPayment.status !== 'captured') {
        throw createHttpError(
          `Payment '${razorpayPaymentId}' is '${gatewayPayment.status}' and has not been captured.`,
          400
        );
      }
      if (Number.isFinite(Number(gatewayPayment.amount))) {
        capturedRupees = Number(gatewayPayment.amount) / 100;
      }
      if (Number.isFinite(Number(gatewayPayment.amount_refunded))) {
        alreadyRefundedRupees = Number(gatewayPayment.amount_refunded) / 100;
      }
    }
  } catch (err) {
    if (err.statusCode === 400) throw err;
    const isTestOrNonProd =
      process.env.NODE_ENV !== 'production' || process.env.PAYMENT_PROVIDER_MODE === 'test';
    if (!isTestOrNonProd) {
      throw err;
    }
  }

  const eligibleAmount = Math.max(
    0,
    Math.round(Math.min(capturedRupees - alreadyRefundedRupees, expectedPaidRupees) * 100) / 100
  );

  if (eligibleAmount <= 0) {
    throw createHttpError('No remaining refundable balance is available for this payment.', 400);
  }

  return {
    razorpayPaymentId,
    originalPaymentId: originalOrderOrPaymentId,
    originalAmount: capturedRupees,
    eligibleAmount
  };
};

const validateCustomerRefundReason = (payload = {}) => {
  const rawCode = typeof payload.refundReasonCode === 'string'
    ? payload.refundReasonCode.trim().toUpperCase()
    : '';
  const rawReason = typeof payload.refundReason === 'string'
    ? payload.refundReason.trim()
    : '';

  let code = rawCode && REASON_MAP.has(rawCode) ? rawCode : null;
  let label = code ? REASON_MAP.get(code) : null;

  if (!code && rawReason) {
    const byLabel = REASON_LABEL_MAP.get(rawReason.toLowerCase());
    if (byLabel) {
      code = byLabel.code;
      label = byLabel.label;
    }
  }

  if (!code || !label) {
    throw createHttpError('Please select a valid refund reason.', 400);
  }

  const rawDetails = payload.refundAdditionalDetails ?? payload.additionalDetails ?? '';
  if (rawDetails !== null && rawDetails !== undefined && typeof rawDetails !== 'string') {
    throw createHttpError('Additional details must be a text string.', 400);
  }
  const trimmedDetails = typeof rawDetails === 'string' ? rawDetails.trim() : '';
  if (trimmedDetails.length > 500) {
    throw createHttpError('Additional details cannot exceed 500 characters.', 400);
  }
  if (code === 'OTHER' && trimmedDetails.length < 5) {
    throw createHttpError('Please provide brief details when selecting "Other."', 400);
  }

  return {
    refundReasonCode: code,
    refundReason: label,
    refundAdditionalDetails: trimmedDetails || null
  };
};

const notifyCustomerRefundEvent = async ({ customerId, booking, title, body, refundRequest }) => {
  try {
    const customer = await Customer.findById(customerId).select('user');
    if (!customer?.user) return;
    await notificationService.sendNotification({
      recipientIds: [customer.user],
      title,
      body,
      type: 'booking',
      data: {
        bookingId: booking._id.toString(),
        bookingReference: booking.bookingReference,
        refundRequestId: refundRequest._id.toString(),
        refundStatus: refundRequest.refundStatus,
        razorpayRefundId: refundRequest.razorpayRefundId || ''
      },
      bookingId: booking._id,
      idempotencyKey: `refund_${refundRequest._id}_${refundRequest.refundStatus}_${refundRequest.auditTrail?.length || 1}`
    });
  } catch (err) {
    console.warn('[REFUND_NOTIFICATION_WARN]', err.message);
  }
};

/**
 * Customer submits a refund request for a provider-cancelled online-paid booking.
 */
const submitCustomerRefundRequest = async (userId, bookingId, payload = {}) => {
  const customer = await Customer.findOne({ user: userId });
  if (!customer) {
    throw createHttpError('Customer profile not found', 404);
  }

  const booking = await Booking.findById(bookingId);
  if (!booking) {
    throw createHttpError(`Booking with ID '${bookingId}' not found`, 404);
  }

  if (booking.customer.toString() !== customer._id.toString()) {
    throw createHttpError('Access denied: You can only request a refund for your own booking.', 403);
  }

  const existingActive = await RefundRequest.findOne({
    bookingId: booking._id,
    refundStatus: { $in: ACTIVE_OR_DONE_STATUSES }
  });
  if (existingActive) {
    throw createHttpError(
      `A refund request already exists for this booking (Status: ${existingActive.refundStatus}).`,
      409
    );
  }

  const {
    razorpayPaymentId,
    originalPaymentId,
    originalAmount,
    eligibleAmount
  } = await computeRefundEligibility(booking);

  const reasonData = validateCustomerRefundReason(payload);
  const now = new Date();

  let refundRequest;
  try {
    refundRequest = await RefundRequest.create({
      bookingId: booking._id,
      customerId: customer._id,
      providerId: booking.provider || null,
      originalPaymentId,
      razorpayPaymentId,
      originalAmount,
      eligibleAmount,
      requestedAmount: eligibleAmount,
      refundReasonCode: reasonData.refundReasonCode,
      refundReason: reasonData.refundReason,
      refundAdditionalDetails: reasonData.refundAdditionalDetails,
      refundStatus: 'REQUESTED',
      requestedAt: now,
      auditTrail: [
        {
          status: 'REQUESTED',
          action: 'CUSTOMER_SUBMITTED',
          actorRole: 'CUSTOMER',
          actorId: userId,
          amount: eligibleAmount,
          note: reasonData.refundAdditionalDetails || reasonData.refundReason,
          timestamp: now
        }
      ]
    });
  } catch (createErr) {
    if (createErr && createErr.code === 11000) {
      throw createHttpError('A refund request already exists for this booking.', 409);
    }
    throw createErr;
  }

  await notifyCustomerRefundEvent({
    customerId: customer._id,
    booking,
    title: `Refund Request Submitted: ${booking.bookingReference}`,
    body: `Your refund request for ₹${eligibleAmount} on booking ${booking.bookingReference} has been submitted for review.`,
    refundRequest
  });

  return refundRequest;
};

const getCustomerBookingRefund = async (userId, bookingId) => {
  const customer = await Customer.findOne({ user: userId });
  if (!customer) throw createHttpError('Customer profile not found', 404);

  const booking = await Booking.findById(bookingId).select('customer');
  if (!booking) throw createHttpError('Booking not found', 404);
  if (booking.customer.toString() !== customer._id.toString()) {
    throw createHttpError('Access denied: You do not own this booking', 403);
  }

  return await RefundRequest.findOne({ bookingId }).sort({ createdAt: -1 }).lean();
};

const getCustomerRefundRequests = async (userId) => {
  const customer = await Customer.findOne({ user: userId });
  if (!customer) throw createHttpError('Customer profile not found', 404);

  return await RefundRequest.find({ customerId: customer._id })
    .populate({
      path: 'bookingId',
      select: 'bookingReference status pricing service provider',
      populate: { path: 'service', select: 'name' }
    })
    .sort({ createdAt: -1 })
    .lean();
};

const getAdminRefundRequests = async (query = {}) => {
  const filter = {};
  if (query.status && query.status !== 'all' && REFUND_STATUSES.includes(query.status)) {
    filter.refundStatus = query.status;
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [requests, total] = await Promise.all([
    RefundRequest.find(filter)
      .populate({
        path: 'bookingId',
        select:
          'bookingReference status paymentStatus paymentMethod pricing cancellationReasonCode cancellationReason cancellationAdditionalDetails cancelledAt service',
        populate: { path: 'service', select: 'name' }
      })
      .populate({
        path: 'customerId',
        populate: { path: 'user', select: 'name email phone' }
      })
      .populate({
        path: 'providerId',
        select: 'businessName',
        populate: { path: 'user', select: 'name email phone' }
      })
      .populate({
        path: 'reviewedBy',
        select: 'name email'
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    RefundRequest.countDocuments(filter)
  ]);

  return {
    requests,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
};

const getAdminRefundRequestById = async (refundRequestId) => {
  const doc = await RefundRequest.findById(refundRequestId)
    .populate({
      path: 'bookingId',
      populate: { path: 'service', select: 'name price' }
    })
    .populate({
      path: 'customerId',
      populate: { path: 'user', select: 'name email phone' }
    })
    .populate({
      path: 'providerId',
      select: 'businessName',
      populate: { path: 'user', select: 'name email phone' }
    })
    .populate({
      path: 'reviewedBy',
      select: 'name email'
    })
    .lean();

  if (!doc) {
    throw createHttpError('Refund request not found', 404);
  }
  return doc;
};

/**
 * Reconciles booking payment status, commission ledger, and notifications once Razorpay refund settles.
 */
const finalizeProcessedRefund = async ({ refundRequest, razorpayRefundId, refundedAmountRupees, actorRole = 'WEBHOOK', actorId = null }) => {
  const now = new Date();
  const booking = await Booking.findById(refundRequest.bookingId);
  if (!booking) return refundRequest;

  const updatedReq = await RefundRequest.findOneAndUpdate(
    { _id: refundRequest._id, refundStatus: { $ne: 'PROCESSED' } },
    {
      $set: {
        refundStatus: 'PROCESSED',
        razorpayRefundId: razorpayRefundId || refundRequest.razorpayRefundId,
        approvedAmount: refundedAmountRupees ?? refundRequest.approvedAmount ?? refundRequest.eligibleAmount,
        processedAt: now,
        failureReason: null
      },
      $push: {
        auditTrail: {
          status: 'PROCESSED',
          action: 'REFUND_PROCESSED',
          actorRole,
          actorId,
          amount: refundedAmountRupees ?? refundRequest.eligibleAmount,
          razorpayRefundId: razorpayRefundId || refundRequest.razorpayRefundId,
          note: 'Razorpay confirmed refund processed',
          timestamp: now
        }
      }
    },
    { new: true }
  );

  if (!updatedReq) {
    return await RefundRequest.findById(refundRequest._id);
  }

  if (booking.paymentStatus !== 'refunded') {
    booking.paymentStatus = 'refunded';
    if (!booking.paymentDetails) booking.paymentDetails = {};
    booking.paymentDetails.refundId = updatedReq.razorpayRefundId;
    booking.paymentDetails.refundStatus = 'processed';
    booking.paymentDetails.refundAmount = updatedReq.approvedAmount || updatedReq.eligibleAmount;
    booking.paymentDetails.refundedAt = now;
    booking.paymentDetails.refundFailureReason = null;
    await booking.save();
  }

  try {
    await commissionLedgerService.reverseOrRefundBookingCommissions(booking._id, {
      isRefund: true,
      reference: updatedReq.razorpayRefundId,
      role: 'admin',
      reason: `Customer refund processed (${updatedReq.refundReason})`
    });
  } catch (commErr) {
    console.warn('[REFUND_COMMISSION_RECONCILE_WARN]', commErr.message);
  }

  await notifyCustomerRefundEvent({
    customerId: updatedReq.customerId,
    booking,
    title: `Refund Processed: ${booking.bookingReference}`,
    body: `Your refund of ₹${updatedReq.approvedAmount || updatedReq.eligibleAmount} for booking ${booking.bookingReference} has been processed by Razorpay (Ref: ${updatedReq.razorpayRefundId}).`,
    refundRequest: updatedReq
  });

  return updatedReq;
};

/**
 * Admin approves a refund request and initiates the official Razorpay refund from the backend.
 * Does NOT mark PROCESSED merely because Admin clicked Approve unless Razorpay immediately returns status='processed'.
 */
const approveAndInitiateRefund = async (adminUserId, refundRequestId) => {
  const existing = await RefundRequest.findById(refundRequestId);
  if (!existing) {
    throw createHttpError('Refund request not found', 404);
  }

  if (existing.refundStatus === 'PROCESSED') {
    throw createHttpError('This refund request has already been processed.', 409);
  }
  if (existing.refundStatus === 'PROCESSING') {
    throw createHttpError('A Razorpay refund is already in progress for this request.', 409);
  }
  if (existing.refundStatus === 'REJECTED') {
    throw createHttpError('Rejected refund requests cannot be approved.', 400);
  }

  const booking = await Booking.findById(existing.bookingId);
  const { razorpayPaymentId, eligibleAmount } = await computeRefundEligibility(booking);

  const now = new Date();
  // Atomically lock request into PROCESSING before invoking Razorpay API to prevent duplicate refunds
  const locked = await RefundRequest.findOneAndUpdate(
    {
      _id: existing._id,
      refundStatus: { $in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'FAILED'] }
    },
    {
      $set: {
        refundStatus: 'PROCESSING',
        approvedAmount: eligibleAmount,
        reviewedAt: now,
        reviewedBy: adminUserId,
        failureReason: null
      },
      $push: {
        auditTrail: {
          status: 'PROCESSING',
          action: 'ADMIN_APPROVED_INITIATING_GATEWAY',
          actorRole: 'ADMIN',
          actorId: adminUserId,
          amount: eligibleAmount,
          note: `Admin approved ₹${eligibleAmount}; initiating Razorpay refund`,
          timestamp: now
        }
      }
    },
    { new: true }
  );

  if (!locked) {
    throw createHttpError('Refund request state changed concurrently; please refresh.', 409);
  }

  const amountInPaise = Math.round(eligibleAmount * 100);
  let gatewayRefund;
  try {
    gatewayRefund = await paymentService.createRefund(razorpayPaymentId, {
      amountInPaise,
      receipt: `RFD-${booking.bookingReference}`,
      notes: {
        bookingId: booking._id.toString(),
        bookingReference: booking.bookingReference,
        refundRequestId: locked._id.toString()
      }
    });
  } catch (gatewayErr) {
    const failReason = gatewayErr.message || 'Razorpay refund initiation failed';
    const failedDoc = await RefundRequest.findByIdAndUpdate(
      locked._id,
      {
        $set: {
          refundStatus: 'FAILED',
          failureReason: failReason
        },
        $push: {
          auditTrail: {
            status: 'FAILED',
            action: 'RAZORPAY_REFUND_FAILED',
            actorRole: 'SYSTEM',
            actorId: adminUserId,
            amount: eligibleAmount,
            note: failReason,
            timestamp: new Date()
          }
        }
      },
      { new: true }
    );

    await notifyCustomerRefundEvent({
      customerId: existing.customerId,
      booking,
      title: `Refund Initiation Failed: ${booking.bookingReference}`,
      body: `We could not initiate your refund of ₹${eligibleAmount} for booking ${booking.bookingReference} yet. Our team has been notified.`,
      refundRequest: failedDoc
    });

    throw gatewayErr;
  }

  const rzpRefundId = gatewayRefund?.id || null;
  const rzpStatus = String(gatewayRefund?.status || 'pending').toLowerCase();

  if (rzpStatus === 'processed') {
    return await finalizeProcessedRefund({
      refundRequest: { ...locked.toObject(), razorpayRefundId: rzpRefundId },
      razorpayRefundId: rzpRefundId,
      refundedAmountRupees: gatewayRefund.amount ? Number(gatewayRefund.amount) / 100 : eligibleAmount,
      actorRole: 'ADMIN',
      actorId: adminUserId
    });
  }

  // Gateway accepted refund asynchronously ('pending' / 'created'): stay in PROCESSING until webhook confirms
  const processingDoc = await RefundRequest.findByIdAndUpdate(
    locked._id,
    {
      $set: {
        refundStatus: 'PROCESSING',
        razorpayRefundId: rzpRefundId
      },
      $push: {
        auditTrail: {
          status: 'PROCESSING',
          action: 'RAZORPAY_REFUND_ACCEPTED',
          actorRole: 'SYSTEM',
          actorId: adminUserId,
          amount: eligibleAmount,
          razorpayRefundId: rzpRefundId,
          note: `Razorpay refund initiated (status: ${rzpStatus})`,
          timestamp: new Date()
        }
      }
    },
    { new: true }
  );

  if (!booking.paymentDetails) booking.paymentDetails = {};
  booking.paymentDetails.refundId = rzpRefundId;
  booking.paymentDetails.refundStatus = 'created';
  await booking.save();

  await notifyCustomerRefundEvent({
    customerId: existing.customerId,
    booking,
    title: `Refund Approved & Processing: ${booking.bookingReference}`,
    body: `Your refund request of ₹${eligibleAmount} for booking ${booking.bookingReference} was approved and submitted to Razorpay (Ref: ${rzpRefundId || 'Pending'}).`,
    refundRequest: processingDoc
  });

  return processingDoc;
};

/**
 * Admin rejects a refund request with mandatory explanation.
 */
const rejectRefundRequest = async (adminUserId, refundRequestId, rejectionReason) => {
  const reason = typeof rejectionReason === 'string' ? rejectionReason.trim() : '';
  if (reason.length < 5) {
    throw createHttpError('A clear rejection explanation (minimum 5 characters) is required.', 400);
  }
  if (reason.length > 500) {
    throw createHttpError('Rejection reason cannot exceed 500 characters.', 400);
  }

  const existing = await RefundRequest.findById(refundRequestId);
  if (!existing) {
    throw createHttpError('Refund request not found', 404);
  }
  if (['PROCESSED', 'PROCESSING'].includes(existing.refundStatus)) {
    throw createHttpError(
      `Cannot reject a refund request that is already ${existing.refundStatus}.`,
      400
    );
  }
  if (existing.refundStatus === 'REJECTED') {
    throw createHttpError('This refund request has already been rejected.', 400);
  }

  const now = new Date();
  const updated = await RefundRequest.findByIdAndUpdate(
    existing._id,
    {
      $set: {
        refundStatus: 'REJECTED',
        rejectionReason: reason,
        reviewedAt: now,
        reviewedBy: adminUserId
      },
      $push: {
        auditTrail: {
          status: 'REJECTED',
          action: 'ADMIN_REJECTED',
          actorRole: 'ADMIN',
          actorId: adminUserId,
          note: reason,
          timestamp: now
        }
      }
    },
    { new: true }
  );

  const booking = await Booking.findById(existing.bookingId);
  if (booking) {
    await notifyCustomerRefundEvent({
      customerId: existing.customerId,
      booking,
      title: `Refund Request Rejected: ${booking.bookingReference}`,
      body: `Your refund request for booking ${booking.bookingReference} was rejected. Reason: ${reason}.`,
      refundRequest: updated
    });
  }

  return updated;
};

/**
 * Synchronizes RefundRequest state from verified Razorpay refund webhooks.
 */
const handleRefundWebhookUpdate = async ({ event, refundId, paymentId, refundAmountRupees, failureReason }) => {
  let refundReq = null;
  if (refundId) {
    refundReq = await RefundRequest.findOne({ razorpayRefundId: refundId });
  }
  if (!refundReq && paymentId) {
    refundReq = await RefundRequest.findOne({
      razorpayPaymentId: paymentId,
      refundStatus: { $in: ['APPROVED', 'PROCESSING', 'REQUESTED', 'UNDER_REVIEW', 'FAILED'] }
    }).sort({ createdAt: -1 });
  }
  if (!refundReq) return null;

  if (refundReq.refundStatus === 'PROCESSED') {
    return refundReq;
  }

  if (event === 'refund.created') {
    return await RefundRequest.findByIdAndUpdate(
      refundReq._id,
      {
        $set: {
          refundStatus: 'PROCESSING',
          razorpayRefundId: refundId || refundReq.razorpayRefundId
        },
        $push: {
          auditTrail: {
            status: 'PROCESSING',
            action: 'WEBHOOK_REFUND_CREATED',
            actorRole: 'WEBHOOK',
            razorpayRefundId: refundId,
            amount: refundAmountRupees || refundReq.eligibleAmount,
            note: 'Razorpay webhook refund.created received',
            timestamp: new Date()
          }
        }
      },
      { new: true }
    );
  }

  if (event === 'refund.processed') {
    return await finalizeProcessedRefund({
      refundRequest: refundReq,
      razorpayRefundId: refundId,
      refundedAmountRupees: refundAmountRupees,
      actorRole: 'WEBHOOK',
      actorId: null
    });
  }

  if (event === 'refund.failed') {
    const reason = failureReason || 'Refund failed at Razorpay gateway';
    const failedDoc = await RefundRequest.findByIdAndUpdate(
      refundReq._id,
      {
        $set: {
          refundStatus: 'FAILED',
          razorpayRefundId: refundId || refundReq.razorpayRefundId,
          failureReason: reason
        },
        $push: {
          auditTrail: {
            status: 'FAILED',
            action: 'WEBHOOK_REFUND_FAILED',
            actorRole: 'WEBHOOK',
            razorpayRefundId: refundId,
            amount: refundAmountRupees || refundReq.eligibleAmount,
            note: reason,
            timestamp: new Date()
          }
        }
      },
      { new: true }
    );

    const booking = await Booking.findById(refundReq.bookingId);
    if (booking) {
      await notifyCustomerRefundEvent({
        customerId: refundReq.customerId,
        booking,
        title: `Refund Processing Failed: ${booking.bookingReference}`,
        body: `Your refund of ₹${refundReq.eligibleAmount} for booking ${booking.bookingReference} failed at the payment gateway. Our team can safely retry it.`,
        refundRequest: failedDoc
      });
    }
    return failedDoc;
  }

  return refundReq;
};

module.exports = {
  computeRefundEligibility,
  submitCustomerRefundRequest,
  getCustomerBookingRefund,
  getCustomerRefundRequests,
  getAdminRefundRequests,
  getAdminRefundRequestById,
  approveAndInitiateRefund,
  rejectRefundRequest,
  handleRefundWebhookUpdate
};
