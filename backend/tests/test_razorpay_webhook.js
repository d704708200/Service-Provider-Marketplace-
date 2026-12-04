const assert = require('assert');
const crypto = require('crypto');
const http = require('http');

const app = require('../src/app');
const Booking = require('../src/models/Booking');
const Provider = require('../src/models/Provider');
const ProviderWallet = require('../src/models/ProviderWallet');
const WalletTransaction = require('../src/models/WalletTransaction');
const WebhookEvent = require('../src/models/WebhookEvent');
const RefundRequest = require('../src/models/RefundRequest');
const walletService = require('../src/services/walletService');
const notificationService = require('../src/services/notificationService');

const WEBHOOK_SECRET = 'test_webhook_secret_12345';

const signPayload = (rawBody, secret = WEBHOOK_SECRET) =>
  crypto.createHmac('sha256', secret).update(rawBody).digest('hex');

const postRaw = (port, path, rawBody, headers = {}) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(rawBody),
          ...headers
        }
      },
      (res) => {
        let data = '';
        res.on('data', (chunk) => {
          data += chunk;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(data) });
          } catch {
            resolve({ status: res.statusCode, body: data });
          }
        });
      }
    );
    req.on('error', reject);
    req.write(rawBody);
    req.end();
  });

const runTests = async () => {
  // In-memory stores for isolated HTTP testing without touching any DB
  const webhookStore = new Map();
  let nextId = 1;

  WebhookEvent.findOne = async ({ provider, eventId }) => {
    return webhookStore.get(`${provider}:${eventId}`) || null;
  };
  WebhookEvent.create = async (doc) => {
    const key = `${doc.provider}:${doc.eventId}`;
    if (webhookStore.has(key)) {
      const dupErr = new Error('Duplicate key');
      dupErr.code = 11000;
      throw dupErr;
    }
    const record = { _id: `evt_${nextId++}`, attempts: 1, ...doc };
    webhookStore.set(key, record);
    return record;
  };
  WebhookEvent.findByIdAndUpdate = async (id, update) => {
    for (const [k, v] of webhookStore.entries()) {
      if (v._id === id) {
        Object.assign(v, update.$set || {});
        webhookStore.set(k, v);
        return v;
      }
    }
    return null;
  };
  WebhookEvent.findOneAndUpdate = async (query, update) => {
    for (const [k, v] of webhookStore.entries()) {
      if (v._id === query._id && v.status === query.status) {
        Object.assign(v, update.$set || {});
        if (update.$inc?.attempts) v.attempts += update.$inc.attempts;
        webhookStore.set(k, v);
        return v;
      }
    }
    return null;
  };

  let bookingDoc = null;
  let walletDoc = null;
  let settleCalls = [];
  let notifyCalls = [];

  Booking.findById = async (id) => (bookingDoc && bookingDoc._id === id ? bookingDoc : null);
  Booking.findOne = async (query) => {
    if (!bookingDoc) return null;
    if (query['paymentDetails.razorpayOrderId'] && bookingDoc.paymentDetails?.razorpayOrderId === query['paymentDetails.razorpayOrderId']) {
      return bookingDoc;
    }
    if (query['paymentDetails.razorpayPaymentId'] && bookingDoc.paymentDetails?.razorpayPaymentId === query['paymentDetails.razorpayPaymentId']) {
      return bookingDoc;
    }
    if (query['spareParts.paymentDetails.razorpayOrderId'] && bookingDoc.spareParts?.paymentDetails?.razorpayOrderId === query['spareParts.paymentDetails.razorpayOrderId']) {
      return bookingDoc;
    }
    if (query['spareParts.paymentDetails.razorpayPaymentId'] && bookingDoc.spareParts?.paymentDetails?.razorpayPaymentId === query['spareParts.paymentDetails.razorpayPaymentId']) {
      return bookingDoc;
    }
    return null;
  };

  ProviderWallet.findById = async (id) => (walletDoc && walletDoc._id === id ? walletDoc : null);
  ProviderWallet.findOne = async (query) => {
    if (!walletDoc) return null;
    if (query.provider && walletDoc.provider === query.provider) return walletDoc;
    if (query['activeCommissionOrder.orderId'] && walletDoc.activeCommissionOrder?.orderId === query['activeCommissionOrder.orderId']) {
      return walletDoc;
    }
    return null;
  };
  ProviderWallet.findByIdAndUpdate = async (id, update) => {
    if (walletDoc && walletDoc._id === id && update.$set?.['activeCommissionOrder.status']) {
      walletDoc.activeCommissionOrder.status = update.$set['activeCommissionOrder.status'];
    }
    return walletDoc;
  };

  WalletTransaction.findOne = async () => null;
  RefundRequest.findOne = () => ({ sort: async () => null });
  Provider.findById = () => ({
    select: async () => ({ user: 'user_prov_1' })
  });
  notificationService.sendNotification = async (payload) => {
    notifyCalls.push(payload);
  };
  walletService.creditBookingEarnings = async () => {};
  walletService.verifyAndSettleCommissionPayment = async (providerId, payload) => {
    settleCalls.push({ providerId, payload });
    return { success: true, settled: true, alreadySettled: false };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Missing RAZORPAY_WEBHOOK_SECRET -> 503
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    const missingSecretRes = await postRaw(
      port,
      '/api/webhooks/razorpay',
      JSON.stringify({ event: 'payment.captured' }),
      { 'x-razorpay-signature': 'abc' }
    );
    assert.strictEqual(missingSecretRes.status, 503, 'Expected 503 when RAZORPAY_WEBHOOK_SECRET is unset');

    // Configure secret
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;

    // 2. Invalid signature -> 400
    const badSigRes = await postRaw(
      port,
      '/api/webhooks/razorpay',
      JSON.stringify({ event: 'payment.captured' }),
      { 'x-razorpay-signature': 'deadbeef' }
    );
    assert.strictEqual(badSigRes.status, 400, 'Expected 400 on invalid signature');

    // 3. Raw body sensitivity: pretty-printed JSON with extra whitespace must verify against exact raw bytes
    bookingDoc = {
      _id: 'booking_1',
      bookingReference: 'BK-001',
      provider: 'prov_1',
      status: 'in_progress',
      paymentStatus: 'pending',
      paymentMethod: 'online',
      pricing: { totalAmount: 500 },
      paymentDetails: { razorpayOrderId: 'order_cust_1' },
      save: async function () { return this; }
    };
    const prettyRawBody = '{\n  "event":   "payment.captured",\n  "payload": {\n    "payment": {\n      "entity": {\n        "id": "pay_cust_1",\n        "order_id": "order_cust_1",\n        "status": "captured",\n        "notes": { "bookingId": "booking_1" }\n      }\n    }\n  }\n}';
    const capturedRes = await postRaw(port, '/api/webhooks/razorpay', prettyRawBody, {
      'x-razorpay-signature': signPayload(prettyRawBody),
      'x-razorpay-event-id': 'evt_cust_capture_1'
    });
    assert.strictEqual(capturedRes.status, 200);
    assert.strictEqual(capturedRes.body.entityType, 'customer_booking');
    assert.strictEqual(capturedRes.body.settled, true);
    assert.strictEqual(bookingDoc.paymentStatus, 'paid');
    assert.strictEqual(bookingDoc.paymentDetails.razorpayPaymentId, 'pay_cust_1');
    assert.strictEqual(notifyCalls.length, 1);

    // 4. Duplicate event protection -> 200 duplicate=true, no second notification
    const dupRes = await postRaw(port, '/api/webhooks/razorpay', prettyRawBody, {
      'x-razorpay-signature': signPayload(prettyRawBody),
      'x-razorpay-event-id': 'evt_cust_capture_1'
    });
    assert.strictEqual(dupRes.status, 200);
    assert.strictEqual(dupRes.body.duplicate, true);
    assert.strictEqual(notifyCalls.length, 1);

    // 5. order.paid for Customer Spare Parts
    bookingDoc = {
      _id: 'booking_2',
      bookingReference: 'BK-002',
      provider: 'prov_1',
      status: 'in_progress',
      paymentStatus: 'paid',
      paymentMethod: 'online',
      spareParts: {
        status: 'approved',
        paymentStatus: 'pending',
        paymentMethod: 'online',
        paymentDetails: { razorpayOrderId: 'order_parts_1' }
      },
      save: async function () { return this; }
    };
    const partsRaw = JSON.stringify({
      event: 'order.paid',
      payload: {
        order: {
          entity: {
            id: 'order_parts_1',
            status: 'paid',
            notes: { bookingId: 'booking_2', paymentType: 'spare_parts' }
          }
        },
        payment: {
          entity: { id: 'pay_parts_1', order_id: 'order_parts_1', status: 'captured' }
        }
      }
    });
    const partsRes = await postRaw(port, '/api/webhooks/razorpay', partsRaw, {
      'x-razorpay-signature': signPayload(partsRaw),
      'x-razorpay-event-id': 'evt_parts_paid_1'
    });
    assert.strictEqual(partsRes.status, 200);
    assert.strictEqual(partsRes.body.entityType, 'customer_spare_parts');
    assert.strictEqual(bookingDoc.spareParts.paymentStatus, 'paid');
    assert.strictEqual(bookingDoc.spareParts.paymentDetails.razorpayPaymentId, 'pay_parts_1');

    // 6. payment.captured for Provider Commission
    walletDoc = {
      _id: 'wallet_1',
      provider: 'prov_1',
      commissionDue: 250,
      activeCommissionOrder: { orderId: 'order_comm_1', status: 'pending' }
    };
    const commRaw = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_comm_1',
            order_id: 'order_comm_1',
            status: 'captured',
            notes: {
              purpose: 'COMMISSION_PAYMENT',
              providerId: 'prov_1',
              walletId: 'wallet_1'
            }
          }
        }
      }
    });
    const commRes = await postRaw(port, '/api/webhooks/razorpay', commRaw, {
      'x-razorpay-signature': signPayload(commRaw),
      'x-razorpay-event-id': 'evt_comm_capture_1'
    });
    assert.strictEqual(commRes.status, 200);
    assert.strictEqual(commRes.body.entityType, 'provider_commission');
    assert.strictEqual(commRes.body.settled, true);
    assert.strictEqual(settleCalls.length, 1);
    assert.strictEqual(settleCalls[0].providerId, 'prov_1');
    assert.strictEqual(settleCalls[0].payload.razorpayOrderId, 'order_comm_1');
    assert.strictEqual(settleCalls[0].payload.razorpayPaymentId, 'pay_comm_1');
    assert.strictEqual(settleCalls[0].payload.razorpaySignature, 'auto_resolved_capture');

    // 7. payment.failed for Provider Commission & Customer Booking
    const commFailRaw = JSON.stringify({
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_comm_fail',
            order_id: 'order_comm_1',
            status: 'failed',
            error_description: 'Insufficient funds',
            notes: { purpose: 'COMMISSION_PAYMENT', providerId: 'prov_1' }
          }
        }
      }
    });
    const commFailRes = await postRaw(port, '/api/webhooks/razorpay', commFailRaw, {
      'x-razorpay-signature': signPayload(commFailRaw),
      'x-razorpay-event-id': 'evt_comm_fail_1'
    });
    assert.strictEqual(commFailRes.status, 200);
    assert.strictEqual(walletDoc.activeCommissionOrder.status, 'failed');

    // 8. refund.processed for Customer Booking
    bookingDoc = {
      _id: 'booking_3',
      paymentStatus: 'paid',
      paymentMethod: 'online',
      paymentDetails: { razorpayOrderId: 'order_ref_1', razorpayPaymentId: 'pay_ref_1' },
      save: async function () { return this; }
    };
    const refundRaw = JSON.stringify({
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_1',
            payment_id: 'pay_ref_1',
            amount: 50000,
            status: 'processed'
          }
        }
      }
    });
    const refundRes = await postRaw(port, '/api/webhooks/razorpay', refundRaw, {
      'x-razorpay-signature': signPayload(refundRaw),
      'x-razorpay-event-id': 'evt_refund_1'
    });
    assert.strictEqual(refundRes.status, 200);
    assert.strictEqual(bookingDoc.paymentStatus, 'refunded');
    assert.strictEqual(bookingDoc.paymentDetails.refundId, 'rfnd_1');
    assert.strictEqual(bookingDoc.paymentDetails.refundAmount, 500);

    console.log('ALL RAZORPAY WEBHOOK TESTS PASSED (8/8 scenarios verified)');
  } finally {
    server.close();
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
