const assert = require('assert');
const http = require('http');
const mongoose = require('mongoose');

const app = require('../src/app');
const Booking = require('../src/models/Booking');
const Provider = require('../src/models/Provider');
const Customer = require('../src/models/Customer');
const User = require('../src/models/User');
const bookingService = require('../src/services/bookingService');
const notificationService = require('../src/services/notificationService');
const commissionLedgerService = require('../src/services/commissionLedgerService');
const { generateToken } = require('../src/utils/jwt');
const { PROVIDER_CANCELLATION_REASONS } = require('../src/constants/cancellationReasons');

const requestJson = async (port, method, path, body, token) => {
  const res = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const raw = await res.text();
  try {
    return { status: res.status, body: JSON.parse(raw) };
  } catch {
    return { status: res.status, body: raw };
  }
};

const makePopulatedChain = (doc) => ({
  populate() { return this; },
  select() { return this; },
  lean() { return Promise.resolve(doc); },
  then(resolve) { return Promise.resolve(doc).then(resolve); }
});

const runTests = async () => {
  const prov1UserId = new mongoose.Types.ObjectId().toString();
  const prov2UserId = new mongoose.Types.ObjectId().toString();
  const prov1Id = new mongoose.Types.ObjectId().toString();
  const prov2Id = new mongoose.Types.ObjectId().toString();
  const custUserId = new mongoose.Types.ObjectId().toString();
  const custId = new mongoose.Types.ObjectId().toString();
  const bookingId = new mongoose.Types.ObjectId().toString();

  const prov1Token = generateToken({ userId: prov1UserId, role: 'provider' });
  const prov2Token = generateToken({ userId: prov2UserId, role: 'provider' });

  let currentBooking = null;
  const notifCalls = [];
  const commReverseCalls = [];

  User.findById = (id) => ({
    select: async () => {
      if (String(id) === prov1UserId) {
        return { _id: prov1UserId, role: 'provider', isActive: true };
      }
      if (String(id) === prov2UserId) {
        return { _id: prov2UserId, role: 'provider', isActive: true };
      }
      return null;
    }
  });

  Provider.findOne = (query) => {
    const doc =
      String(query.user) === prov1UserId
        ? {
            _id: prov1Id,
            user: prov1UserId,
            businessName: 'Harsh-Painter',
            acceptedTermsVersion: '2026-11-17',
            acceptedTermsAt: new Date()
          }
        : String(query.user) === prov2UserId
        ? {
            _id: prov2Id,
            user: prov2UserId,
            businessName: 'Other Provider',
            acceptedTermsVersion: '2026-11-17',
            acceptedTermsAt: new Date()
          }
        : null;
    return makePopulatedChain(doc);
  };

  Customer.findById = () => ({
    select: async () => ({ _id: custId, user: custUserId })
  });

  Booking.findById = (id) => {
    if (String(id) !== bookingId) return makePopulatedChain(null);
    return makePopulatedChain(currentBooking);
  };

  Booking.findOneAndUpdate = async (filter, update) => {
    if (
      !currentBooking ||
      String(filter._id) !== bookingId ||
      String(filter.provider) !== String(currentBooking.provider) ||
      filter.status !== currentBooking.status
    ) {
      return null;
    }
    const setFields = update.$set || {};
    currentBooking = {
      ...currentBooking,
      status: setFields.status,
      cancelledBy: setFields.cancelledBy,
      cancelledByProvider: setFields.cancelledByProvider,
      cancellationActorRole: setFields.cancellationActorRole,
      cancellationReasonCode: setFields.cancellationReasonCode,
      cancellationReason: setFields.cancellationReason,
      cancellationAdditionalDetails: setFields.cancellationAdditionalDetails,
      cancelledAt: setFields.cancelledAt,
      statusTimestamps: {
        ...currentBooking.statusTimestamps,
        cancelledAt: setFields['statusTimestamps.cancelledAt']
      },
      cancellationAudit: [
        ...(currentBooking.cancellationAudit || []),
        update.$push.cancellationAudit
      ]
    };
    return currentBooking;
  };

  notificationService.sendNotification = async (payload) => {
    notifCalls.push(payload);
  };

  commissionLedgerService.reverseOrRefundBookingCommissions = async (bId, opts) => {
    commReverseCalls.push({ bId: String(bId), opts });
    return { success: true };
  };

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. Test all 13 predefined reasons + 14 (OTHER)
    for (const reasonObj of PROVIDER_CANCELLATION_REASONS) {
      currentBooking = {
        _id: bookingId,
        bookingReference: 'BK-CANCEL-TEST',
        provider: prov1Id,
        customer: custId,
        status: 'accepted',
        paymentStatus: 'pending',
        statusTimestamps: {},
        cancellationAudit: []
      };

      const res = await requestJson(
        port,
        'PATCH',
        `/api/bookings/provider/${bookingId}/cancel`,
        {
          cancellationReasonCode: reasonObj.code,
          cancellationReason: reasonObj.label,
          cancellationAdditionalDetails:
            reasonObj.code === 'OTHER'
              ? 'Customer asked to reschedule next week due to renovation.'
              : ''
        },
        prov1Token
      );

      if (res.status !== 200) {
        console.error('UNEXPECTED RESPONSE:', res.status, JSON.stringify(res.body));
      }
      assert.strictEqual(res.status, 200, `Expected 200 for ${reasonObj.code}, got ${res.status}`);
      assert.strictEqual(currentBooking.status, 'cancelled');
      assert.strictEqual(currentBooking.cancellationReasonCode, reasonObj.code);
      assert.strictEqual(currentBooking.cancellationReason, reasonObj.label);
      assert.strictEqual(currentBooking.cancellationActorRole, 'PROVIDER');
      assert.strictEqual(String(currentBooking.cancelledByProvider), prov1Id);
      assert.strictEqual(currentBooking.cancellationAudit.length, 1);
    }

    // 2. Verify notification & commission reversal (never marks DEDUCTED, isRefund=false)
    assert.strictEqual(notifCalls.length, 14);
    assert.strictEqual(notifCalls[13].data.cancellationReasonCode, 'OTHER');
    assert.strictEqual(notifCalls[13].data.cancelledBy, 'provider');
    assert.strictEqual(commReverseCalls.length, 14);
    assert.strictEqual(commReverseCalls[0].opts.isRefund, false);
    assert.strictEqual(commReverseCalls[0].opts.role, 'provider');

    // 3. OTHER with empty / whitespace text -> 400
    currentBooking.status = 'accepted';
    const emptyOtherRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'OTHER', cancellationAdditionalDetails: '     ' },
      prov1Token
    );
    assert.strictEqual(emptyOtherRes.status, 400);

    // 4. OTHER shorter than 10 chars or meaningless spam -> 400
    const shortOtherRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'OTHER', cancellationAdditionalDetails: 'too short' },
      prov1Token
    );
    assert.strictEqual(shortOtherRes.status, 400);

    const spamOtherRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'OTHER', cancellationAdditionalDetails: 'aaaaaaaaaaaa' },
      prov1Token
    );
    assert.strictEqual(spamOtherRes.status, 400);

    // 5. Text longer than 500 chars -> 400
    const longRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      {
        cancellationReasonCode: 'VEHICLE_OR_TRANSPORT_ISSUE',
        cancellationAdditionalDetails: 'a'.repeat(501)
      },
      prov1Token
    );
    assert.strictEqual(longRes.status, 400);

    // 6. Another provider attempting to cancel -> 403
    const wrongProvRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'DUPLICATE_BOOKING' },
      prov2Token
    );
    assert.strictEqual(wrongProvRes.status, 403);

    // 7. Duplicate cancellation request (already cancelled) -> 400
    currentBooking.status = 'cancelled';
    const dupRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'DUPLICATE_BOOKING' },
      prov1Token
    );
    assert.strictEqual(dupRes.status, 400);

    // 8. Completed booking cannot be cancelled -> 400
    currentBooking.status = 'completed';
    const completedRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'DUPLICATE_BOOKING' },
      prov1Token
    );
    assert.strictEqual(completedRes.status, 400);

    // 9. In-progress booking cannot be cancelled directly -> 400
    currentBooking.status = 'in_progress';
    const inProgressRes = await requestJson(
      port,
      'PATCH',
      `/api/bookings/provider/${bookingId}/cancel`,
      { cancellationReasonCode: 'MEDICAL_EMERGENCY' },
      prov1Token
    );
    assert.strictEqual(inProgressRes.status, 400);

    // 10. Admin filter query builds cancellationReasonCode filter properly
    let capturedFilter = null;
    Booking.find = (filter) => {
      capturedFilter = filter;
      return {
        populate() { return this; },
        sort() { return this; },
        skip() { return this; },
        limit() { return this; },
        lean: async () => [currentBooking]
      };
    };
    Booking.countDocuments = async () => 1;
    const adminRes = await bookingService.getAdminBookings({
      status: 'cancelled',
      cancellationReasonCode: 'VEHICLE_OR_TRANSPORT_ISSUE'
    });
    assert.strictEqual(capturedFilter.cancellationReasonCode, 'VEHICLE_OR_TRANSPORT_ISSUE');
    assert.strictEqual(adminRes.bookings.length, 1);

    console.log('ALL PROVIDER CANCELLATION TESTS PASSED (12/12 scenarios verified)');
  } finally {
    server.close();
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
