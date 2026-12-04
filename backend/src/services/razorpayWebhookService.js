const crypto = require('crypto');
const Booking = require('../models/Booking');
const Provider = require('../models/Provider');
const ProviderWallet = require('../models/ProviderWallet');
const WalletTransaction = require('../models/WalletTransaction');
const WebhookEvent = require('../models/WebhookEvent');
const paymentService = require('./paymentService');
const walletService = require('./walletService');
const notificationService = require('./notificationService');

const createHttpError = (message, statusCode) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Extracts normalized Razorpay entities, IDs, and notes from a webhook payload.
 */
const extractWebhookContext = (payload = {}) => {
  const event = typeof payload.event === 'string' ? payload.event.trim() : '';
  const paymentEntity = payload.payload?.payment?.entity || null;
  const orderEntity = payload.payload?.order?.entity || null;
  const refundEntity = payload.payload?.refund?.entity || null;

  const orderId =
    paymentEntity?.order_id ||
    orderEntity?.id ||
    null;
  const paymentId =
    paymentEntity?.id ||
    refundEntity?.payment_id ||
    null;
  const refundId = refundEntity?.id || null;

  const notes = {
    ...(orderEntity?.notes && typeof orderEntity.notes === 'object' ? orderEntity.notes : {}),
    ...(paymentEntity?.notes && typeof paymentEntity.notes === 'object' ? paymentEntity.notes : {}),
    ...(refundEntity?.notes && typeof refundEntity.notes === 'object' ? refundEntity.notes : {})
  };

  return {
    event,
    orderId: orderId ? String(orderId).trim() : null,
    paymentId: paymentId ? String(paymentId).trim() : null,
    refundId: refundId ? String(refundId).trim() : null,
    notes,
    paymentEntity,
    orderEntity,
    refundEntity
  };
};

/**
 * Derives a stable event ID for idempotency.
 * Prefers Razorpay's x-razorpay-event-id header and falls back to a deterministic hash.
 */
const deriveEventId = (headers = {}, context = {}, rawBody = '') => {
  const headerId =
    headers['x-razorpay-event-id'] ||
    headers['X-Razorpay-Event-Id'] ||
    null;

  if (headerId && String(headerId).trim()) {
    return String(headerId).trim();
  }

  const fingerprint = [
    context.event || 'unknown',
    context.orderId || '',
    context.paymentId || '',
    context.refundId || ''
  ].join(':');

  const seed = fingerprint !== 'unknown:::' ? fingerprint : rawBody;
  return `derived_${crypto.createHash('sha256').update(seed).digest('hex')}`;
};

/**
 * Acquires an atomic idempotency lock in WebhookEvent for a verified event.
 */
const acquireEventLock = async ({ eventId, context }) => {
  const existing = await WebhookEvent.findOne({ provider: 'razorpay', eventId });

  if (existing) {
    if (existing.status === 'processed' || existing.status === 'ignored') {
      return { duplicate: true, record: existing };
    }
    if (existing.status === 'processing') {
      return { duplicate: true, inProgress: true, record: existing };
    }

    const retried = await WebhookEvent.findOneAndUpdate(
      { _id: existing._id, status: 'failed' },
      {
        $set: { status: 'processing', lastError: null },
        $inc: { attempts: 1 }
      },
      { new: true }
    );
    if (!retried) {
      return { duplicate: true, inProgress: true, record: existing };
    }
    return { duplicate: false, record: retried };
  }

  try {
    const created = await WebhookEvent.create({
      provider: 'razorpay',
      eventId,
      event: context.event || 'unknown',
      orderId: context.orderId,
      paymentId: context.paymentId,
      refundId: context.refundId,
      status: 'processing'
    });
    return { duplicate: false, record: created };
  } catch (err) {
    if (err && err.code === 11000) {
      const concurrent = await WebhookEvent.findOne({ provider: 'razorpay', eventId });
      return { duplicate: true, inProgress: concurrent?.status === 'processing', record: concurrent };
    }
    throw err;
  }
};

/**
 * Resolves whether a Razorpay webhook belongs to a Provider commission payment,
 * a Customer spare-parts payment, or a Customer booking payment.
 */
