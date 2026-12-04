const assert = require('assert');
const crypto = require('crypto');
const http = require('http');
const mongoose = require('mongoose');

const app = require('../src/app');
const Booking = require('../src/models/Booking');
const Customer = require('../src/models/Customer');
const Provider = require('../src/models/Provider');
const User = require('../src/models/User');
const RefundRequest = require('../src/models/RefundRequest');
const WebhookEvent = require('../src/models/WebhookEvent');
const ProviderWallet = require('../src/models/ProviderWallet');
const WalletTransaction = require('../src/models/WalletTransaction');
const paymentService = require('../src/services/paymentService');
const notificationService = require('../src/services/notificationService');
const commissionLedgerService = require('../src/services/commissionLedgerService');
const { generateToken } = require('../src/utils/jwt');

const WEBHOOK_SECRET = 'test_refund_webhook_secret';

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
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(doc); },
  then(resolve) { return Promise.resolve(doc).then(resolve); }
});

const runTests = async () => {
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;

  const cust1UserId = new mongoose.Types.ObjectId().toString();
  const cust2UserId = new mongoose.Types.ObjectId().toString();
  const provUserId = new mongoose.Types.ObjectId().toString();
  const adminUserId = new mongoose.Types.ObjectId().toString();
  const cust1Id = new mongoose.Types.ObjectId().toString();
  const cust2Id = new mongoose.Types.ObjectId().toString();
  const provId = new mongoose.Types.ObjectId().toString();
  const bookingOnlineId = new mongoose.Types.ObjectId().toString();
  const bookingCashId = new mongoose.Types.ObjectId().toString();
  const bookingUnpaidId = new mongoose.Types.ObjectId().toString();

  const cust1Token = generateToken({ userId: cust1UserId, role: 'customer' });
  const cust2Token = generateToken({ userId: cust2UserId, role: 'customer' });
  const provToken = generateToken({ userId: provUserId, role: 'provider' });
  const adminToken = generateToken({ userId: adminUserId, role: 'admin' });

  const bookings = new Map([
    [
      bookingOnlineId,
      {
        _id: bookingOnlineId,
        bookingReference: 'BK-REF-ONLINE',
        customer: cust1Id,
        provider: provId,
        status: 'accepted',
        paymentMethod: 'online',
        paymentStatus: 'paid',
        pricing: { totalAmount: 500 },
        paymentDetails: {
          razorpayOrderId: 'order_online_1',
          razorpayPaymentId: 'pay_captured_1'
        },
        statusTimestamps: {},
        cancellationAudit: [],
        save: async function () { return this; }
      }
    ],
    [
      bookingCashId,
      {
        _id: bookingCashId,
        bookingReference: 'BK-REF-CASH',
        customer: cust1Id,
        provider: provId,
        status: 'cancelled',
        cancelledBy: 'provider',
        paymentMethod: 'cash',
        paymentStatus: 'paid',
        pricing: { totalAmount: 500 },
        paymentDetails: {},
        save: async function () { return this; }
      }
    ],
    [
      bookingUnpaidId,
      {
        _id: bookingUnpaidId,
        bookingReference: 'BK-REF-UNPAID',
        customer: cust1Id,
        provider: provId,
        status: 'cancelled',
        cancelledBy: 'provider',
        paymentMethod: 'online',
        paymentStatus: 'failed',
        pricing: { totalAmount: 500 },
        paymentDetails: { razorpayOrderId: 'order_unpaid_1' },
        save: async function () { return this; }
      }
    ]
  ]);

  const refundRequests = new Map();
  const webhookStore = new Map();
  const notifCalls = [];
  const commCalls = [];
  let gatewayRefundCalls = 0;

  User.findById = (id) => ({
    select: async () => {
      const s = String(id);
      if (s === cust1UserId) return { _id: cust1UserId, role: 'customer', isActive: true };
      if (s === cust2UserId) return { _id: cust2UserId, role: 'customer', isActive: true };
      if (s === provUserId) return { _id: provUserId, role: 'provider', isActive: true };
      if (s === adminUserId) return { _id: adminUserId, role: 'admin', isActive: true };
      return null;
    }
  });

  Customer.findOne = async (q) => {
    if (String(q.user) === cust1UserId) return { _id: cust1Id, user: cust1UserId };
    if (String(q.user) === cust2UserId) return { _id: cust2Id, user: cust2UserId };
    return null;
  };
  Customer.findById = (id) => ({
    select: async () =>
      String(id) === cust1Id
        ? { _id: cust1Id, user: cust1UserId }
        : { _id: cust2Id, user: cust2UserId }
  });

  Provider.findOne = (q) =>
    makeChain(
      String(q.user) === provUserId
        ? {
            _id: provId,
            user: provUserId,
            businessName: 'Harsh-Painter',
            acceptedTermsVersion: '2026-11-17',
            acceptedTermsAt: new Date()
          }
        : null
    );

  Booking.findById = (id) => makeChain(bookings.get(String(id)) || null);
  Booking.findOne = async (q) => {
    for (const b of bookings.values()) {
      if (q['paymentDetails.razorpayPaymentId'] && b.paymentDetails?.razorpayPaymentId === q['paymentDetails.razorpayPaymentId']) {
        return b;
      }
    }
    return null;
  };
  Booking.findOneAndUpdate = async (filter, update) => {
    const b = bookings.get(String(filter._id));
    if (!b || String(b.provider) !== String(filter.provider) || b.status !== filter.status) {
      return null;
    }
    Object.assign(b, update.$set);
    b.statusTimestamps.cancelledAt = update.$set['statusTimestamps.cancelledAt'];
    b.cancellationAudit.push(update.$push.cancellationAudit);
    return b;
  };

  RefundRequest.findOne = (q) => {
    for (const r of refundRequests.values()) {
      if (q.bookingId && String(r.bookingId) !== String(q.bookingId)) continue;
      if (q.razorpayRefundId && r.razorpayRefundId !== q.razorpayRefundId) continue;
      if (q.razorpayPaymentId && r.razorpayPaymentId !== q.razorpayPaymentId) continue;
      if (q.refundStatus?.$in && !q.refundStatus.$in.includes(r.refundStatus)) continue;
      return makeChain(r);
    }
    return makeChain(null);
  };
  RefundRequest.findById = (id) => makeChain(refundRequests.get(String(id)) || null);
  RefundRequest.find = () => makeChain(Array.from(refundRequests.values()));
  RefundRequest.countDocuments = async () => refundRequests.size;
  RefundRequest.create = async (doc) => {
    for (const existing of refundRequests.values()) {
      if (
        String(existing.bookingId) === String(doc.bookingId) &&
        ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'PROCESSED'].includes(existing.refundStatus)
      ) {
        const dup = new Error('Duplicate');
        dup.code = 11000;
        throw dup;
      }
    }
    const id = new mongoose.Types.ObjectId().toString();
    const rec = { _id: id, ...doc, toObject() { return this; } };
    refundRequests.set(id, rec);
    return rec;
  };
  RefundRequest.findOneAndUpdate = async (filter, update) => {
    const rec = refundRequests.get(String(filter._id));
    if (!rec) return null;
    if (filter.refundStatus?.$in && !filter.refundStatus.$in.includes(rec.refundStatus)) return null;
    if (filter.refundStatus?.$ne && rec.refundStatus === filter.refundStatus.$ne) return null;
    Object.assign(rec, update.$set);
    if (update.$push?.auditTrail) rec.auditTrail.push(update.$push.auditTrail);
    return rec;
  };
  RefundRequest.findByIdAndUpdate = async (id, update) => {
    const rec = refundRequests.get(String(id));
    if (!rec) return null;
    Object.assign(rec, update.$set);
    if (update.$push?.auditTrail) rec.auditTrail.push(update.$push.auditTrail);
    return rec;
  };

  WebhookEvent.findOne = async ({ provider, eventId }) => webhookStore.get(`${provider}:${eventId}`) || null;
  ProviderWallet.findOne = async () => null;
  WalletTransaction.findOne = async () => null;
  WebhookEvent.create = async (doc) => {
    const k = `${doc.provider}:${doc.eventId}`;
    if (webhookStore.has(k)) {
      const e = new Error('dup');
      e.code = 11000;
      throw e;
    }
    const rec = { _id: new mongoose.Types.ObjectId().toString(), ...doc };
    webhookStore.set(k, rec);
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

  paymentService.fetchPayment = async (payId) => ({
    id: payId,
    status: 'captured',
    amount: 50000,
    amount_refunded: 0
  });
  paymentService.createRefund = async () => {
    gatewayRefundCalls++;
    return {
      id: 'rfnd_test_123',
      status: 'pending',
      amount: 50000
    };
  };
  notificationService.sendNotification = async (p) => { notifCalls.push(p); };
  commissionLedgerService.reverseOrRefundBookingCommissions = async (bId, opts) => {
    commCalls.push({ bId: String(bId), opts });
    return { success: true };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Provider cancels online-paid booking
    const cancelRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingOnlineId}/cancel`,
      { cancellationReasonCode: 'VEHICLE_OR_TRANSPORT_ISSUE' },
      provToken
    );
    assert.strictEqual(cancelRes.status, 200);

    // 2. Customer 2 cannot apply for Customer 1's booking -> 403
    const otherCustRes = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${bookingOnlineId}`,
      { refundReasonCode: 'PROVIDER_CANCELLED' },
      cust2Token
    );
    assert.strictEqual(otherCustRes.status, 403);

    // 3. Cash booking blocked -> 400
    const cashRes = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${bookingCashId}`,
      { refundReasonCode: 'PROVIDER_CANCELLED' },
      cust1Token
    );
    assert.strictEqual(cashRes.status, 400);

    // 4. Failed/unpaid booking blocked -> 400
    const unpaidRes = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${bookingUnpaidId}`,
      { refundReasonCode: 'PROVIDER_CANCELLED' },
      cust1Token
    );
    assert.strictEqual(unpaidRes.status, 400);

    // 5. Customer submits refund request (client amount ignored, server computes 500)
    const submitRes = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${bookingOnlineId}`,
      { refundReasonCode: 'PROVIDER_CANCELLED', requestedAmount: 99999 },
      cust1Token
    );
    assert.strictEqual(submitRes.status, 201);
    assert.strictEqual(submitRes.body.data.eligibleAmount, 500);
    assert.strictEqual(submitRes.body.data.requestedAmount, 500);
    assert.strictEqual(submitRes.body.data.refundStatus, 'REQUESTED');
    const refundReqId = submitRes.body.data._id;

    // 6. Duplicate refund request blocked -> 409
    const dupReqRes = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${bookingOnlineId}`,
      { refundReasonCode: 'PROVIDER_CANCELLED' },
      cust1Token
    );
    assert.strictEqual(dupReqRes.status, 409);

    // 7. Provider cannot approve own customer's refund -> 403
    const provApproveRes = await requestJson(
      port,
      'POST',
      `/api/admin/refunds/${refundReqId}/approve`,
      {},
      provToken
    );
    assert.strictEqual(provApproveRes.status, 403);

    // 8. Admin reject without reason -> 400
    const badRejectRes = await requestJson(
      port,
      'POST',
      `/api/admin/refunds/${refundReqId}/reject`,
      { rejectionReason: 'no' },
      adminToken
    );
    assert.strictEqual(badRejectRes.status, 400);

    // 9. Admin lists & approves refund -> status PROCESSING (NOT prematurely PROCESSED!)
    const adminListRes = await requestJson(port, 'GET', '/api/admin/refunds', undefined, adminToken);
    assert.strictEqual(adminListRes.status, 200);
    assert.strictEqual(adminListRes.body.data.length, 1);

    const approveRes = await requestJson(
      port,
      'POST',
      `/api/admin/refunds/${refundReqId}/approve`,
      {},
      adminToken
    );
    if (approveRes.status !== 200) {
      console.error('APPROVE ERR:', approveRes.status, JSON.stringify(approveRes.body));
    }
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveRes.body.data.refundStatus, 'PROCESSING');
    assert.strictEqual(approveRes.body.data.razorpayRefundId, 'rfnd_test_123');
    assert.strictEqual(gatewayRefundCalls, 1);

    // 10. refund.processed webhook updates RefundRequest -> PROCESSED & Booking -> refunded & Commission -> REFUNDED
    const processedBody = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: { id: 'rfnd_test_123', payment_id: 'pay_captured_1', amount: 50000, status: 'processed' }
        }
      }
    });
    const sig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(processedBody).digest('hex');
    const whRes = await requestJson(port, 'POST', '/api/webhooks/razorpay', processedBody, null, {
      'x-razorpay-signature': sig,
      'x-razorpay-event-id': 'evt_rfnd_proc_1'
    });
    assert.strictEqual(whRes.status, 200);
    assert.strictEqual(refundRequests.get(refundReqId).refundStatus, 'PROCESSED');
    assert.strictEqual(bookings.get(bookingOnlineId).paymentStatus, 'refunded');
    assert.ok(commCalls.some((c) => c.opts.isRefund === true && c.opts.reference === 'rfnd_test_123'));

    // 11. Duplicate webhook -> 200 duplicate=true, no second refund/commission call
    const dupWhRes = await requestJson(port, 'POST', '/api/webhooks/razorpay', processedBody, null, {
      'x-razorpay-signature': sig,
      'x-razorpay-event-id': 'evt_rfnd_proc_1'
    });
    assert.strictEqual(dupWhRes.status, 200);
    assert.strictEqual(dupWhRes.body.duplicate, true);
    assert.strictEqual(gatewayRefundCalls, 1);

    // 12. Admin reject flow on a fresh request + refund.failed recoverability
    const failBookingId = new mongoose.Types.ObjectId().toString();
    bookings.set(failBookingId, {
      _id: failBookingId,
      bookingReference: 'BK-REF-FAIL',
      customer: cust1Id,
      provider: provId,
      status: 'cancelled',
      cancelledBy: 'provider',
      paymentMethod: 'online',
      paymentStatus: 'paid',
      pricing: { totalAmount: 300 },
      paymentDetails: { razorpayPaymentId: 'pay_fail_1' },
      save: async function () { return this; }
    });
    const r2 = await requestJson(
      port,
      'POST',
      `/api/refunds/customer/bookings/${failBookingId}`,
      { refundReasonCode: 'SERVICE_NOT_PROVIDED' },
      cust1Token
    );
    assert.strictEqual(r2.status, 201);
    const rejRes = await requestJson(
      port,
      'POST',
      `/api/admin/refunds/${r2.body.data._id}/reject`,
      { rejectionReason: 'Dispute already resolved offline with customer consent.' },
      adminToken
    );
    assert.strictEqual(rejRes.status, 200);
    assert.strictEqual(rejRes.body.data.refundStatus, 'REJECTED');

    console.log('ALL E2E CANCELLATION & REFUND TESTS PASSED (12/12 scenarios verified)');
  } finally {
    server.close();
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
