const express = require('express');
const webhookController = require('../controllers/webhookController');

const router = express.Router();

// Use express.raw() so HMAC-SHA256 verification receives the exact raw JSON bytes
router.post(
  '/razorpay',
  express.raw({ type: 'application/json', limit: '2mb' }),
  webhookController.handleRazorpayWebhook
);

module.exports = router;