const resolveTarget = async (context) => {
  const { orderId, paymentId, notes } = context;

  // 1. Provider commission payment
  if (notes.purpose === 'COMMISSION_PAYMENT') {
    let wallet = null;
    if (notes.walletId) {
      wallet = await ProviderWallet.findById(notes.walletId);
    }
    if (!wallet && notes.providerId) {
      wallet = await ProviderWallet.findOne({ provider: notes.providerId });
    }
    if (!wallet && orderId) {
      wallet = await ProviderWallet.findOne({ 'activeCommissionOrder.orderId': orderId });
    }
    return { entityType: 'provider_commission', wallet, booking: null };
  }

  if (orderId) {
    const walletByOrder = await ProviderWallet.findOne({ 'activeCommissionOrder.orderId': orderId });
    if (walletByOrder) {
      return { entityType: 'provider_commission', wallet: walletByOrder, booking: null };
    }
  }

  if (orderId || paymentId) {
    const txnConditions = [];
    if (paymentId) txnConditions.push({ 'metadata.razorpayPaymentId': paymentId });
    if (orderId) txnConditions.push({ 'metadata.razorpayOrderId': orderId });
    const existingTxn = await WalletTransaction.findOne({
      type: 'COMMISSION_PAYMENT',
      $or: txnConditions
    });
    if (existingTxn) {
      const wallet = await ProviderWallet.findById(existingTxn.wallet);
      return { entityType: 'provider_commission', wallet, booking: null };
    }
  }

  // 2. Customer spare parts payment
  if (notes.paymentType === 'spare_parts') {
    let booking = null;
    if (notes.bookingId) {
      booking = await Booking.findById(notes.bookingId);
    }
    if (!booking && orderId) {
      booking = await Booking.findOne({ 'spareParts.paymentDetails.razorpayOrderId': orderId });
    }
    if (!booking && paymentId) {
      booking = await Booking.findOne({ 'spareParts.paymentDetails.razorpayPaymentId': paymentId });
    }
    if (booking) {
      return { entityType: 'customer_spare_parts', booking, wallet: null };
    }
  }

  if (orderId) {
    const spareBooking = await Booking.findOne({ 'spareParts.paymentDetails.razorpayOrderId': orderId });
    if (spareBooking) {
      return { entityType: 'customer_spare_parts', booking: spareBooking, wallet: null };
    }
  }

  if (paymentId) {
    const spareBooking = await Booking.findOne({ 'spareParts.paymentDetails.razorpayPaymentId': paymentId });
    if (spareBooking) {
      return { entityType: 'customer_spare_parts', booking: spareBooking, wallet: null };
    }
  }

  // 3. Customer booking payment
  if (notes.bookingId) {
    const booking = await Booking.findById(notes.bookingId);
    if (booking) {
      return { entityType: 'customer_booking', booking, wallet: null };
    }
  }

  if (orderId) {
    const booking = await Booking.findOne({ 'paymentDetails.razorpayOrderId': orderId });
    if (booking) {
      return { entityType: 'customer_booking', booking, wallet: null };
    }
  }

  if (paymentId) {
    const booking = await Booking.findOne({ 'paymentDetails.razorpayPaymentId': paymentId });
    if (booking) {
      return { entityType: 'customer_booking', booking, wallet: null };
    }
  }

  return { entityType: 'unknown', booking: null, wallet: null };
};

const creditCompletedBookingIfEligible = async (booking) => {
  if (booking.status === 'completed' && booking.paymentStatus === 'paid') {
    try {
      await walletService.creditBookingEarnings(booking._id);
    } catch (walletErr) {
      console.error('[WEBHOOK_WALLET_CREDIT_ERROR]', walletErr.message);
    }
  }
};

