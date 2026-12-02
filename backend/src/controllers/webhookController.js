const razorpayWebhookService = require('../services/razorpayWebhookService');

/**
 * Shared Razorpay Webhook Handler
 * Handles Customer booking payments, Customer spare parts payments,
 * Provider commission payments, payment failures, and refunds.
 */
const handleRazorpayWebhook = async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'];
    const result = await razorpayWebhookService.processRazorpayWebhook({
      rawBody: req.body,
      signature,
      headers: req.headers
    });

    return res.status(200).json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        message: err.message
      });
    }
    return next(err);
  }
};

module.exports = {
  handleRazorpayWebhook
};
