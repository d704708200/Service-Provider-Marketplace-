const assert = require('assert');
const mongoose = require('mongoose');

const Booking = require('../src/models/Booking');
const Customer = require('../src/models/Customer');
const Provider = require('../src/models/Provider');
const Service = require('../src/models/Service');
const User = require('../src/models/User');
const Availability = require('../src/models/Availability');
const Notification = require('../src/models/Notification');
const SystemSetting = require('../src/models/SystemSetting');
const paymentService = require('../src/services/paymentService');
const notificationService = require('../src/services/notificationService');
const serviceRadiusService = require('../src/services/serviceRadiusService');
const commissionLedgerService = require('../src/services/commissionLedgerService');
const geoUtils = require('../src/utils/geoUtils');
const bookingService = require('../src/services/bookingService');

const makeChain = (doc) => ({
  populate() { return this; },
  select() { return this; },
  lean() { return Promise.resolve(doc); },
  then(resolve) { return Promise.resolve(doc).then(resolve); }
});

const runTests = async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const customerId = new mongoose.Types.ObjectId().toString();
  const providerId = new mongoose.Types.ObjectId().toString();
  const categoryId = new mongoose.Types.ObjectId().toString();
  const serviceId = new mongoose.Types.ObjectId().toString();

  // Provider center: Mumbai Dadar [72.8479, 19.0178], radius: 5 km
  const providerCenter = [72.8479, 19.0178];
  const withinRadiusCoords = [72.8520, 19.0250]; // ~1 km away
  const outsideRadiusCoords = [72.8777, 19.1500]; // ~15 km away

  const mockUser = { _id: userId, role: 'customer', isActive: true, isDeleted: false };
  const mockCustomer = { _id: customerId, user: userId, address: {}, isDeleted: false };
  const mockService = {
    _id: serviceId,
    name: 'AC Repair',
    price: 599,
    priceType: 'fixed',
    isActive: true,
    category: { _id: categoryId, name: 'AC & Appliances', isActive: true },
    provider: providerId
  };
  const mockProvider = {
    _id: providerId,
    businessName: 'CoolAir Services',
    verificationStatus: 'verified',
    isAvailable: true,
    isDeleted: false,
    user: { _id: new mongoose.Types.ObjectId(), isActive: true, isDeleted: false },
    categories: [categoryId],
    serviceAreasConfig: [
      {
        category: categoryId,
        isActive: true,
        radiusKm: 5,
        location: { type: 'Point', coordinates: providerCenter }
      }
    ],
    standardRates: []
  };

  let createdBookingPayload = null;
  let lastCreatedBookingDoc = null;
  let paymentBookingDoc = null;
  let geocodeCalls = 0;

  // Save originals to restore cleanly
  const originals = {
    userFindById: User.findById,
    userFindOne: User.findOne,
    customerFindOne: Customer.findOne,
    serviceFindById: Service.findById,
    providerFindById: Provider.findById,
    availabilityFindOne: Availability.findOne,
    systemSettingFindOne: SystemSetting.findOne,
    bookingFindOne: Booking.findOne,
    bookingFindById: Booking.findById,
    bookingCreate: Booking.create,
    notificationCreate: Notification.create,
    notifyCustomer: notificationService.notifyCustomer,
    notifyProvider: notificationService.notifyProvider,
    sendNotification: notificationService.sendNotification,
    recordBookingCommissions: commissionLedgerService.recordBookingCommissions,
    getRadiusConfigByCategory: serviceRadiusService.getRadiusConfigByCategory,
    createOrder: paymentService.createOrder,
    getSanitizedRazorpayConfig: paymentService.getSanitizedRazorpayConfig,
    geocodeAddressQuery: geoUtils.geocodeAddressQuery
  };

  try {
    User.findById = () => makeChain(mockUser);
    User.findOne = () => makeChain(mockUser);
    Customer.findOne = () => makeChain(mockCustomer);
    Service.findById = () => makeChain(mockService);
    Provider.findById = () => makeChain(mockProvider);
    Availability.findOne = () => makeChain(null);
    SystemSetting.findOne = () => makeChain(null);
    Booking.findOne = () => makeChain(paymentBookingDoc);
    Booking.findById = () => makeChain(paymentBookingDoc || lastCreatedBookingDoc);
    Booking.create = async (data) => {
      createdBookingPayload = data;
      lastCreatedBookingDoc = {
        ...data,
        _id: new mongoose.Types.ObjectId().toString(),
        bookingReference: data.bookingReference || 'BK-TEST-0001',
        customer: { _id: customerId, user: mockUser },
        provider: { _id: providerId, user: mockProvider.user },
        service: mockService
      };
      return lastCreatedBookingDoc;
    };
    Notification.create = async () => ({});
    notificationService.notifyCustomer = async () => {};
    notificationService.notifyProvider = async () => {};
    notificationService.sendNotification = async () => {};
    commissionLedgerService.recordBookingCommissions = async () => {};
    serviceRadiusService.getRadiusConfigByCategory = async () => ({ isActive: true, maxRadiusKm: 25 });
    paymentService.getSanitizedRazorpayConfig = () => ({ keyId: 'rzp_test_loc123' });
    paymentService.createOrder = async ({ amount }) => ({
      id: 'order_loc_123',
      amount: amount * 100,
      currency: 'INR'
    });

    const baseBookingInput = {
      serviceId,
      providerId,
      bookingMode: 'instant',
      paymentMethod: 'online',
      notes: 'AC cooling issue'
    };

    // 1. GPS coordinates within provider radius -> passes
    const gpsOkBooking = await bookingService.createBooking(userId, {
      ...baseBookingInput,
      address: {
        street: 'Dadar West',
        city: 'Mumbai',
        location: { type: 'Point', coordinates: withinRadiusCoords }
      }
    });
    assert.ok(gpsOkBooking, 'GPS booking within radius should succeed');
    assert.deepStrictEqual(
      createdBookingPayload.address.location.coordinates,
      withinRadiusCoords,
      'GPS coordinates should be persisted'
    );
    console.log('PASS 1: GPS coordinates within provider radius create booking');

    // 2. GPS coordinates outside provider radius -> 409
    await assert.rejects(
      () =>
        bookingService.createBooking(userId, {
          ...baseBookingInput,
          address: {
            street: 'Borivali',
            city: 'Mumbai',
            location: { type: 'Point', coordinates: outsideRadiusCoords }
          }
        }),
      (err) => err.statusCode === 409 && /outside provider's service radius/i.test(err.message)
    );
    console.log('PASS 2: GPS coordinates outside provider radius rejected with 409');

    // 3. Manual address without coordinates -> server geocodes & passes when within radius
    geocodeCalls = 0;
    geoUtils.geocodeAddressQuery = async () => {
      geocodeCalls += 1;
      return { coordinates: withinRadiusCoords, formattedAddress: 'Dadar West, Mumbai 400028' };
    };
    const manualOkBooking = await bookingService.createBooking(userId, {
      ...baseBookingInput,
      address: {
        street: 'Ranade Road, Dadar West',
        city: 'Mumbai',
        zipCode: '400028'
      }
    });
    assert.ok(manualOkBooking, 'Manual address geocoded within radius should succeed');
    assert.strictEqual(geocodeCalls, 1, 'Server should geocode manual address when coordinates missing');
    assert.deepStrictEqual(
      createdBookingPayload.address.location.coordinates,
      withinRadiusCoords,
      'Geocoded manual coordinates should be persisted'
    );
    console.log('PASS 3: Manual address without coordinates geocoded & accepted within radius');

    // 4. Manual address geocoded outside radius -> 409 (identical radius rule)
    geoUtils.geocodeAddressQuery = async () => ({
      coordinates: outsideRadiusCoords,
      formattedAddress: 'Borivali, Mumbai 400092'
    });
    await assert.rejects(
      () =>
        bookingService.createBooking(userId, {
          ...baseBookingInput,
          address: {
            street: 'SV Road, Borivali',
            city: 'Mumbai',
            zipCode: '400092'
          }
        }),
      (err) => err.statusCode === 409 && /outside provider's service radius/i.test(err.message)
    );
    console.log('PASS 4: Manual address outside provider radius rejected with 409');

    // 5. Manual address that cannot be geocoded -> 400
    geoUtils.geocodeAddressQuery = async () => null;
    await assert.rejects(
      () =>
        bookingService.createBooking(userId, {
          ...baseBookingInput,
          address: { street: 'Nonexistent Place', city: 'Nowhere', zipCode: '000000' }
        }),
      (err) => err.statusCode === 400 && /coordinates/i.test(err.message)
    );
    console.log('PASS 5: Unresolvable manual address rejected with 400');

    // 6. Payment initiation rejects missing/unresolvable coordinates
    paymentBookingDoc = {
      _id: new mongoose.Types.ObjectId().toString(),
      bookingReference: 'BK-PAY-1',
      customer: customerId,
      provider: providerId,
      service: mockService,
      status: 'pending',
      paymentMethod: 'online',
      paymentStatus: 'pending',
      pricing: { totalAmount: 599 },
      paymentDetails: {},
      address: { street: 'Unknown' },
      save: async () => {}
    };
    await assert.rejects(
      () => bookingService.createPaymentOrder(userId, paymentBookingDoc._id),
      (err) => err.statusCode === 400 && /coordinates/i.test(err.message)
    );
    console.log('PASS 6: createPaymentOrder rejects missing/unresolvable coordinates');

    // 7. Payment initiation & retry reject out-of-radius coordinates
    paymentBookingDoc.address = {
      street: 'Borivali',
      city: 'Mumbai',
      location: { type: 'Point', coordinates: outsideRadiusCoords }
    };
    await assert.rejects(
      () => bookingService.createPaymentOrder(userId, paymentBookingDoc._id),
      (err) => err.statusCode === 409 && /outside provider's service radius/i.test(err.message)
    );
    await assert.rejects(
      () => bookingService.retryBookingPayment(userId, paymentBookingDoc._id),
      (err) => err.statusCode === 409 && /outside provider's service radius/i.test(err.message)
    );
    console.log('PASS 7: createPaymentOrder & retryBookingPayment reject out-of-radius coordinates');

    // 8. Payment initiation succeeds when coordinates are within provider radius
    paymentBookingDoc.address = {
      street: 'Dadar West',
      city: 'Mumbai',
      location: { type: 'Point', coordinates: withinRadiusCoords }
    };
    const orderRes = await bookingService.createPaymentOrder(userId, paymentBookingDoc._id);
    assert.strictEqual(orderRes.orderId, 'order_loc_123');
    console.log('PASS 8: createPaymentOrder succeeds when coordinates are within provider radius');

    console.log('\nALL LOCATION VALIDATION TESTS PASSED (8/8).');
  } finally {
    User.findById = originals.userFindById;
    User.findOne = originals.userFindOne;
    Customer.findOne = originals.customerFindOne;
    Service.findById = originals.serviceFindById;
    Provider.findById = originals.providerFindById;
    Availability.findOne = originals.availabilityFindOne;
    SystemSetting.findOne = originals.systemSettingFindOne;
    Booking.findOne = originals.bookingFindOne;
    Booking.findById = originals.bookingFindById;
    Booking.create = originals.bookingCreate;
    Notification.create = originals.notificationCreate;
    notificationService.notifyCustomer = originals.notifyCustomer;
    notificationService.notifyProvider = originals.notifyProvider;
    notificationService.sendNotification = originals.sendNotification;
    commissionLedgerService.recordBookingCommissions = originals.recordBookingCommissions;
    serviceRadiusService.getRadiusConfigByCategory = originals.getRadiusConfigByCategory;
    paymentService.createOrder = originals.createOrder;
    paymentService.getSanitizedRazorpayConfig = originals.getSanitizedRazorpayConfig;
    geoUtils.geocodeAddressQuery = originals.geocodeAddressQuery;
  }
};

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