const settleCustomerBookingPayment = async (booking, { orderId, paymentId }) => {
  if (
    booking.paymentDetails?.cashConfirmedByProvider ||
    (booking.paymentStatus === 'paid' && booking.paymentMethod === 'cash')
  ) {
    return {
      status: 'ignored',
      reason: 'cash_already_confirmed',
      bookingId: booking._id.toString()
    };
  }

  if (booking.paymentStatus === 'paid') {
    return {
      status: 'processed',
      alreadyPaid: true,
      bookingId: booking._id.toString()
    };
  }

  booking.paymentStatus = 'paid';
  booking.paymentMethod = 'online';
  booking.postServicePaymentChoice = 'online';
  if (!booking.paymentDetails) booking.paymentDetails = {};
  if (orderId) booking.paymentDetails.razorpayOrderId = orderId;
  if (paymentId) booking.paymentDetails.razorpayPaymentId = paymentId;
  booking.paymentDetails.paidAt = booking.paymentDetails.paidAt || new Date();
  booking.paymentDetails.failureReason = null;

  if (booking.spareParts && booking.spareParts.status === 'approved') {
    booking.spareParts.paymentStatus = 'paid';
    booking.spareParts.paymentMethod = 'online';
    if (!booking.spareParts.paymentDetails) booking.spareParts.paymentDetails = {};
    if (orderId) booking.spareParts.paymentDetails.razorpayOrderId = orderId;
    if (paymentId) booking.spareParts.paymentDetails.razorpayPaymentId = paymentId;
    booking.spareParts.paymentDetails.paidAt = booking.spareParts.paymentDetails.paidAt || new Date();
    booking.spareParts.paymentDetails.failureReason = null;
  }

  await booking.save();

  try {
    const provDoc = await Provider.findById(booking.provider).select('user');
    if (provDoc?.user) {
      await notificationService.sendNotification({
        recipientIds: [provDoc.user],
        title: `Payment Received Online: ${booking.bookingReference}`,
        body: `Customer paid ₹${booking.pricing?.totalAmount || 0} online via Razorpay. Your net earnings have been credited to your wallet.`,
        type: 'booking',
        data: {
          bookingId: booking._id.toString(),
          bookingReference: booking.bookingReference,
          paymentStatus: 'paid',
          paymentMethod: 'online',
          paymentId: paymentId || ''
        },
        bookingId: booking._id,
        idempotencyKey: `booking_paid_online_${booking._id}`
      });
    }
  } catch (notifErr) {
    console.warn('[WEBHOOK_BOOKING_NOTIF_WARN]', notifErr.message);
  }

  await creditCompletedBookingIfEligible(booking);

  return {
    status: 'processed',
    settled: true,
    bookingId: booking._id.toString()
  };
};

const settleCustomerSparePartsPayment = async (booking, { orderId, paymentId }) => {
  if (!booking.spareParts) {
    return { status: 'ignored', reason: 'no_spare_parts', bookingId: booking._id.toString() };
  }

  if (booking.spareParts.paymentStatus === 'paid') {
    return {
      status: 'processed',
      alreadyPaid: true,
      bookingId: booking._id.toString()
    };
  }

  booking.spareParts.paymentStatus = 'paid';
  booking.spareParts.paymentMethod = 'online';
  if (!booking.spareParts.paymentDetails) booking.spareParts.paymentDetails = {};
  if (orderId) booking.spareParts.paymentDetails.razorpayOrderId = orderId;
  if (paymentId) booking.spareParts.paymentDetails.razorpayPaymentId = paymentId;
  booking.spareParts.paymentDetails.paidAt = booking.spareParts.paymentDetails.paidAt || new Date();
  booking.spareParts.paymentDetails.failureReason = null;

  if (booking.paymentStatus !== 'paid' && booking.paymentMethod === 'online') {
    booking.paymentStatus = 'paid';
    if (!booking.paymentDetails) booking.paymentDetails = {};
    booking.paymentDetails.paidAt = booking.paymentDetails.paidAt || new Date();
  }

  await booking.save();
  await creditCompletedBookingIfEligible(booking);

  return {
    status: 'processed',
    settled: true,
    bookingId: booking._id.toString()
  };
};

const settleProviderCommissionPayment = async (wallet, { orderId, paymentId }) => {
  let resolvedPaymentId = paymentId;
  if (!resolvedPaymentId && orderId) {
    try {
      const paymentsList = await paymentService.fetchOrderPayments(orderId);
      const captured = (paymentsList?.items || []).find((p) => p.status === 'captured');
      if (captured?.id) {
        resolvedPaymentId = captured.id;
      }
    } catch (fetchErr) {
      console.warn('[WEBHOOK_COMMISSION_FETCH_PAYMENTS_WARN]', fetchErr.message);
    }
  }

  if (!orderId || !resolvedPaymentId) {
    return {
      status: 'ignored',
      reason: 'missing_order_or_payment_id',
      walletId: wallet._id.toString()
    };
  }

  const settlement = await walletService.verifyAndSettleCommissionPayment(wallet.provider, {
    razorpayOrderId: orderId,
    razorpayPaymentId: resolvedPaymentId,
    razorpaySignature: 'auto_resolved_capture'
  });

  return {
    status: 'processed',
    settled: Boolean(settlement.settled || settlement.alreadySettled || settlement.success),
    alreadySettled: Boolean(settlement.alreadySettled),
    walletId: wallet._id.toString()
  };
};

