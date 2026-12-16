const mongoose = require('mongoose');
const PriceNegotiation = require('../models/PriceNegotiation');
const Booking = require('../models/Booking');
const Customer = require('../models/Customer');
const Provider = require('../models/Provider');
const Service = require('../models/Service');
const Category = require('../models/Category');
const ServiceTag = require('../models/ServiceTag');
const SystemSetting = require('../models/SystemSetting');
const notificationService = require('./notificationService');
const { resolveProviderStandardRate } = require('../utils/pricingUtils');
const { getActiveCommissionRates } = require('../utils/commissionCalculator');

const DEFAULT_MAX_COUNTER_ROUNDS = 3;
const DEFAULT_EXPIRY_HOURS = 24;
const SETTING_KEY_MAX_ROUNDS = 'negotiation_max_counter_rounds';
const SETTING_KEY_EXPIRY_HOURS = 'negotiation_offer_expiry_hours';

const toIdString = (val) => {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (val._id) return String(val._id);
  return String(val);
};

const assertValidUserId = (userId) => {
  const id = toIdString(userId);
  if (!id) {
    const err = new Error('Authenticated user ID is missing');
    err.statusCode = 401;
    throw err;
  }
  return id;
};

const generateNegotiationReference = () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomChars = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `NEG-${dateStr}-${randomChars}`;
};

const getNegotiationConfig = async () => {
  let maxCounterRounds = DEFAULT_MAX_COUNTER_ROUNDS;
  let offerExpiryHours = DEFAULT_EXPIRY_HOURS;
  try {
    const [roundsDoc, expiryDoc] = await Promise.all([
      SystemSetting.findOne({ key: SETTING_KEY_MAX_ROUNDS }).lean(),
      SystemSetting.findOne({ key: SETTING_KEY_EXPIRY_HOURS }).lean()
    ]);
    if (roundsDoc && Number.isInteger(Number(roundsDoc.value)) && Number(roundsDoc.value) >= 1) {
      maxCounterRounds = Number(roundsDoc.value);
    }
    if (expiryDoc && Number.isFinite(Number(expiryDoc.value)) && Number(expiryDoc.value) >= 1) {
      offerExpiryHours = Number(expiryDoc.value);
    }
  } catch {
    // Fallback to safe defaults if settings collection is unavailable
  }
  return { maxCounterRounds, offerExpiryHours };
};

const updateNegotiationConfig = async (adminUserId, { maxCounterRounds, offerExpiryHours, reason }) => {
  const cleanReason = String(reason || 'Admin updated negotiation settings').trim();
  const updates = {};

  if (maxCounterRounds !== undefined) {
    const rounds = Number(maxCounterRounds);
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) {
      const err = new Error('maxCounterRounds must be an integer between 1 and 10');
      err.statusCode = 400;
      throw err;
    }
    const existing = await SystemSetting.findOne({ key: SETTING_KEY_MAX_ROUNDS });
    const prev = existing ? existing.value : DEFAULT_MAX_COUNTER_ROUNDS;
    await SystemSetting.findOneAndUpdate(
      { key: SETTING_KEY_MAX_ROUNDS },
      {
        $set: {
          value: rounds,
          description: 'Maximum counter-offer rounds allowed per price negotiation (excluding initial offer)',
          updatedBy: adminUserId || null,
          effectiveFrom: new Date()
        },
        $push: {
          history: {
            previousValue: prev,
            newValue: rounds,
            changedBy: adminUserId || null,
            changedByName: 'Administrator',
            reason: cleanReason,
            timestamp: new Date()
          }
        }
      },
      { upsert: true, new: true }
    );
    updates.maxCounterRounds = rounds;
  }

  if (offerExpiryHours !== undefined) {
    const hours = Number(offerExpiryHours);
    if (!Number.isFinite(hours) || hours < 1 || hours > 168) {
      const err = new Error('offerExpiryHours must be between 1 and 168 hours');
      err.statusCode = 400;
      throw err;
    }
    const existing = await SystemSetting.findOne({ key: SETTING_KEY_EXPIRY_HOURS });
    const prev = existing ? existing.value : DEFAULT_EXPIRY_HOURS;
    await SystemSetting.findOneAndUpdate(
      { key: SETTING_KEY_EXPIRY_HOURS },
      {
        $set: {
          value: hours,
          description: 'Hours before a pending negotiation offer expires',
          updatedBy: adminUserId || null,
          effectiveFrom: new Date()
        },
        $push: {
          history: {
            previousValue: prev,
            newValue: hours,
            changedBy: adminUserId || null,
            changedByName: 'Administrator',
            reason: cleanReason,
            timestamp: new Date()
          }
        }
      },
      { upsert: true, new: true }
    );
    updates.offerExpiryHours = hours;
  }

  const current = await getNegotiationConfig();
  return { ...current, ...updates };
};

const resolveListedServicePrice = (service, provider, resolvedTag) => {
  let amount = Number(service?.price || 0);
  if (provider) {
    const providerOwnedServices =
      service?.provider && String(service.provider?._id || service.provider) === String(provider._id)
        ? [service]
        : [];
    const rateResult = resolveProviderStandardRate(provider, {
      categoryId: service?.category?._id || service?.category,
      tagId: resolvedTag?._id || resolvedTag,
      serviceId: service?._id,
      providerServices: providerOwnedServices
    });
    if (rateResult?.standardRate && Number.isFinite(rateResult.standardRate.amount) && rateResult.standardRate.amount > 0) {
      amount = rateResult.standardRate.amount;
    }
  }
  return Math.round(amount * 100) / 100;
};

