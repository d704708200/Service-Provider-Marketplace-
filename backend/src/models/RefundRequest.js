const mongoose = require('mongoose');

const REFUND_STATUSES = [
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PROCESSING',
  'PROCESSED',
  'REJECTED',
  'FAILED'
];

const CUSTOMER_REFUND_REASONS = [
  { code: 'PROVIDER_CANCELLED', label: 'Provider cancelled my booking.' },
  { code: 'SERVICE_NOT_PROVIDED', label: 'Service was not provided.' },
  { code: 'PAYMENT_RETURN_NEEDED', label: 'I need the payment returned.' },
  { code: 'OTHER', label: 'Other.' }
];

const refundRequestSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true
    },
    customerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true
    },
    providerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Provider',
      default: null
    },
    originalPaymentId: {
      type: String,
      trim: true,
      default: null
    },
    razorpayPaymentId: {
      type: String,
      required: true,
      trim: true
    },
    originalAmount: {
      type: Number,
      required: true,
      min: 0
    },
    eligibleAmount: {
      type: Number,
      required: true,
      min: 0
    },
    requestedAmount: {
      type: Number,
      required: true,
      min: 0
    },
    approvedAmount: {
      type: Number,
      default: null,
      min: 0
    },
    refundReasonCode: {
      type: String,
      enum: CUSTOMER_REFUND_REASONS.map((r) => r.code),
      required: true
    },
    refundReason: {
      type: String,
      required: true,
      trim: true
    },
    refundAdditionalDetails: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null
    },
    refundStatus: {
      type: String,
      enum: REFUND_STATUSES,
      default: 'REQUESTED'
    },
    requestedAt: {
      type: Date,
      default: Date.now
    },
    reviewedAt: {
      type: Date,
      default: null
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null
    },
    razorpayRefundId: {
      type: String,
      trim: true,
      default: null
    },
    processedAt: {
      type: Date,
      default: null
    },
    failureReason: {
      type: String,
      trim: true,
      default: null
    },
    auditTrail: [
      {
        status: {
          type: String,
          enum: REFUND_STATUSES,
          required: true
        },
        action: {
          type: String,
          required: true,
          trim: true
        },
        actorRole: {
          type: String,
          enum: ['CUSTOMER', 'ADMIN', 'SYSTEM', 'WEBHOOK'],
          required: true
        },
        actorId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'User',
          default: null
        },
        amount: {
          type: Number,
          default: null
        },
        razorpayRefundId: {
          type: String,
          default: null
        },
        note: {
          type: String,
          trim: true,
          default: null
        },
        timestamp: {
          type: Date,
          default: Date.now
        }
      }
    ]
  },
  {
    timestamps: true
  }
);

// Prevent duplicate active or completed refund requests for the same booking
refundRequestSchema.index(
  { bookingId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      refundStatus: { $in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'PROCESSING', 'PROCESSED'] }
    }
  }
);
refundRequestSchema.index({ customerId: 1, createdAt: -1 });
refundRequestSchema.index({ refundStatus: 1, createdAt: -1 });
refundRequestSchema.index({ razorpayPaymentId: 1 });
refundRequestSchema.index({ razorpayRefundId: 1 }, { sparse: true });

module.exports = mongoose.model('RefundRequest', refundRequestSchema);
module.exports.REFUND_STATUSES = REFUND_STATUSES;
module.exports.CUSTOMER_REFUND_REASONS = CUSTOMER_REFUND_REASONS;