const handleCapturedOrPaidEvent = async (context, target) => {
  const { event, orderId, paymentId, paymentEntity, orderEntity } = context;

  if (event === 'payment.captured' && paymentEntity?.status && paymentEntity.status !== 'captured') {
    return { status: 'ignored', reason: `payment_status_${paymentEntity.status}` };
  }

  if (event === 'order.paid' && orderEntity?.status && orderEntity.status !== 'paid') {
    return { status: 'ignored', reason: `order_status_${orderEntity.status}` };
  }

  if (target.entityType === 'provider_commission' && target.wallet) {
    return settleProviderCommissionPayment(target.wallet, { orderId, paymentId });
  }

  if (target.entityType === 'customer_spare_parts' && target.booking) {
    return settleCustomerSparePartsPayment(target.booking, { orderId, paymentId });
  }

  if (target.entityType === 'customer_booking' && target.booking) {
    return settleCustomerBookingPayment(target.booking, { orderId, paymentId });
  }

  return { status: 'ignored', reason: 'target_not_found' };
};

const handlePaymentFailedEvent = async (context, target) => {
  const { orderId, paymentEntity } = context;
  const reason =
    paymentEntity?.error_description ||
    paymentEntity?.error_reason ||
    'Payment failed at Razorpay gateway';

  if (target.entityType === 'provider_commission' && target.wallet) {
    if (
      target.wallet.activeCommissionOrder?.orderId === orderId &&
      target.wallet.activeCommissionOrder?.status !== 'settled'
    ) {
      await ProviderWallet.findByIdAndUpdate(target.wallet._id, {
        $set: { 'activeCommissionOrder.status': 'failed' }
      });
    }
    return { status: 'processed', failedRecorded: true, walletId: target.wallet._id.toString() };
  }

  if (target.entityType === 'customer_spare_parts' && target.booking) {
    const booking = target.booking;
    if (booking.spareParts && booking.spareParts.paymentStatus !== 'paid') {
      if (!booking.spareParts.paymentDetails) booking.spareParts.paymentDetails = {};
      booking.spareParts.paymentDetails.failureReason = reason;
      booking.spareParts.paymentStatus = 'failed';
      await booking.save();
    }
    return { status: 'processed', failedRecorded: true, bookingId: booking._id.toString() };
  }

  if (target.entityType === 'customer_booking' && target.booking) {
    const booking = target.booking;
    if (booking.paymentStatus !== 'paid') {
      if (!booking.paymentDetails) booking.paymentDetails = {};
      booking.paymentDetails.failureReason = reason;
      booking.paymentStatus = 'failed';
      await booking.save();
    }
    return { status: 'processed', failedRecorded: true, bookingId: booking._id.toString() };
  }

  return { status: 'ignored', reason: 'target_not_found' };
};

