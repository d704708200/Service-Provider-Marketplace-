const mongoose = require('mongoose');

const offerEntrySchema = new mongoose.Schema(
  {
    round: {
      type: Number,
      required: true,
      min: 0
    },
    actorRole: {
      type: String,
      enum: ['customer', 'provider', 'admin', 'system'],
      required: true
    },
    actorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    action: {
      type: String,
      enum: ['initial_offer', 'counter_offer', 'accept', 'reject', 'withdraw', 'expire', 'admin_adjust'],
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: 0
    },
    message: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const auditLogEntrySchema = new mongoose.Schema(
  {
    action: {
      type: String,
      required: true,
      trim: true
    },
    actorRole: {
      type: String,
      enum: ['customer', 'provider', 'admin', 'system'],
      required: true
    },
    actorUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    previousAmount: {
      type: Number,
      default: null
    },
    newAmount: {
      type: Number,
      default: null
    },
    note: {
      type: String,
      trim: true,
      maxlength: 500,
      default: ''
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  { _id: true }
);

const priceNegotiationSchema = new mongoose.Schema(
  {
    negotiationReference: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      default: null,
      index: true
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Provider',
      required: true,
      index: true
    },
    service: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Service',
      required: true
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: true
    },
    tag: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ServiceTag',
      default: null
    },
    originalListedPrice: {
      type: Number,
      required: true,
      min: 1
    },
    minAllowedPrice: {
      type: Number,
      default: 1,
      min: 1
    },
    currentOfferAmount: {
      type: Number,
      required: true,
      min: 1
    },
    currentOfferedBy: {
      type: String,
      enum: ['customer', 'provider'],
      required: true
    },
    finalAgreedPrice: {
      type: Number,
      default: null,
      min: 1
    },
    status: {
      type: String,
      enum: ['pending_provider', 'pending_customer', 'accepted', 'rejected', 'withdrawn', 'expired'],
      default: 'pending_provider',
      index: true
    },
    counterRoundsUsed: {
      type: Number,
      default: 0,
      min: 0
    },
    maxCounterRounds: {
      type: Number,
      default: 3,
      min: 1
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true
    },
    acceptedBy: {
      type: String,
      enum: ['customer', 'provider', null],
      default: null
    },
    acceptedAt: {
      type: Date,
      default: null
    },
    rejectedBy: {
      type: String,
      enum: ['customer', 'provider', 'admin', null],
      default: null
    },
    rejectedAt: {
      type: Date,
      default: null
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: ''
    },
    withdrawnAt: {
      type: Date,
      default: null
    },
    offers: {
      type: [offerEntrySchema],
      default: []
    },
    auditLogs: {
      type: [auditLogEntrySchema],
      default: []
    }
  },
  {
    timestamps: true
  }
);

priceNegotiationSchema.index({ customer: 1, status: 1, createdAt: -1 });
priceNegotiationSchema.index({ provider: 1, status: 1, createdAt: -1 });
priceNegotiationSchema.index({ booking: 1, status: 1 });

const PriceNegotiation = mongoose.model('PriceNegotiation', priceNegotiationSchema);

module.exports = PriceNegotiation;