const validateOfferAmount = (rawAmount, minAllowedPrice, originalListedPrice) => {
  const num = Number(rawAmount);
  if (!Number.isFinite(num) || num <= 0) {
    const err = new Error('Proposed offer amount must be a positive number greater than 0');
    err.statusCode = 400;
    throw err;
  }
  const rounded = Math.round(num * 100) / 100;
  if (rounded < minAllowedPrice) {
    const err = new Error(`Offer amount (₹${rounded}) cannot be below the minimum allowed price of ₹${minAllowedPrice}`);
    err.statusCode = 400;
    throw err;
  }
  if (rounded > originalListedPrice) {
    const err = new Error(`Offer amount (₹${rounded}) cannot exceed the original listed price of ₹${originalListedPrice}`);
    err.statusCode = 400;
    throw err;
  }
  return rounded;
};

const assertBookingNegotiable = async (bookingId, customerId) => {
  if (!bookingId) return null;
  const booking = await Booking.findById(bookingId);
  if (!booking) {
    const err = new Error('Booking not found');
    err.statusCode = 404;
    throw err;
  }
  if (customerId && toIdString(booking.customer) !== toIdString(customerId)) {
    const err = new Error('Access denied: You do not own this booking');
    err.statusCode = 403;
    throw err;
  }
  if (!['pending', 'accepted'].includes(booking.status)) {
    const err = new Error(`Price negotiation is not allowed for '${booking.status}' bookings`);
    err.statusCode = 409;
    throw err;
  }
  if (booking.paymentStatus === 'paid' || booking.paymentStatus === 'refunded') {
    const err = new Error(`Cannot negotiate price after payment status is '${booking.paymentStatus}'`);
    err.statusCode = 409;
    throw err;
  }
  return booking;
};

const applyAgreedPriceToBooking = async (negotiation) => {
  if (!negotiation?.booking) return null;
  if (negotiation.status !== 'accepted') {
    const err = new Error('Only accepted negotiations can be applied to a booking');
    err.statusCode = 409;
    throw err;
  }

  const agreedPrice = Number(negotiation.finalAgreedPrice);
  if (!Number.isFinite(agreedPrice) || agreedPrice <= 0) {
    const err = new Error('Final agreed price must be a valid positive amount');
    err.statusCode = 400;
    throw err;
  }

  const booking = await Booking.findById(negotiation.booking);
  if (!booking) {
    const err = new Error('Booking not found');
    err.statusCode = 404;
    throw err;
  }

  if (booking.negotiation && toIdString(booking.negotiation) !== toIdString(negotiation._id)) {
    const err = new Error('Booking is already linked to a different negotiation');
    err.statusCode = 409;
    throw err;
  }

  if (!['pending', 'accepted'].includes(booking.status) || ['paid', 'refunded'].includes(booking.paymentStatus)) {
    const err = new Error('Cannot apply negotiated price to a paid, refunded, in-progress, completed, or cancelled booking');
    err.statusCode = 409;
    throw err;
  }

  const tax = Number(booking.pricing?.tax || 0);
  const discount = Number(booking.pricing?.discount || 0);
  const newTotalAmount = Math.max(0, Math.round((agreedPrice + tax - discount) * 100) / 100);

  // Idempotent return if this exact agreed price is already synced on the booking
  if (
    toIdString(booking.negotiation) === toIdString(negotiation._id) &&
    booking.isNegotiated === true &&
    booking.negotiationStatus === 'agreed' &&
    Number(booking.negotiatedPrice) === agreedPrice &&
    Number(booking.pricing?.basePrice) === agreedPrice &&
    Number(booking.pricing?.totalAmount) === newTotalAmount
  ) {
    return booking;
  }

  const approvedParts = Number(booking.accounting?.customerApprovedPartsAmount || 0);
  const approvedLabour = Number(booking.accounting?.approvedLabourCharge || 0);
  const labourComm = Number(booking.accounting?.labourCommissionAmount ?? booking.labourCommissionAmount ?? 0);

  const serviceRate = Number(
    booking.accounting?.serviceCommissionRate ??
      booking.serviceCommissionRate ??
      booking.platformCommissionRate ??
      15
  );
  const serviceCommAmount = Math.round(agreedPrice * (serviceRate / 100) * 100) / 100;
  const totalPlatformCommission = Math.round((serviceCommAmount + labourComm) * 100) / 100;
  const commissionableAmount = Math.round((agreedPrice + approvedLabour) * 100) / 100;
  const totalCustomerPayable = Math.round((newTotalAmount + approvedParts + approvedLabour) * 100) / 100;
  const providerNet = Math.round((totalCustomerPayable - totalPlatformCommission) * 100) / 100;
  const preservedOriginalPrice = Number(
    booking.originalServicePrice || negotiation.originalListedPrice || booking.pricing?.basePrice || agreedPrice
  );

  const setFields = {
    negotiation: negotiation._id,
    negotiatedPrice: agreedPrice,
    isNegotiated: true,
    negotiationStatus: 'agreed',
    originalServicePrice: preservedOriginalPrice,
    'pricing.basePrice': agreedPrice,
    'pricing.tax': tax,
    'pricing.discount': discount,
    'pricing.totalAmount': newTotalAmount,
    commissionableAmount,
    serviceCommissionAmount: serviceCommAmount,
    totalPlatformCommission,
    platformCommissionAmount: totalPlatformCommission,
    providerNetEarning: providerNet,
    'accounting.originalServicePrice': Number(booking.accounting?.originalServicePrice || preservedOriginalPrice),
    'accounting.negotiation': negotiation._id,
    'accounting.negotiatedPrice': agreedPrice,
    'accounting.isNegotiated': true,
    'accounting.negotiationStatus': 'agreed',
    'accounting.totalCustomerPayable': totalCustomerPayable,
    'accounting.commissionableAmount': commissionableAmount,
    'accounting.serviceCommissionAmount': serviceCommAmount,
    'accounting.totalPlatformCommission': totalPlatformCommission,
    'accounting.platformCommissionAmount': totalPlatformCommission,
    'accounting.providerNetEarning': providerNet
  };

  if (booking.accounting?.serviceCommission) {
    setFields['accounting.serviceCommission.eligibleAmount'] = agreedPrice;
    setFields['accounting.serviceCommission.calculatedAmount'] = serviceCommAmount;
  }

  const updated = await Booking.findOneAndUpdate(
    {
      _id: booking._id,
      status: { $in: ['pending', 'accepted'] },
      paymentStatus: { $nin: ['paid', 'refunded'] }
    },
    { $set: setFields },
    { new: true }
  );

  if (!updated) {
    const err = new Error('Booking state changed concurrently or is no longer eligible for price update');
    err.statusCode = 409;
    throw err;
  }

  return updated;
};

