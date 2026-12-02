const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema(
  {
    provider: {
      type: String,
      required: true,
      enum: ['razorpay'],
      default: 'razorpay'
    },
    eventId: {
      type: String,
      required: true,
      trim: true
    },
    event: {
      type: String,
      required: true,
      trim: true
    },
    entityType: {
      type: String,
      enum: ['customer_booking', 'customer_spare_parts', 'provider_commission', 'unknown'],
      default: 'unknown'
    },
    orderId: {
      type: String,
      trim: true,
      default: null
    },
    paymentId: {
      type: String,
      trim: true,
      default: null
    },
    refundId: {
      type: String,
      trim: true,
      default: null
    },
    status: {
      type: String,
      enum: ['processing', 'processed', 'ignored', 'failed'],
      default: 'processing'
    },
    attempts: {
      type: Number,
      default: 1,
      min: 1
    },
    result: {
      type: mongoose.Schema.Types.Mixed,
      default: null
    },
    lastError: {
      type: String,
      default: null
    },
    processedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

webhookEventSchema.index({ provider: 1, eventId: 1 }, { unique: true });
webhookEventSchema.index({ orderId: 1 });
webhookEventSchema.index({ paymentId: 1 });

module.exports = mongoose.model('WebhookEvent', webhookEventSchema);
