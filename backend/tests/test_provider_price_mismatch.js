const assert = require('assert');
const {
  resolveProviderStandardRate,
  buildProviderStandardRateResponse
} = require('../src/utils/pricingUtils');
const { getTrustedBookingPricing } = require('../src/services/bookingService');

const catId = '6ad99aac5ac49e4e6515b911';
const tag500Id = '6ae869f58ec4bd99a601d773';
const tagInactiveId = '6ae869f58ec4bd99a601d776';
const tagPendingId = '6ae869f58ec4bd99a601d779';
const service1Id = '6ae749cc78007350c9805a2f';
const service500Id = '6ae749cc78007350c9805a30';
const serviceInactiveId = '6ae749cc78007350c9805a31';
const serviceZeroId = '6ae749cc78007350c9805a32';
const providerId = '6ae748ea78007350c98057db';

const harshPainter = {
  _id: providerId,
  businessName: 'Harsh-Painter',
  categories: [catId],
  serviceTags: [
    {
      tag: { _id: tag500Id, category: catId, name: 'Full Home Interior Painting' },
      basePrice: 500,
      pricingType: 'fixed',
      isActive: true,
      approvalStatus: 'approved'
    },
    {
      tag: { _id: tagInactiveId, category: catId, name: 'Inactive Tag' },
      basePrice: 0.5,
      pricingType: 'fixed',
      isActive: false,
      approvalStatus: 'approved'
    },
    {
      tag: { _id: tagPendingId, category: catId, name: 'Pending Tag' },
      basePrice: 0.5,
      pricingType: 'fixed',
      isActive: true,
      approvalStatus: 'pending'
    }
  ]
};

const activeService1 = {
  _id: service1Id,
  name: 'Harsh-Painter Services',
  category: catId,
  provider: providerId,
  price: 1,
  priceType: 'fixed',
  isActive: true
};

const activeService500 = {
  _id: service500Id,
  name: 'Full House Painting',
  category: catId,
  provider: providerId,
  price: 500,
  priceType: 'fixed',
  isActive: true
};

const inactiveService = {
  _id: serviceInactiveId,
  name: 'Old Inactive Service',
  category: catId,
  provider: providerId,
  price: 0.25,
  priceType: 'fixed',
  isActive: false
};

const zeroService = {
  _id: serviceZeroId,
  name: 'Unconfigured Zero Service',
  category: catId,
  provider: providerId,
  price: 0,
  priceType: 'fixed',
  isActive: true
};

// 1. Home / Providers card ("From ₹X") should pick ₹1 (lowest valid active/approved price)
const homeRate = buildProviderStandardRateResponse(harshPainter, {
  providerServices: [activeService1, inactiveService, zeroService]
});
assert.strictEqual(homeRate.rateStatus, 'available');
assert.strictEqual(homeRate.amount, 1);
assert.strictEqual(homeRate.pricing.basePrice, 1);
assert.strictEqual(homeRate.servicePrice, 1);
assert.strictEqual(homeRate.standardRate.min, 1);
assert.strictEqual(homeRate.standardRate.max, 500);
assert.strictEqual(homeRate.standardRate.isStartingFrom, true);
assert.strictEqual(homeRate.sourceType, 'service');
assert.strictEqual(homeRate.serviceId, service1Id);

// 2. Selecting the ₹1 service specifically
const selectedService1Rate = resolveProviderStandardRate(harshPainter, {
  categoryId: catId,
  serviceId: service1Id,
  providerServices: [activeService1, activeService500]
});
assert.strictEqual(selectedService1Rate.rateStatus, 'available');
assert.strictEqual(selectedService1Rate.standardRate.amount, 1);
assert.strictEqual(selectedService1Rate.standardRate.isStartingFrom, false);

// 3. Selecting the ₹500 tag specifically retains ₹500
const selectedTag500Rate = resolveProviderStandardRate(harshPainter, {
  categoryId: catId,
  tagId: tag500Id,
  providerServices: [activeService1]
});
assert.strictEqual(selectedTag500Rate.rateStatus, 'available');
assert.strictEqual(selectedTag500Rate.standardRate.amount, 500);
assert.strictEqual(selectedTag500Rate.standardRate.sourceType, 'tag');

// 4. Selecting the ₹500 service specifically retains ₹500
const selectedService500Rate = resolveProviderStandardRate(harshPainter, {
  categoryId: catId,
  serviceId: service500Id,
  providerServices: [activeService1, activeService500]
});
assert.strictEqual(selectedService500Rate.rateStatus, 'available');
assert.strictEqual(selectedService500Rate.standardRate.amount, 500);

// 5. Server-side booking pricing prevents client-side price manipulation
const trustedBooking1 = getTrustedBookingPricing(activeService1, harshPainter, null);
assert.strictEqual(trustedBooking1.amount, 1);

const trustedBooking500Tag = getTrustedBookingPricing(activeService1, harshPainter, { _id: tag500Id });
assert.strictEqual(trustedBooking500Tag.amount, 500);

const trustedBooking500Service = getTrustedBookingPricing(activeService500, harshPainter, null);
assert.strictEqual(trustedBooking500Service.amount, 500);

// 6. When ₹1 service is updated to ₹500, Home card updates to ₹500 automatically
const updatedService500 = { ...activeService1, price: 500 };
const updatedHomeRate = buildProviderStandardRateResponse(harshPainter, {
  providerServices: [updatedService500]
});
assert.strictEqual(updatedHomeRate.amount, 500);
assert.strictEqual(updatedHomeRate.pricing.basePrice, 500);

console.log('ALL PROVIDER PRICE CONSISTENCY TESTS PASSED (6/6 scenarios verified)');