/**
 * Idempotently apply an accepted negotiation's finalAgreedPrice to its linked booking
 */
const applyNegotiationToBooking = async (userId, callerRole, negotiationId, bookingId = null) => {
  const authUserId = assertValidUserId(userId);
  const neg = await PriceNegotiation.findById(negotiationId);
  if (!neg) {
    const err = new Error('Price negotiation not found');
    err.statusCode = 404;
    throw err;
  }

  if (callerRole === 'customer') {
    const customer = await Customer.findOne({ user: authUserId });
    if (!customer || toIdString(neg.customer) !== toIdString(customer._id)) {
      const err = new Error('Access denied: You do not own this negotiation');
      err.statusCode = 403;
      throw err;
    }
  } else if (callerRole === 'provider') {
    const provider = await Provider.findOne({ user: authUserId });
    if (!provider || toIdString(neg.provider) !== toIdString(provider._id)) {
      const err = new Error('Access denied: You do not own this negotiation');
      err.statusCode = 403;
      throw err;
    }
  } else {
    const err = new Error('Access denied');
    err.statusCode = 403;
    throw err;
  }

  if (!neg.booking) {
    const err = new Error('This negotiation is not linked to an existing booking');
    err.statusCode = 400;
    throw err;
  }

  if (bookingId && toIdString(neg.booking) !== toIdString(bookingId)) {
    const err = new Error('Negotiation does not belong to the specified booking');
    err.statusCode = 409;
    throw err;
  }

  const updatedBooking = await applyAgreedPriceToBooking(neg);
  return { negotiation: neg, booking: updatedBooking };
};

const sendNegotiationNotification = async ({ recipientUserIds, title, body, negotiation, eventType }) => {
  try {
    const ids = (recipientUserIds || []).filter(Boolean);
    if (ids.length === 0) return;
    await notificationService.sendNotification({
      recipientIds: ids,
      title,
      body,
      type: 'booking',
      data: {
        negotiationId: toIdString(negotiation._id),
        negotiationReference: negotiation.negotiationReference,
        bookingId: toIdString(negotiation.booking),
        eventType
      },
      bookingId: negotiation.booking || undefined,
      idempotencyKey: `neg_${eventType}_${negotiation._id}_${negotiation.offers?.length || 0}`
    });
  } catch (err) {
    console.warn('[NEGOTIATION_NOTIFICATION_WARN]', err.message);
  }
};

const expireIfNeeded = async (neg) => {
  if (!neg) return null;
  if (!['pending_provider', 'pending_customer'].includes(neg.status)) return neg;
  if (new Date(neg.expiresAt) > new Date()) return neg;

  const now = new Date();
  const expired = await PriceNegotiation.findOneAndUpdate(
    { _id: neg._id, status: neg.status },
    {
      $set: { status: 'expired' },
      $push: {
        offers: {
          round: neg.counterRoundsUsed,
          actorRole: 'system',
          action: 'expire',
          amount: neg.currentOfferAmount,
          message: 'Offer expired automatically',
          createdAt: now
        },
        auditLogs: {
          action: 'EXPIRED',
          actorRole: 'system',
          previousAmount: neg.currentOfferAmount,
          newAmount: neg.currentOfferAmount,
          note: 'Negotiation offer passed expiry timestamp',
          createdAt: now
        }
      }
    },
    { new: true }
  );

  if (expired?.booking) {
    await Booking.findByIdAndUpdate(expired.booking, { $set: { negotiationStatus: 'expired' } });
  }

  const [cust, prov] = await Promise.all([
    Customer.findById(neg.customer).select('user').lean(),
    Provider.findById(neg.provider).select('user').lean()
  ]);
  await sendNegotiationNotification({
    recipientUserIds: [cust?.user, prov?.user],
    title: `Offer Expired (${neg.negotiationReference})`,
    body: `The price negotiation offer of ₹${neg.currentOfferAmount} has expired.`,
    negotiation: expired || neg,
    eventType: 'offer_expired'
  });

  const err = new Error('This negotiation offer has expired');
  err.statusCode = 409;
  throw err;
};