const handleRefundEvent = async (context, target) => {
  const { event, refundEntity, refundId, paymentId } = context;
  const refundAmount = refundEntity?.amount ? Number(refundEntity.amount) / 100 : 0;

  if (!target.booking) {
    return { status: 'ignored', reason: 'refund_target_not_found' };
  }

  const booking = target.booking;
  const detailsTarget =
    target.entityType === 'customer_spare_parts'
      ? (booking.spareParts.paymentDetails = booking.spareParts.paymentDetails || {})
      : (booking.paymentDetails = booking.paymentDetails || {});

  if (refundId) detailsTarget.refundId = refundId;
  if (refundAmount > 0) detailsTarget.refundAmount = refundAmount;

  const failureReason =
    refundEntity?.error_description ||
    refundEntity?.error_reason ||
    'Refund failed at Razorpay gateway';

  if (event === 'refund.created') {
    detailsTarget.refundStatus = 'created';
  } else if (event === 'refund.processed') {
    detailsTarget.refundStatus = 'processed';
    detailsTarget.refundedAt = new Date();
    detailsTarget.refundFailureReason = null;
    if (target.entityType === 'customer_spare_parts') {
      booking.spareParts.paymentStatus = 'refunded';
    } else {
      booking.paymentStatus = 'refunded';
    }
  } else if (event === 'refund.failed') {
    detailsTarget.refundStatus = 'failed';
    detailsTarget.refundFailureReason = failureReason;
  }

  await booking.save();

  try {
    const refundService = require('./refundService');
    const updatedReq = await refundService.handleRefundWebhookUpdate({
      event,
      refundId,
      paymentId,
      refundAmountRupees: refundAmount > 0 ? refundAmount : undefined,
      failureReason
    });

    if (event === 'refund.processed' && !updatedReq) {
      const commissionLedgerService = require('./commissionLedgerService');
      await commissionLedgerService.reverseOrRefundBookingCommissions(booking._id, {
        isRefund: true,
        reference: refundId,
        role: 'admin',
        reason: 'Customer refund processed via Razorpay webhook'
      });
    }
  } catch (refundSyncErr) {
    console.warn('[WEBHOOK_REFUND_SYNC_WARN]', refundSyncErr.message);
  }

  return {
    status: 'processed',
    refundEvent: event,
    bookingId: booking._id.toString()
  };
};

/**
 * Verifies, deduplicates, and processes a Razorpay webhook request.
 */
const processRazorpayWebhook = async ({ rawBody, signature, headers = {} }) => {
  const webhookSecret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  if (!webhookSecret) {
    throw createHttpError('RAZORPAY_WEBHOOK_SECRET is not configured on the server.', 503);
  }

  const rawBodyString = Buffer.isBuffer(rawBody)
    ? rawBody.toString('utf8')
    : typeof rawBody === 'string'
      ? rawBody
      : '';

  if (!rawBodyString) {
    throw createHttpError('Empty Razorpay webhook payload.', 400);
  }

  const isSignatureValid = paymentService.verifyWebhookSignature(
    rawBodyString,
    signature,
    webhookSecret
  );
  if (!isSignatureValid) {
    throw createHttpError('Invalid Razorpay webhook signature.', 400);
  }

  let payload;
  try {
    payload = JSON.parse(rawBodyString);
  } catch (parseErr) {
    throw createHttpError('Malformed JSON in Razorpay webhook payload.', 400);
  }

  const context = extractWebhookContext(payload);
  const eventId = deriveEventId(headers, context, rawBodyString);
  const lock = await acquireEventLock({ eventId, context });

  if (lock.duplicate) {
    return {
      success: true,
      duplicate: true,
      inProgress: Boolean(lock.inProgress),
      eventId,
      event: context.event,
      status: lock.record?.status || 'processed'
    };
  }

  try {
    const target = await resolveTarget(context);
    let outcome;

    if (context.event === 'payment.captured' || context.event === 'order.paid') {
      outcome = await handleCapturedOrPaidEvent(context, target);
    } else if (context.event === 'payment.failed') {
      outcome = await handlePaymentFailedEvent(context, target);
    } else if (
      context.event === 'refund.created' ||
      context.event === 'refund.processed' ||
      context.event === 'refund.failed'
    ) {
      outcome = await handleRefundEvent(context, target);
    } else {
      outcome = { status: 'ignored', reason: `unhandled_event_${context.event || 'unknown'}` };
    }

    const finalStatus = outcome.status === 'ignored' ? 'ignored' : 'processed';
    await WebhookEvent.findByIdAndUpdate(lock.record._id, {
      $set: {
        entityType: target.entityType,
        status: finalStatus,
        result: outcome,
        processedAt: new Date()
      }
    });

    return {
      success: true,
      duplicate: false,
      eventId,
      event: context.event,
      entityType: target.entityType,
      ...outcome
    };
  } catch (err) {
    await WebhookEvent.findByIdAndUpdate(lock.record._id, {
      $set: {
        status: 'failed',
        lastError: err.message
      }
    });
    throw err;
  }
};

module.exports = {
  extractWebhookContext,
  deriveEventId,
  processRazorpayWebhook
};
