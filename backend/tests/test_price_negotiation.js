const assert = require('assert');
const mongoose = require('mongoose');

const PriceNegotiation = require('../src/models/PriceNegotiation');
const Booking = require('../src/models/Booking');
const Customer = require('../src/models/Customer');
const Provider = require('../src/models/Provider');
const Service = require('../src/models/Service');
const Category = require('../src/models/Category');
const User = require('../src/models/User');
const Availability = require('../src/models/Availability');
const Notification = require('../src/models/Notification');
const SystemSetting = require('../src/models/SystemSetting');
const paymentService = require('../src/services/paymentService');
const notificationService = require('../src/services/notificationService');
const serviceRadiusService = require('../src/services/serviceRadiusService');
const commissionLedgerService = require('../src/services/commissionLedgerService');
const negotiationService = require('../src/services/negotiationService');
const bookingService = require('../src/services/bookingService');

const makeChain = (doc) => ({
  populate() { return this; },
  select() { return this; },
  sort() { return this; },
  skip() { return this; },
  limit() { return this; },
  lean() { return Promise.resolve(doc); },
  then(resolve) { return Promise.resolve(doc).then(resolve); }
});

const clone = (obj) => JSON.parse(JSON.stringify(obj));

const runTests = async () => {
  const custUserId = new mongoose.Types.ObjectId().toString();
  const otherCustUserId = new mongoose.Types.ObjectId().toString();
  const provUserId = new mongoose.Types.ObjectId().toString();
  const otherProvUserId = new mongoose.Types.ObjectId().toString();
  const custId = new mongoose.Types.ObjectId().toString();
  const otherCustId = new mongoose.Types.ObjectId().toString();
  const provId = new mongoose.Types.ObjectId().toString();
  const otherProvId = new mongoose.Types.ObjectId().toString();
  const catId = new mongoose.Types.ObjectId().toString();
  const serviceId = new mongoose.Types.ObjectId().toString();

  const negotiationStore = new Map();
  const bookingStore = new Map();
  let serviceDoc = {
    _id: serviceId,
    name: 'AC Servicing',
    price: 500,
    priceType: 'fixed',
    isActive: true,
    allowNegotiation: true,
    minNegotiationPrice: 200,
    provider: provId,
    category: { _id: catId, name: 'Appliances', isActive: true, allowNegotiation: true, minNegotiationPrice: 200 }
  };
  const providerDoc = {
    _id: provId,
    user: { _id: provUserId, isActive: true, isDeleted: false },
    businessName: 'CoolFix',
    verificationStatus: 'verified',
    isAvailable: true,
    isDeleted: false,
    acceptsNegotiation: true,
    categories: [catId],
    serviceAreasConfig: [
      { category: catId, isActive: true, radiusKm: 10, location: { type: 'Point', coordinates: [72.85, 19.02] } }
    ],
    standardRates: []
  };

  let lastOrderAmount = null;

  const originals = {
    custFindOne: Customer.findOne,
    custFindById: Customer.findById,
    provFindOne: Provider.findOne,
    provFindById: Provider.findById,
    servFindById: Service.findById,
    userFindById: User.findById,
    availFindOne: Availability.findOne,
    sysFindOne: SystemSetting.findOne,
    negCreate: PriceNegotiation.create,
    negFind: PriceNegotiation.find,
    negCountDocuments: PriceNegotiation.countDocuments,
    negFindOne: PriceNegotiation.findOne,
    negFindById: PriceNegotiation.findById,
    negFindOneAndUpdate: PriceNegotiation.findOneAndUpdate,
    negFindByIdAndUpdate: PriceNegotiation.findByIdAndUpdate,
    bookCreate: Booking.create,
    bookFindOne: Booking.findOne,
    bookFindById: Booking.findById,
    bookFindOneAndUpdate: Booking.findOneAndUpdate,
    bookFindByIdAndUpdate: Booking.findByIdAndUpdate,
    notifCreate: Notification.create,
    sendNotif: notificationService.sendNotification,
    notifyCust: notificationService.notifyCustomer,
    notifyProv: notificationService.notifyProvider,
    getRadius: serviceRadiusService.getRadiusConfigByCategory,
    recordComm: commissionLedgerService.recordBookingCommissions,
    createOrder: paymentService.createOrder,
    getRzpCfg: paymentService.getSanitizedRazorpayConfig
  };

  try {
    User.findById = (id) => makeChain({ _id: id, role: 'customer', isActive: true, isDeleted: false });
    Customer.findOne = (q) => {
      if (q?.user === custUserId) return makeChain({ _id: custId, user: custUserId, isDeleted: false });
      if (q?.user === otherCustUserId) return makeChain({ _id: otherCustId, user: otherCustUserId, isDeleted: false });
      return makeChain(null);
    };
    Customer.findById = (id) => makeChain(id?.toString() === custId ? { _id: custId, user: custUserId } : null);
    Provider.findOne = (q) => {
      if (q?.user === provUserId) return makeChain(providerDoc);
      if (q?.user === otherProvUserId) return makeChain({ _id: otherProvId, user: otherProvUserId });
      return makeChain(null);
    };
    Provider.findById = (id) => makeChain(id?.toString() === provId ? providerDoc : null);
    Service.findById = () => makeChain(serviceDoc);
    Availability.findOne = () => makeChain(null);
    SystemSetting.findOne = () => makeChain(null);
    Notification.create = async () => ({});
    notificationService.sendNotification = async () => {};
    notificationService.notifyCustomer = async () => {};
    notificationService.notifyProvider = async () => {};
    serviceRadiusService.getRadiusConfigByCategory = async () => ({ isActive: true, maxRadiusKm: 25 });
    commissionLedgerService.recordBookingCommissions = async () => {};
    paymentService.getSanitizedRazorpayConfig = () => ({ keyId: 'rzp_test_neg' });
    paymentService.createOrder = async ({ amountInRupees }) => {
      lastOrderAmount = amountInRupees;
      return { id: 'order_neg_1', amount: amountInRupees * 100, currency: 'INR' };
    };

    PriceNegotiation.create = async (data) => {
      const id = new mongoose.Types.ObjectId().toString();
      const doc = { ...clone(data), _id: id };
      negotiationStore.set(id, doc);
      return doc;
    };
    PriceNegotiation.findById = (id) => makeChain(negotiationStore.get(id?.toString()) || null);
    PriceNegotiation.findOne = (q) => {
      for (const doc of negotiationStore.values()) {
        if (q.booking && doc.booking?.toString() !== q.booking.toString()) continue;
        if (q.customer && doc.customer?.toString() !== q.customer.toString()) continue;
        if (q.provider && doc.provider?.toString() !== q.provider.toString()) continue;
        if (q.service && doc.service?.toString() !== q.service.toString()) continue;
        if (q.status?.$in && !q.status.$in.includes(doc.status)) continue;
        return makeChain(doc);
      }
      return makeChain(null);
    };
    PriceNegotiation.findOneAndUpdate = async (filter, update) => {
      const doc = negotiationStore.get(filter._id?.toString());
      if (!doc) return null;
      if (filter.status && doc.status !== filter.status) return null;
      if (filter.counterRoundsUsed !== undefined && doc.counterRoundsUsed !== filter.counterRoundsUsed) return null;
      if (update.$set) Object.assign(doc, update.$set);
      if (update.$push) {
        if (update.$push.offers) doc.offers.push(update.$push.offers);
        if (update.$push.auditLogs) doc.auditLogs.push(update.$push.auditLogs);
      }
      return doc;
    };
    PriceNegotiation.findByIdAndUpdate = async (id, update) => {
      const doc = negotiationStore.get(id?.toString());
      if (!doc) return null;
      if (update.$set) Object.assign(doc, update.$set);
      return doc;
    };

    Booking.create = async (data) => {
      const id = new mongoose.Types.ObjectId().toString();
      const doc = {
        ...clone(data),
        _id: id,
        service: serviceDoc,
        customer: { _id: custId, user: { _id: custUserId } },
        provider: { _id: provId, user: providerDoc.user },
        save: async () => doc
      };
      bookingStore.set(id, doc);
      return doc;
    };
    Booking.findOne = (q) => {
      if (q?._id) return makeChain(bookingStore.get(q._id.toString()) || null);
      return makeChain(null);
    };
    Booking.findById = (id) => makeChain(bookingStore.get(id?.toString()) || null);
    Booking.findByIdAndUpdate = async (id, update) => {
      const b = bookingStore.get(id?.toString());
      if (b && update.$set) Object.assign(b, update.$set);
      return b || null;
    };
    Booking.findOneAndUpdate = async (query, update) => {
      const b = bookingStore.get(query?._id?.toString());
      if (!b) return null;
      if (query.status?.$in && !query.status.$in.includes(b.status)) return null;
      if (query.paymentStatus?.$nin && query.paymentStatus.$nin.includes(b.paymentStatus)) return null;
      if (update?.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          if (k.startsWith('pricing.')) {
            b.pricing = b.pricing || {};
            b.pricing[k.split('.')[1]] = v;
          } else if (k.startsWith('accounting.serviceCommission.')) {
            b.accounting = b.accounting || {};
            b.accounting.serviceCommission = b.accounting.serviceCommission || {};
            b.accounting.serviceCommission[k.split('.')[2]] = v;
          } else if (k.startsWith('accounting.')) {
            b.accounting = b.accounting || {};
            b.accounting[k.split('.')[1]] = v;
          } else {
            b[k] = v;
          }
        }
      }
      return b;
    };
    PriceNegotiation.find = (filter = {}) => {
      const items = [...negotiationStore.values()].filter((n) => {
        if (filter.customer && n.customer?.toString() !== filter.customer.toString()) return false;
        if (filter.provider && n.provider?.toString() !== filter.provider.toString()) return false;
        if (filter.service && n.service?.toString() !== filter.service.toString()) return false;
        if (filter.status && n.status !== filter.status) return false;
        if ('booking' in filter) {
          if (filter.booking === null && n.booking !== null && n.booking !== undefined) return false;
          if (filter.booking !== null && n.booking?.toString() !== filter.booking.toString()) return false;
        }
        return true;
      });
      return makeChain(items);
    };
    PriceNegotiation.countDocuments = async (filter = {}) => {
      const items = await PriceNegotiation.find(filter);
      return items.length;
    };

    // 1-5: Full sequence: Customer ₹350 -> Provider counters ₹400 -> Customer counters ₹375 -> Provider accepts ₹375
    const neg = await negotiationService.createOffer(custUserId, {
      serviceId, providerId: provId, amount: 350, message: 'Can you do 350?'
    });
    assert.strictEqual(neg.status, 'pending_provider');
    assert.strictEqual(neg.originalListedPrice, 500);
    assert.strictEqual(neg.currentOfferAmount, 350);

    // 10. Unauthorized provider/customer access blocked
    await assert.rejects(
      () => negotiationService.providerRespond(otherProvUserId, neg._id, { action: 'accept' }),
      (e) => e.statusCode === 403
    );
    await assert.rejects(
      () => negotiationService.customerRespond(otherCustUserId, neg._id, { action: 'withdraw' }),
      (e) => e.statusCode === 403
    );

    // 11a. Duplicate active offer blocked
    await assert.rejects(
      () => negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 360 }),
      (e) => e.statusCode === 409
    );

    // 3. Provider counters ₹400
    const afterProvCounter = await negotiationService.providerRespond(provUserId, neg._id, {
      action: 'counter', amount: 400, message: 'Best 400'
    });
    assert.strictEqual(afterProvCounter.status, 'pending_customer');
    assert.strictEqual(afterProvCounter.counterRoundsUsed, 1);

    // 5. Customer counters ₹375
    const afterCustCounter = await negotiationService.customerRespond(custUserId, neg._id, {
      action: 'counter', amount: 375, message: 'Meet at 375'
    });
    assert.strictEqual(afterCustCounter.status, 'pending_provider');
    assert.strictEqual(afterCustCounter.counterRoundsUsed, 2);

    // 2. Provider accepts ₹375
    const accepted = await negotiationService.providerRespond(provUserId, neg._id, { action: 'accept' });
    assert.strictEqual(accepted.status, 'accepted');
    assert.strictEqual(accepted.finalAgreedPrice, 375);

    // 11b. Concurrent / duplicate acceptance on already accepted offer rejected
    await assert.rejects(
      () => negotiationService.providerRespond(provUserId, neg._id, { action: 'accept' }),
      (e) => e.statusCode === 409
    );

    // 14 & 15. Booking created from accepted negotiation + Razorpay order uses ₹375
    const createdBooking = await bookingService.createBooking(custUserId, {
      serviceId,
      providerId: provId,
      bookingMode: 'instant',
      paymentMethod: 'online',
      negotiationId: neg._id,
      address: { street: 'Main St', city: 'Mumbai', location: { type: 'Point', coordinates: [72.852, 19.022] } }
    });
    assert.strictEqual(createdBooking.pricing.totalAmount, 375);
    assert.strictEqual(createdBooking.originalServicePrice, 500);
    assert.strictEqual(createdBooking.negotiatedPrice, 375);
    assert.strictEqual(createdBooking.isNegotiated, true);

    await bookingService.createPaymentOrder(custUserId, createdBooking._id);
    assert.strictEqual(lastOrderAmount, 375, 'Razorpay order must use final agreed amount ₹375');

    // Duplicate booking from same negotiation rejected
    await assert.rejects(
      () => bookingService.createBooking(custUserId, {
        serviceId, providerId: provId, bookingMode: 'instant', paymentMethod: 'online',
        negotiationId: neg._id,
        address: { street: 'Main St', city: 'Mumbai', location: { type: 'Point', coordinates: [72.852, 19.022] } }
      }),
      (e) => e.statusCode === 409
    );

    // 4 & 6 & 7 & 8 & 9: Customer accepts counter, Provider rejects, Customer withdraws, Max rounds, Expired
    negotiationStore.clear();
    const neg2 = await negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 300 });
    await negotiationService.providerRespond(provUserId, neg2._id, { action: 'counter', amount: 420 });
    const custAcc = await negotiationService.customerRespond(custUserId, neg2._id, { action: 'accept' });
    assert.strictEqual(custAcc.finalAgreedPrice, 420);

    negotiationStore.clear();
    const neg3 = await negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 300 });
    const rej = await negotiationService.providerRespond(provUserId, neg3._id, { action: 'reject', message: 'Too low' });
    assert.strictEqual(rej.status, 'rejected');

    negotiationStore.clear();
    const neg4 = await negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 300 });
    const wd = await negotiationService.customerRespond(custUserId, neg4._id, { action: 'withdraw' });
    assert.strictEqual(wd.status, 'withdrawn');

    // Max counter rounds (3)
    negotiationStore.clear();
    const neg5 = await negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 300 });
    await negotiationService.providerRespond(provUserId, neg5._id, { action: 'counter', amount: 450 });
    await negotiationService.customerRespond(custUserId, neg5._id, { action: 'counter', amount: 320 });
    await negotiationService.providerRespond(provUserId, neg5._id, { action: 'counter', amount: 410 });
    await assert.rejects(
      () => negotiationService.customerRespond(custUserId, neg5._id, { action: 'counter', amount: 360 }),
      (e) => e.statusCode === 400 && /maximum counter-offer limit/i.test(e.message)
    );

    // Expired offer
    negotiationStore.clear();
    const neg6 = await negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 300 });
    negotiationStore.get(neg6._id).expiresAt = new Date(Date.now() - 60000);
    await assert.rejects(
      () => negotiationService.providerRespond(provUserId, neg6._id, { action: 'accept' }),
      (e) => e.statusCode === 409 && /expired/i.test(e.message)
    );

    // 13. Zero / negative / below-min / above-listed rejected
    negotiationStore.clear();
    for (const badAmount of [0, -50, 100, 600, 'abc']) {
      await assert.rejects(
        () => negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: badAmount }),
        (e) => e.statusCode === 400
      );
    }

    // 12. Disabled bargaining rejected
    serviceDoc.allowNegotiation = false;
    serviceDoc.category.allowNegotiation = false;
    await assert.rejects(
      () => negotiationService.createOffer(custUserId, { serviceId, providerId: provId, amount: 350 }),
      (e) => e.statusCode === 403 && /disabled/i.test(e.message)
    );

    // 16. Fixed-price booking continues working without negotiation
    const fixedBooking = await bookingService.createBooking(custUserId, {
      serviceId, providerId: provId, bookingMode: 'instant', paymentMethod: 'cash',
      address: { street: 'Main St', city: 'Mumbai', location: { type: 'Point', coordinates: [72.852, 19.022] } }
    });
    assert.strictEqual(fixedBooking.pricing.totalAmount, 500);
    assert.strictEqual(fixedBooking.isNegotiated, false);

    // 17. Paid / in_progress / completed / cancelled booking cannot be renegotiated
    serviceDoc.allowNegotiation = true;
    for (const [status, paymentStatus] of [['in_progress', 'pending'], ['completed', 'paid'], ['cancelled', 'pending'], ['accepted', 'paid']]) {
      const bId = new mongoose.Types.ObjectId().toString();
      bookingStore.set(bId, { _id: bId, customer: custId, provider: provId, service: serviceId, status, paymentStatus });
      await assert.rejects(
        () => negotiationService.createOffer(custUserId, { bookingId: bId, amount: 350 }),
        (e) => e.statusCode === 409
      );
    }

    // 18. Provider-initiated offer on a valid booking resolves booking.customer -> pending_customer -> customer accepts
    negotiationStore.clear();
    const provBookingId = new mongoose.Types.ObjectId().toString();
    bookingStore.set(provBookingId, {
      _id: provBookingId,
      bookingReference: 'BK-20261207-UWJ2',
      customer: custId,
      provider: provId,
      service: serviceId,
      status: 'pending',
      paymentStatus: 'pending',
      pricing: { basePrice: 500, totalAmount: 500 },
      save: async function () { return this; }
    });
    const provInitNeg = await negotiationService.createOffer(
      provUserId,
      { bookingId: provBookingId, amount: 425, message: 'Special discount' },
      'provider'
    );
    assert.strictEqual(provInitNeg.status, 'pending_customer');
    assert.strictEqual(provInitNeg.currentOfferAmount, 425);
    const custAccProvInit = await negotiationService.customerRespond(custUserId, provInitNeg._id, { action: 'accept' });
    assert.strictEqual(custAccProvInit.status, 'accepted');
    assert.strictEqual(custAccProvInit.finalAgreedPrice, 425);

    // 19. Invalid customer reference on booking returns clear 404
    const badCustBookingId = new mongoose.Types.ObjectId().toString();
    bookingStore.set(badCustBookingId, {
      _id: badCustBookingId,
      customer: new mongoose.Types.ObjectId().toString(),
      provider: provId,
      service: serviceId,
      status: 'pending',
      paymentStatus: 'pending'
    });
    await assert.rejects(
      () => negotiationService.createOffer(provUserId, { bookingId: badCustBookingId, amount: 400 }, 'provider'),
      (e) => e.statusCode === 404 && /linked customer profile/i.test(e.message)
    );

    // 20-25. Booking-wise isolation across 3 bookings + idempotent applyNegotiationToBooking
    negotiationStore.clear();
    const bAId = new mongoose.Types.ObjectId().toString();
    const bBId = new mongoose.Types.ObjectId().toString();
    const bCId = new mongoose.Types.ObjectId().toString();

    bookingStore.set(bAId, {
      _id: bAId, customer: custId, provider: provId, service: serviceId,
      status: 'accepted', paymentStatus: 'pending', originalServicePrice: 10,
      pricing: { basePrice: 10, tax: 0, discount: 0, totalAmount: 10 },
      accounting: {
        originalServicePrice: 10, serviceCommissionRate: 15,
        customerApprovedPartsAmount: 50, approvedLabourCharge: 20, labourCommissionAmount: 3,
        serviceCommission: { eligibleAmount: 10, calculatedAmount: 1.5 }
      }
    });
    bookingStore.set(bBId, {
      _id: bBId, customer: custId, provider: provId, service: serviceId,
      status: 'pending', paymentStatus: 'pending', originalServicePrice: 500,
      pricing: { basePrice: 500, tax: 0, discount: 0, totalAmount: 500 },
      negotiation: null, isNegotiated: false, negotiationStatus: 'none'
    });
    bookingStore.set(bCId, {
      _id: bCId, customer: custId, provider: provId, service: serviceId,
      status: 'accepted', paymentStatus: 'pending', originalServicePrice: 1000,
      pricing: { basePrice: 1000, tax: 0, discount: 0, totalAmount: 1000 },
      accounting: { originalServicePrice: 1000, serviceCommissionRate: 15 }
    });

    const negAId = new mongoose.Types.ObjectId().toString();
    negotiationStore.set(negAId, {
      _id: negAId, negotiationReference: 'NEG-A', booking: bAId,
      customer: custId, provider: provId, service: serviceId,
      originalListedPrice: 10, currentOfferAmount: 9, finalAgreedPrice: 9, status: 'accepted'
    });
    const negCId = new mongoose.Types.ObjectId().toString();
    negotiationStore.set(negCId, {
      _id: negCId, negotiationReference: 'NEG-C', booking: bCId,
      customer: custId, provider: provId, service: serviceId,
      originalListedPrice: 1000, currentOfferAmount: 800, finalAgreedPrice: 800, status: 'accepted'
    });

    // Booking B (no negotiation) must return empty when queried by bookingId
    const bBList = await negotiationService.getCustomerNegotiations(custUserId, { bookingId: bBId });
    assert.strictEqual(bBList.length, 0, 'Booking B must not see Booking A or C negotiations');

    // Pre-booking unlinkedOnly=true must exclude linked booking negotiations
    const unlinkedList = await negotiationService.getCustomerNegotiations(custUserId, {
      providerId: provId, serviceId, unlinkedOnly: true
    });
    assert.strictEqual(unlinkedList.length, 0, 'unlinkedOnly must not return booking-linked negotiations');

    // Apply ₹9 to Booking A (preserving parts=50, labour=20, labourComm=3)
    const appliedA = await negotiationService.applyNegotiationToBooking(custUserId, 'customer', negAId, bAId);
    assert.strictEqual(appliedA.booking.pricing.basePrice, 9);
    assert.strictEqual(appliedA.booking.pricing.totalAmount, 9);
    assert.strictEqual(appliedA.booking.accounting.totalCustomerPayable, 79); // 9 + 50 + 20
    assert.strictEqual(appliedA.booking.serviceCommissionAmount, 1.35);
    assert.strictEqual(appliedA.booking.totalPlatformCommission, 4.35); // 1.35 + 3

    // Idempotent repeat call must succeed without changing values
    const appliedARepeat = await negotiationService.applyNegotiationToBooking(provUserId, 'provider', negAId, bAId);
    assert.strictEqual(appliedARepeat.booking.pricing.totalAmount, 9);
    assert.strictEqual(appliedARepeat.booking.accounting.totalCustomerPayable, 79);

    // Apply ₹800 to Booking C; Booking B remains ₹500
    const appliedC = await negotiationService.applyNegotiationToBooking(custUserId, 'customer', negCId, bCId);
    assert.strictEqual(appliedC.booking.pricing.totalAmount, 800);
    assert.strictEqual(bookingStore.get(bBId).pricing.totalAmount, 500);

    // Mismatched bookingId, unauthorized user, paid booking, completed booking rejected
    await assert.rejects(
      () => negotiationService.applyNegotiationToBooking(custUserId, 'customer', negAId, bBId),
      (e) => e.statusCode === 409
    );
    await assert.rejects(
      () => negotiationService.applyNegotiationToBooking(otherCustUserId, 'customer', negAId, bAId),
      (e) => e.statusCode === 403
    );
    bookingStore.get(bAId).paymentStatus = 'paid';
    await assert.rejects(
      () => negotiationService.applyNegotiationToBooking(custUserId, 'customer', negAId, bAId),
      (e) => e.statusCode === 409
    );
    bookingStore.get(bAId).paymentStatus = 'pending';
    bookingStore.get(bAId).status = 'completed';
    await assert.rejects(
      () => negotiationService.applyNegotiationToBooking(custUserId, 'customer', negAId, bAId),
      (e) => e.statusCode === 409
    );

    console.log('ALL PRICE NEGOTIATION TESTS PASSED (25/25 scenarios verified).');
  } finally {
    Customer.findOne = originals.custFindOne;
    Customer.findById = originals.custFindById;
    Provider.findOne = originals.provFindOne;
    Provider.findById = originals.provFindById;
    Service.findById = originals.servFindById;
    User.findById = originals.userFindById;
    Availability.findOne = originals.availFindOne;
    SystemSetting.findOne = originals.sysFindOne;
    PriceNegotiation.create = originals.negCreate;
    PriceNegotiation.find = originals.negFind;
    PriceNegotiation.countDocuments = originals.negCountDocuments;
    PriceNegotiation.findOne = originals.negFindOne;
    PriceNegotiation.findById = originals.negFindById;
    PriceNegotiation.findOneAndUpdate = originals.negFindOneAndUpdate;
    PriceNegotiation.findByIdAndUpdate = originals.negFindByIdAndUpdate;
    Booking.create = originals.bookCreate;
    Booking.findOne = originals.bookFindOne;
    Booking.findById = originals.bookFindById;
    Booking.findOneAndUpdate = originals.bookFindOneAndUpdate;
    Booking.findByIdAndUpdate = originals.bookFindByIdAndUpdate;
    Notification.create = originals.notifCreate;
    notificationService.sendNotification = originals.sendNotif;
    notificationService.notifyCustomer = originals.notifyCust;
    notificationService.notifyProvider = originals.notifyProv;
    serviceRadiusService.getRadiusConfigByCategory = originals.getRadius;
    commissionLedgerService.recordBookingCommissions = originals.recordComm;
    paymentService.createOrder = originals.createOrder;
    paymentService.getSanitizedRazorpayConfig = originals.getRzpCfg;
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