/**
 * Submit initial price offer (Customer pre-booking or on own booking; Provider on assigned booking)
 */
const createOffer = async (userId, payload, callerRole = 'customer') => {
  const authUserId = assertValidUserId(userId);
  const { serviceId, providerId, tagId, bookingId, amount, message } = payload || {};

  let booking = null;
  let customer = null;

  if (bookingId) {
    booking = mongoose.Types.ObjectId.isValid(bookingId)
      ? await Booking.findById(bookingId)
      : await Booking.findOne({ bookingReference: String(bookingId).trim() });

    if (!booking) {
      const err = new Error('Booking not found');
      err.statusCode = 404;
      throw err;
    }

    if (!['pending', 'accepted'].includes(booking.status)) {
      const err = new Error(`Price negotiation is not allowed for '${booking.status}' bookings`);
      err.statusCode = 409;
      throw err;
    }
    if (booking.paymentStatus === 'paid' || booking.paymentStatus === 'refunded') {
      const err = new Error(`Cannot negotiate price after payment status is '${booking.paymentStatus}'`);
      err.statusCode = 409;
      throw err;
    }

    // Resolve customer authoritatively from booking.customer (supports Customer._id or legacy User._id)
    if (booking.customer) {
      customer = await Customer.findById(booking.customer);
      if (!customer) {
        customer = await Customer.findOne({ user: booking.customer });
      }
    }
    if (!customer) {
      const err = new Error('Linked customer profile not found for this booking');
      err.statusCode = 404;
      throw err;
    }

    if (callerRole === 'customer' && toIdString(customer.user) !== authUserId) {
      const err = new Error('Access denied: You do not own this booking');
      err.statusCode = 403;
      throw err;
    }
  } else {
    if (callerRole === 'provider') {
      const err = new Error('Booking ID is required for provider-initiated price negotiation');
      err.statusCode = 400;
      throw err;
    }
    customer = await Customer.findOne({ user: authUserId });
    if (!customer) {
      const err = new Error('Customer profile not found');
      err.statusCode = 404;
      throw err;
    }
  }

  const resolvedServiceId = serviceId || booking?.service;
  const resolvedProviderId = providerId || booking?.provider;
  const resolvedTagId = tagId || booking?.tag || null;

  if (!resolvedServiceId || !resolvedProviderId) {
    const err = new Error('Service ID and Provider ID are required to start price negotiation');
    err.statusCode = 400;
    throw err;
  }

  const [service, provider, resolvedTag] = await Promise.all([
    Service.findById(resolvedServiceId).populate('category'),
    Provider.findById(resolvedProviderId),
    resolvedTagId ? ServiceTag.findById(resolvedTagId) : Promise.resolve(null)
  ]);

  if (!service || !service.isActive) {
    const err = new Error('Service not found or inactive');
    err.statusCode = 404;
    throw err;
  }
  if (!provider || provider.isDeleted) {
    const err = new Error('Provider not found or unavailable');
    err.statusCode = 404;
    throw err;
  }

  if (callerRole === 'provider') {
    const callerProvider = await Provider.findOne({ user: authUserId });
    if (!callerProvider || toIdString(callerProvider._id) !== toIdString(provider._id)) {
      const err = new Error('Access denied: You are not assigned to this booking');
      err.statusCode = 403;
      throw err;
    }
  }

  const category = service.category;
  const isBargainingAllowed = Boolean(service.allowNegotiation || category?.allowNegotiation);
  if (!isBargainingAllowed) {
    const err = new Error('Price negotiation is disabled for this service');
    err.statusCode = 403;
    throw err;
  }
  if (provider.acceptsNegotiation === false) {
    const err = new Error('This provider has opted out of price negotiations');
    err.statusCode = 403;
    throw err;
  }

  // Prevent duplicate active or already-accepted negotiation on same booking or triple
  const activeQuery = booking
    ? { booking: booking._id, status: { $in: ['pending_provider', 'pending_customer', 'accepted'] } }
    : { customer: customer._id, provider: provider._id, service: service._id, booking: null, status: { $in: ['pending_provider', 'pending_customer'] } };
  const duplicate = await PriceNegotiation.findOne(activeQuery);
  if (duplicate) {
    const err = new Error(
      duplicate.status === 'accepted'
        ? 'A final price has already been agreed for this booking'
        : 'An active price negotiation already exists for this request'
    );
    err.statusCode = 409;
    throw err;
  }

  const originalListedPrice = resolveListedServicePrice(service, provider, resolvedTag);
  if (!Number.isFinite(originalListedPrice) || originalListedPrice <= 0) {
    const err = new Error('Unable to determine valid listed price for this service');
    err.statusCode = 400;
    throw err;
  }

  const minAllowedPrice = Math.max(
    1,
    Number(service.minNegotiationPrice || category?.minNegotiationPrice || 1)
  );
  const validatedOffer = validateOfferAmount(amount, minAllowedPrice, originalListedPrice);

  const { maxCounterRounds, offerExpiryHours } = await getNegotiationConfig();
  const expiresAt = new Date(Date.now() + offerExpiryHours * 60 * 60 * 1000);
  const cleanMessage = String(message || '').trim().slice(0, 500);
  const isProviderInitiated = callerRole === 'provider';

  const negotiation = await PriceNegotiation.create({
    negotiationReference: generateNegotiationReference(),
    booking: booking?._id || null,
    customer: customer._id,
    provider: provider._id,
    service: service._id,
    category: category._id,
    tag: resolvedTag?._id || null,
    originalListedPrice,
    minAllowedPrice,
    currentOfferAmount: validatedOffer,
    currentOfferedBy: isProviderInitiated ? 'provider' : 'customer',
    status: isProviderInitiated ? 'pending_customer' : 'pending_provider',
    counterRoundsUsed: 0,
    maxCounterRounds,
    expiresAt,
    offers: [
      {
        round: 0,
        actorRole: isProviderInitiated ? 'provider' : 'customer',
        actorUser: userId,
        action: 'initial_offer',
        amount: validatedOffer,
        message: cleanMessage,
        createdAt: new Date()
      }
    ],
    auditLogs: [
      {
        action: 'INITIAL_OFFER_SUBMITTED',
        actorRole: isProviderInitiated ? 'provider' : 'customer',
        actorUser: userId,
        previousAmount: originalListedPrice,
        newAmount: validatedOffer,
        note: cleanMessage || `${isProviderInitiated ? 'Provider' : 'Customer'} initiated price negotiation`,
        createdAt: new Date()
      }
    ]
  });

  if (booking) {
    booking.negotiation = negotiation._id;
    booking.negotiationStatus = 'pending';
    await booking.save();
  }

  await sendNegotiationNotification({
    recipientUserIds: [isProviderInitiated ? customer.user : provider.user],
    title: `New Price Offer: ₹${validatedOffer}`,
    body: isProviderInitiated
      ? `Provider offered ₹${validatedOffer} (listed ₹${originalListedPrice}) for ${service.name}.`
      : `A customer offered ₹${validatedOffer} (listed ₹${originalListedPrice}) for ${service.name}.`,
    negotiation,
    eventType: isProviderInitiated ? 'provider_offer' : 'customer_offer'
  });

  return PriceNegotiation.findById(negotiation._id)
    .populate('customer', 'user')
    .populate('provider', 'businessName user')
    .populate('service', 'name price allowNegotiation')
    .populate('category', 'name allowNegotiation');
};

