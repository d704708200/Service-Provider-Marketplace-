const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const mongoose = require('mongoose');

const app = require('../src/app');
const Booking = require('../src/models/Booking');
const Customer = require('../src/models/Customer');
const Provider = require('../src/models/Provider');
const User = require('../src/models/User');
const WebhookEvent = require('../src/models/WebhookEvent');
const ProviderWallet = require('../src/models/ProviderWallet');
const WalletTransaction = require('../src/models/WalletTransaction');
const paymentService = require('../src/services/paymentService');
const notificationService = require('../src/services/notificationService');
const { generateToken } = require('../src/utils/jwt');

const WEBHOOK_SECRET = 'test_retry_webhook_secret';
const RAZORPAY_KEY_SECRET = 'test_razorpay_secret_12345';

const requestJson = async (port, method, path, body, token, extraHeaders = {}) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders
    },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined
  });
  const raw = await res.text();
  try {
    return { status: res.status, body: JSON.parse(raw) };
  } catch {
    return { status: res.status, body: raw };
  }
};

const makeChain = (doc) => ({
  populate() { return this; },
  select() { return this; },
  lean() { return Promise.resolve(doc); },
  then(resolve) { return Promise.resolve(doc).then(resolve); }
});

const runTests = async () => {
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_KEY_ID = 'rzp_test_retry123456';
  process.env.RAZORPAY_KEY_SECRET = RAZORPAY_KEY_SECRET;

  const cust1UserId = new mongoose.Types.ObjectId().toString();
  const cust2UserId = new mongoose.Types.ObjectId().toString();
  const cust1Id = new mongoose.Types.ObjectId().toString();
  const cust2Id = new mongoose.Types.ObjectId().toString();
  const provId = new mongoose.Types.ObjectId().toString();
  const bookingId = new mongoose.Types.ObjectId().toString();

  const cust1Token = generateToken({ userId: cust1UserId, role: 'customer' });
  const cust2Token = generateToken({ userId: cust2UserId, role: 'customer' });

  let orderCounter = 1;
  let createOrderCalls = 0;
  let fetchOrderPaymentsResult = { items: [] };
  const webhookStore = new Map();

  let booking = {
    _id: bookingId,
    bookingReference: 'BK-20261204-K8L3',
    customer: cust1Id,
    provider: provId,
    service: { _id: new mongoose.Types.ObjectId().toString(), name: 'Full Home Painting', price: 500 },
    status: 'pending',
    paymentMethod: 'online',
    paymentStatus: 'failed',
    pricing: { totalAmount: 500 },
    paymentDetails: {
      razorpayOrderId: 'order_failed_initial',
      razorpayPaymentId: null,
      failureReason: 'Bank declined transaction',
      retryLockUntil: null,
      paymentAttempts: []
    },
    save: async function () { return this; }
  };

  User.findById = (id) => ({
    select: async () => {
      if (String(id) === cust1UserId) {
        return { _id: cust1UserId, role: 'customer', isActive: true, name: 'Test Customer', phone: '+919999999999', email: 'c1@example.com' };
      }
      if (String(id) === cust2UserId) {
        return { _id: cust2UserId, role: 'customer', isActive: true, name: 'Other Customer', phone: '+918888888888', email: 'c2@example.com' };
      }
      return null;
    }
  });

  Customer.findOne = async (q) => {
    if (String(q.user) === cust1UserId) return { _id: cust1Id, user: cust1UserId };
    if (String(q.user) === cust2UserId) return { _id: cust2Id, user: cust2UserId };
    return null;
  };
  Provider.findById = () => ({ select: async () => ({ _id: provId, user: new mongoose.Types.ObjectId().toString() }) });
  ProviderWallet.findOne = async () => null;
  WalletTransaction.findOne = async () => null;
  notificationService.sendNotification = async () => {};

  Booking.findById = (id) => makeChain(String(id) === bookingId ? booking : null);
  Booking.findOne = (q) => {
    if (q._id && String(q._id) === bookingId && (!q.customer || String(q.customer) === String(booking.customer))) {
      return makeChain(booking);
    }
    if (q['paymentDetails.razorpayOrderId'] && booking.paymentDetails?.razorpayOrderId === q['paymentDetails.razorpayOrderId']) {
      return makeChain(booking);
    }
    return makeChain(null);
  };
  Booking.findOneAndUpdate = async (filter, update) => {
    if (String(filter._id) !== bookingId) return null;
    const now = new Date();
    if (booking.paymentDetails.retryLockUntil && booking.paymentDetails.retryLockUntil > now) {
      return null;
    }
    if (update.$set?.['paymentDetails.retryLockUntil']) {
      booking.paymentDetails.retryLockUntil = update.$set['paymentDetails.retryLockUntil'];
    }
    return booking;
  };
  Booking.findByIdAndUpdate = async (id, update) => {
    if (String(id) !== bookingId) return null;
    const s = update.$set || {};
    if ('paymentDetails.razorpayOrderId' in s) booking.paymentDetails.razorpayOrderId = s['paymentDetails.razorpayOrderId'];
    if ('paymentDetails.razorpayPaymentId' in s) booking.paymentDetails.razorpayPaymentId = s['paymentDetails.razorpayPaymentId'];
    if ('paymentDetails.razorpaySignature' in s) booking.paymentDetails.razorpaySignature = s['paymentDetails.razorpaySignature'];
    if ('paymentDetails.failureReason' in s) booking.paymentDetails.failureReason = s['paymentDetails.failureReason'];
    if ('paymentDetails.retryLockUntil' in s) booking.paymentDetails.retryLockUntil = s['paymentDetails.retryLockUntil'];
    if ('paymentDetails.paymentAttempts' in s) booking.paymentDetails.paymentAttempts = s['paymentDetails.paymentAttempts'];
    return booking;
  };

  WebhookEvent.findOne = async ({ provider, eventId, orderId }) => {
    if (eventId) return webhookStore.get(`${provider}:${eventId}`) || null;
    for (const v of webhookStore.values()) {
      if (v.orderId === orderId && v.status === 'processed') return v;
    }
    return null;
  };
  WebhookEvent.create = async (doc) => {
    const rec = { _id: new mongoose.Types.ObjectId().toString(), ...doc };
    webhookStore.set(`${doc.provider}:${doc.eventId}`, rec);
    return rec;
  };
  WebhookEvent.findByIdAndUpdate = async (id, update) => {
    for (const [k, v] of webhookStore.entries()) {
      if (v._id === id) {
        Object.assign(v, update.$set);
        webhookStore.set(k, v);
        return v;
      }
    }
    return null;
  };

  paymentService.fetchOrderPayments = async () => fetchOrderPaymentsResult;
  paymentService.createOrder = async ({ amountInRupees }) => {
    createOrderCalls++;
    return {
      id: `order_retry_${orderCounter++}`,
      amount: Math.round(amountInRupees * 100),
      currency: 'INR'
    };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Another customer cannot retry this booking's payment -> 403
    const otherRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust2Token);
    assert.strictEqual(otherRes.status, 403);

    // 2. FAILED booking BK-20261204-K8L3 creates a fresh Razorpay order on same booking without duplicating booking
    const retryRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
    assert.strictEqual(retryRes.status, 200);
    assert.strictEqual(retryRes.body.data.bookingReference, 'BK-20261204-K8L3');
    assert.strictEqual(retryRes.body.data.orderId, 'order_retry_1');
    assert.notStrictEqual(retryRes.body.data.orderId, 'order_failed_initial');
    assert.strictEqual(retryRes.body.data.amount, 50000);
    assert.strictEqual(booking.paymentDetails.paymentAttempts.length, 2);
    assert.strictEqual(createOrderCalls, 1);

    // 3. Failed retry keeps paymentStatus = 'failed' and allows another retry
    const failRes = await requestJson(
      port,
      'POST',
      `/api/bookings/customer/${bookingId}/payment/failure`,
      { reason: 'UPI timeout' },
      cust1Token
    );
    assert.strictEqual(failRes.status, 200);
    assert.strictEqual(booking.paymentStatus, 'failed');

    // 4. Simultaneous duplicate retry request blocked (409) when retryLockUntil is active
    booking.paymentDetails.retryLockUntil = new Date(Date.now() + 10000);
    const lockRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
    assert.strictEqual(lockRes.status, 409);
    booking.paymentDetails.retryLockUntil = null;

    // 5. Authorized (uncertain) payment returns VERIFYING without creating a new charge
    fetchOrderPaymentsResult = { items: [{ id: 'pay_auth_1', status: 'authorized' }] };
    const authRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
    assert.strictEqual(authRes.status, 200);
    assert.strictEqual(authRes.body.data.reconciling, true);
    assert.strictEqual(authRes.body.data.status, 'VERIFYING');
    assert.strictEqual(createOrderCalls, 1);

    // 6. Already captured payment reconciles to PAID without creating a new charge
    fetchOrderPaymentsResult = { items: [{ id: 'pay_captured_reconciled', status: 'captured' }] };
    const recRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
    assert.strictEqual(recRes.status, 200);
    assert.strictEqual(recRes.body.data.reconciled, true);
    assert.strictEqual(recRes.body.data.alreadyPaid, true);
    assert.strictEqual(booking.paymentStatus, 'paid');
    assert.strictEqual(createOrderCalls, 1);

    // 7. Successful Razorpay signature verification updates paymentStatus = 'paid'
    booking.paymentStatus = 'failed';
    booking.paymentDetails.razorpayOrderId = 'order_retry_1';
    fetchOrderPaymentsResult = { items: [] };
    const payId = 'pay_success_verify_1';
    const sig = crypto
      .createHmac('sha256', RAZORPAY_KEY_SECRET)
      .update(`order_retry_1|${payId}`)
      .digest('hex');
    const verifyRes = await requestJson(
      port,
      'POST',
      `/api/bookings/customer/${bookingId}/payment/verify`,
      { razorpayOrderId: 'order_retry_1', razorpayPaymentId: payId, razorpaySignature: sig },
      cust1Token
    );
    assert.strictEqual(verifyRes.status, 200);
    assert.strictEqual(booking.paymentStatus, 'paid');

    // 8. PAID booking cannot retry -> 400
    const paidRetryRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
    assert.strictEqual(paidRetryRes.status, 400);

    // 9. Cancelled, in_progress, completed bookings cannot retry -> 400
    for (const badStatus of ['cancelled', 'in_progress', 'completed', 'rejected']) {
      booking.paymentStatus = 'failed';
      booking.status = badStatus;
      const badStatusRes = await requestJson(port, 'POST', `/api/bookings/customer/${bookingId}/payment/retry`, {}, cust1Token);
      assert.strictEqual(badStatusRes.status, 400, `Expected 400 for status=${badStatus}`);
    }

    // 10. Webhook payment.captured reconciles FAILED booking to PAID
    booking.status = 'pending';
    booking.paymentStatus = 'failed';
    booking.paymentDetails.razorpayOrderId = 'order_retry_wh';
    const whPayload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_wh_captured_1',
            order_id: 'order_retry_wh',
            status: 'captured',
            notes: { bookingId }
          }
        }
      }
    });
    const whSig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(whPayload).digest('hex');
    const whRes = await requestJson(port, 'POST', '/api/webhooks/razorpay', whPayload, null, {
      'x-razorpay-signature': whSig,
      'x-razorpay-event-id': 'evt_retry_wh_1'
    });
    assert.strictEqual(whRes.status, 200);
    assert.strictEqual(booking.paymentStatus, 'paid');

    console.log('ALL PAYMENT RETRY & RECONCILIATION TESTS PASSED (10/10 backend scenarios verified)');
  } finally {
    server.close();
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