/**
 * Provider accepts, counters, or rejects a customer's offer
 */
const providerRespond = async (userId, negotiationId, { action, amount, message }) => {
  const provider = await Provider.findOne({ user: userId });
  if (!provider) {
    const err = new Error('Provider profile not found');
    err.statusCode = 404;
    throw err;
  }

  const neg = await PriceNegotiation.findById(negotiationId);
  if (!neg) {
    const err = new Error('Price negotiation not found');
    err.statusCode = 404;
    throw err;
  }
  if (toIdString(neg.provider) !== toIdString(provider._id)) {
    const err = new Error('Access denied: You do not own this negotiation');
    err.statusCode = 403;
    throw err;
  }

  await expireIfNeeded(neg);

  if (neg.status !== 'pending_provider') {
    const err = new Error(`Cannot perform '${action}' when negotiation status is '${neg.status}'`);
    err.statusCode = 409;
    throw err;
  }

  if (neg.booking) {
    await assertBookingNegotiable(neg.booking, null);
  }

  const now = new Date();
  const cleanMessage = String(message || '').trim().slice(0, 500);
  const customer = await Customer.findById(neg.customer).select('user').lean();

  if (action === 'accept') {
    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_provider' },
      {
        $set: {
          status: 'accepted',
          finalAgreedPrice: neg.currentOfferAmount,
          acceptedBy: 'provider',
          acceptedAt: now
        },
        $push: {
          offers: {
            round: neg.counterRoundsUsed,
            actorRole: 'provider',
            actorUser: userId,
            action: 'accept',
            amount: neg.currentOfferAmount,
            message: cleanMessage || 'Offer accepted',
            createdAt: now
          },
          auditLogs: {
            action: 'PROVIDER_ACCEPTED',
            actorRole: 'provider',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: neg.currentOfferAmount,
            note: cleanMessage || 'Provider accepted customer offer',
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }

    await applyAgreedPriceToBooking(updated);
    await sendNegotiationNotification({
      recipientUserIds: [customer?.user],
      title: `Offer Accepted: ₹${updated.finalAgreedPrice}`,
      body: `Provider accepted your offer of ₹${updated.finalAgreedPrice}. Negotiation completed.`,
      negotiation: updated,
      eventType: 'provider_accepted'
    });
    return updated;
  }

  if (action === 'counter') {
    if (neg.counterRoundsUsed >= neg.maxCounterRounds) {
      const err = new Error(`Maximum counter-offer limit (${neg.maxCounterRounds} rounds) has been reached`);
      err.statusCode = 400;
      throw err;
    }
    const validatedCounter = validateOfferAmount(amount, neg.minAllowedPrice, neg.originalListedPrice);
    const { offerExpiryHours } = await getNegotiationConfig();
    const nextExpiry = new Date(Date.now() + offerExpiryHours * 60 * 60 * 1000);
    const nextRound = neg.counterRoundsUsed + 1;

    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_provider', counterRoundsUsed: neg.counterRoundsUsed },
      {
        $set: {
          status: 'pending_customer',
          currentOfferAmount: validatedCounter,
          currentOfferedBy: 'provider',
          counterRoundsUsed: nextRound,
          expiresAt: nextExpiry
        },
        $push: {
          offers: {
            round: nextRound,
            actorRole: 'provider',
            actorUser: userId,
            action: 'counter_offer',
            amount: validatedCounter,
            message: cleanMessage,
            createdAt: now
          },
          auditLogs: {
            action: 'PROVIDER_COUNTER_OFFER',
            actorRole: 'provider',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: validatedCounter,
            note: cleanMessage || `Counter offer round ${nextRound}`,
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }

    await sendNegotiationNotification({
      recipientUserIds: [customer?.user],
      title: `Counter Offer Received: ₹${validatedCounter}`,
      body: `Provider sent a counter offer of ₹${validatedCounter}.`,
      negotiation: updated,
      eventType: 'provider_countered'
    });
    return updated;
  }

  if (action === 'reject') {
    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_provider' },
      {
        $set: {
          status: 'rejected',
          rejectedBy: 'provider',
          rejectedAt: now,
          rejectionReason: cleanMessage
        },
        $push: {
          offers: {
            round: neg.counterRoundsUsed,
            actorRole: 'provider',
            actorUser: userId,
            action: 'reject',
            amount: neg.currentOfferAmount,
            message: cleanMessage || 'Offer rejected',
            createdAt: now
          },
          auditLogs: {
            action: 'PROVIDER_REJECTED',
            actorRole: 'provider',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: neg.currentOfferAmount,
            note: cleanMessage || 'Provider rejected offer',
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }

    if (updated.booking) {
      await Booking.findByIdAndUpdate(updated.booking, { $set: { negotiationStatus: 'rejected' } });
    }

    await sendNegotiationNotification({
      recipientUserIds: [customer?.user],
      title: `Offer Rejected (${neg.negotiationReference})`,
      body: `Provider declined the offer of ₹${neg.currentOfferAmount}.`,
      negotiation: updated,
      eventType: 'provider_rejected'
    });
    return updated;
  }

  const err = new Error('Invalid provider action. Must be accept, counter, or reject');
  err.statusCode = 400;
  throw err;
};

/**
 * Customer accepts, counters, rejects, or withdraws a negotiation
 */
const customerRespond = async (userId, negotiationId, { action, amount, message }) => {
  const customer = await Customer.findOne({ user: userId });
  if (!customer) {
    const err = new Error('Customer profile not found');
    err.statusCode = 404;
    throw err;
  }

  const neg = await PriceNegotiation.findById(negotiationId);
  if (!neg) {
    const err = new Error('Price negotiation not found');
    err.statusCode = 404;
    throw err;
  }
  if (toIdString(neg.customer) !== toIdString(customer._id)) {
    const err = new Error('Access denied: You do not own this negotiation');
    err.statusCode = 403;
    throw err;
  }

  await expireIfNeeded(neg);

  if (neg.booking) {
    await assertBookingNegotiable(neg.booking, customer._id);
  }

  const now = new Date();
  const cleanMessage = String(message || '').trim().slice(0, 500);
  const provider = await Provider.findById(neg.provider).select('user').lean();

  if (action === 'withdraw') {
    if (!['pending_provider', 'pending_customer'].includes(neg.status)) {
      const err = new Error(`Cannot withdraw negotiation in '${neg.status}' status`);
      err.statusCode = 409;
      throw err;
    }
    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: neg.status },
      {
        $set: { status: 'withdrawn', withdrawnAt: now },
        $push: {
          offers: {
            round: neg.counterRoundsUsed,
            actorRole: 'customer',
            actorUser: userId,
            action: 'withdraw',
            amount: neg.currentOfferAmount,
            message: cleanMessage || 'Offer withdrawn by customer',
            createdAt: now
          },
          auditLogs: {
            action: 'CUSTOMER_WITHDRAWN',
            actorRole: 'customer',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: neg.currentOfferAmount,
            note: cleanMessage || 'Customer withdrew negotiation',
            createdAt: now
          }
        }
      },
      { new: true }
    );
    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }
    if (updated.booking) {
      await Booking.findByIdAndUpdate(updated.booking, { $set: { negotiationStatus: 'withdrawn' } });
    }
    return updated;
  }

  if (neg.status !== 'pending_customer') {
    const err = new Error(`Cannot perform '${action}' when negotiation status is '${neg.status}'`);
    err.statusCode = 409;
    throw err;
  }

  if (action === 'accept') {
    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_customer' },
      {
        $set: {
          status: 'accepted',
          finalAgreedPrice: neg.currentOfferAmount,
          acceptedBy: 'customer',
          acceptedAt: now
        },
        $push: {
          offers: {
            round: neg.counterRoundsUsed,
            actorRole: 'customer',
            actorUser: userId,
            action: 'accept',
            amount: neg.currentOfferAmount,
            message: cleanMessage || 'Counter offer accepted',
            createdAt: now
          },
          auditLogs: {
            action: 'CUSTOMER_ACCEPTED_COUNTER',
            actorRole: 'customer',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: neg.currentOfferAmount,
            note: cleanMessage || 'Customer accepted counter offer',
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }

    await applyAgreedPriceToBooking(updated);
    await sendNegotiationNotification({
      recipientUserIds: [provider?.user],
      title: `Counter Offer Accepted: ₹${updated.finalAgreedPrice}`,
      body: `Customer accepted your counter offer of ₹${updated.finalAgreedPrice}. Negotiation completed.`,
      negotiation: updated,
      eventType: 'customer_accepted'
    });
    return updated;
  }

  if (action === 'counter') {
    if (neg.counterRoundsUsed >= neg.maxCounterRounds) {
      const err = new Error(`Maximum counter-offer limit (${neg.maxCounterRounds} rounds) has been reached`);
      err.statusCode = 400;
      throw err;
    }
    const validatedCounter = validateOfferAmount(amount, neg.minAllowedPrice, neg.originalListedPrice);
    const { offerExpiryHours } = await getNegotiationConfig();
    const nextExpiry = new Date(Date.now() + offerExpiryHours * 60 * 60 * 1000);
    const nextRound = neg.counterRoundsUsed + 1;

    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_customer', counterRoundsUsed: neg.counterRoundsUsed },
      {
        $set: {
          status: 'pending_provider',
          currentOfferAmount: validatedCounter,
          currentOfferedBy: 'customer',
          counterRoundsUsed: nextRound,
          expiresAt: nextExpiry
        },
        $push: {
          offers: {
            round: nextRound,
            actorRole: 'customer',
            actorUser: userId,
            action: 'counter_offer',
            amount: validatedCounter,
            message: cleanMessage,
            createdAt: now
          },
          auditLogs: {
            action: 'CUSTOMER_COUNTER_OFFER',
            actorRole: 'customer',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: validatedCounter,
            note: cleanMessage || `Counter offer round ${nextRound}`,
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }

    await sendNegotiationNotification({
      recipientUserIds: [provider?.user],
      title: `New Counter Offer: ₹${validatedCounter}`,
      body: `Customer sent a counter offer of ₹${validatedCounter}.`,
      negotiation: updated,
      eventType: 'customer_countered'
    });
    return updated;
  }

  if (action === 'reject') {
    const updated = await PriceNegotiation.findOneAndUpdate(
      { _id: neg._id, status: 'pending_customer' },
      {
        $set: {
          status: 'rejected',
          rejectedBy: 'customer',
          rejectedAt: now,
          rejectionReason: cleanMessage
        },
        $push: {
          offers: {
            round: neg.counterRoundsUsed,
            actorRole: 'customer',
            actorUser: userId,
            action: 'reject',
            amount: neg.currentOfferAmount,
            message: cleanMessage || 'Counter offer declined',
            createdAt: now
          },
          auditLogs: {
            action: 'CUSTOMER_REJECTED',
            actorRole: 'customer',
            actorUser: userId,
            previousAmount: neg.currentOfferAmount,
            newAmount: neg.currentOfferAmount,
            note: cleanMessage || 'Customer declined counter offer',
            createdAt: now
          }
        }
      },
      { new: true }
    );

    if (!updated) {
      const err = new Error('Negotiation state changed concurrently. Please refresh.');
      err.statusCode = 409;
      throw err;
    }
    if (updated.booking) {
      await Booking.findByIdAndUpdate(updated.booking, { $set: { negotiationStatus: 'rejected' } });
    }
    return updated;
  }

  const err = new Error('Invalid customer action. Must be accept, counter, reject, or withdraw');
  err.statusCode = 400;
  throw err;
};

const getCustomerNegotiations = async (userId, query = {}) => {
  const customer = await Customer.findOne({ user: userId });
  if (!customer) {
    const err = new Error('Customer profile not found');
    err.statusCode = 404;
    throw err;
  }
  const filter = { customer: customer._id };
  if (query.status) filter.status = query.status;
  if (query.bookingId) {
    filter.booking = query.bookingId;
  } else {
    if (query.unlinkedOnly === true || query.unlinkedOnly === 'true') {
      filter.booking = null;
    }
    if (query.providerId) filter.provider = query.providerId;
    if (query.serviceId) filter.service = query.serviceId;
  }

  return PriceNegotiation.find(filter)
    .populate('provider', 'businessName rating')
    .populate('service', 'name price allowNegotiation')
    .populate('category', 'name allowNegotiation')
    .populate('booking', 'bookingReference status paymentStatus pricing')
    .sort({ updatedAt: -1 })
    .lean();
};

const getProviderNegotiations = async (userId, query = {}) => {
  const provider = await Provider.findOne({ user: userId });
  if (!provider) {
    const err = new Error('Provider profile not found');
    err.statusCode = 404;
    throw err;
  }
  const filter = { provider: provider._id };
  if (query.status) filter.status = query.status;
  if (query.bookingId) {
    filter.booking = query.bookingId;
  } else if (query.unlinkedOnly === true || query.unlinkedOnly === 'true') {
    filter.booking = null;
  }

  const [items, pendingCount] = await Promise.all([
    PriceNegotiation.find(filter)
      .populate({
        path: 'customer',
        select: 'user',
        populate: { path: 'user', select: 'name phone email' }
      })
      .populate('service', 'name price allowNegotiation')
      .populate('category', 'name allowNegotiation')
      .populate('booking', 'bookingReference status scheduledDate scheduledTimeSlot address paymentStatus pricing')
      .sort({ updatedAt: -1 })
      .lean(),
    PriceNegotiation.countDocuments({ provider: provider._id, status: 'pending_provider' })
  ]);

  return { negotiations: items, pendingCount, acceptsNegotiation: provider.acceptsNegotiation !== false };
};

const getNegotiationById = async (userId, role, negotiationId) => {
  const neg = await PriceNegotiation.findById(negotiationId)
    .populate({ path: 'customer', select: 'user', populate: { path: 'user', select: 'name phone email' } })
    .populate({ path: 'provider', select: 'businessName user rating', populate: { path: 'user', select: 'name phone' } })
    .populate('service', 'name price allowNegotiation')
    .populate('category', 'name allowNegotiation')
    .populate('booking', 'bookingReference status scheduledDate scheduledTimeSlot address paymentStatus pricing');

  if (!neg) {
    const err = new Error('Price negotiation not found');
    err.statusCode = 404;
    throw err;
  }

  if (role === 'customer') {
    const customer = await Customer.findOne({ user: userId }).select('_id').lean();
    if (!customer || toIdString(neg.customer) !== toIdString(customer._id)) {
      const err = new Error('Access denied');
      err.statusCode = 403;
      throw err;
    }
  } else if (role === 'provider') {
    const provider = await Provider.findOne({ user: userId }).select('_id').lean();
    if (!provider || toIdString(neg.provider) !== toIdString(provider._id)) {
      const err = new Error('Access denied');
      err.statusCode = 403;
      throw err;
    }
  }

  return neg;
};

const providerToggleNegotiation = async (userId, acceptsNegotiation) => {
  const provider = await Provider.findOneAndUpdate(
    { user: userId },
    { $set: { acceptsNegotiation: Boolean(acceptsNegotiation) } },
    { new: true }
  ).select('businessName acceptsNegotiation');
  if (!provider) {
    const err = new Error('Provider profile not found');
    err.statusCode = 404;
    throw err;
  }
  return provider;
};

const adminListNegotiations = async (query = {}) => {
  const filter = {};
  if (query.status) filter.status = query.status;
  if (query.customerId && mongoose.Types.ObjectId.isValid(query.customerId)) filter.customer = query.customerId;
  if (query.providerId && mongoose.Types.ObjectId.isValid(query.providerId)) filter.provider = query.providerId;
  if (query.dateFrom || query.dateTo) {
    filter.createdAt = {};
    if (query.dateFrom) filter.createdAt.$gte = new Date(query.dateFrom);
    if (query.dateTo) filter.createdAt.$lte = new Date(query.dateTo);
  }

  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.max(1, Math.min(100, parseInt(query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [negotiations, total, config] = await Promise.all([
    PriceNegotiation.find(filter)
      .populate({ path: 'customer', select: 'user', populate: { path: 'user', select: 'name email phone' } })
      .populate({ path: 'provider', select: 'businessName user', populate: { path: 'user', select: 'name phone' } })
      .populate('service', 'name price allowNegotiation')
      .populate('category', 'name allowNegotiation')
      .populate('booking', 'bookingReference status paymentStatus pricing')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    PriceNegotiation.countDocuments(filter),
    getNegotiationConfig()
  ]);

  return {
    negotiations,
    config,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 }
  };
};

const adminAdjustNegotiation = async (adminUserId, negotiationId, { finalAgreedPrice, reason }) => {
  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 5) {
    const err = new Error('A detailed audit reason (minimum 5 characters) is required for admin price adjustment');
    err.statusCode = 400;
    throw err;
  }
  const neg = await PriceNegotiation.findById(negotiationId);
  if (!neg) {
    const err = new Error('Price negotiation not found');
    err.statusCode = 404;
    throw err;
  }
  const adjusted = validateOfferAmount(finalAgreedPrice, 1, neg.originalListedPrice);
  const prevAmount = neg.finalAgreedPrice ?? neg.currentOfferAmount;
  const now = new Date();

  const updated = await PriceNegotiation.findByIdAndUpdate(
    neg._id,
    {
      $set: {
        status: 'accepted',
        finalAgreedPrice: adjusted,
        currentOfferAmount: adjusted,
        acceptedBy: neg.acceptedBy || 'provider',
        acceptedAt: neg.acceptedAt || now
      },
      $push: {
        offers: {
          round: neg.counterRoundsUsed,
          actorRole: 'admin',
          actorUser: adminUserId,
          action: 'admin_adjust',
          amount: adjusted,
          message: cleanReason,
          createdAt: now
        },
        auditLogs: {
          action: 'ADMIN_PRICE_ADJUSTMENT',
          actorRole: 'admin',
          actorUser: adminUserId,
          previousAmount: prevAmount,
          newAmount: adjusted,
          note: cleanReason,
          createdAt: now
        }
      }
    },
    { new: true }
  );

  if (updated.booking) {
    await applyAgreedPriceToBooking(updated);
  }
  return updated;
};

const adminToggleEntityNegotiation = async (entityType, entityId, { allowNegotiation, minNegotiationPrice }) => {
  const Model = entityType === 'category' ? Category : Service;
  const updateFields = { allowNegotiation: Boolean(allowNegotiation) };
  if (minNegotiationPrice !== undefined) {
    updateFields.minNegotiationPrice = minNegotiationPrice === null || minNegotiationPrice === '' ? null : Number(minNegotiationPrice);
  }
  const updated = await Model.findByIdAndUpdate(entityId, { $set: updateFields }, { new: true });
  if (!updated) {
    const err = new Error(`${entityType} not found`);
    err.statusCode = 404;
    throw err;
  }
  return updated;
};

module.exports = {
  getNegotiationConfig,
  updateNegotiationConfig,
  createOffer,
  providerRespond,
  customerRespond,
  getCustomerNegotiations,
  getProviderNegotiations,
  getNegotiationById,
  applyNegotiationToBooking,
  providerToggleNegotiation,
  adminListNegotiations,
  adminAdjustNegotiation,
  adminToggleEntityNegotiation
};
