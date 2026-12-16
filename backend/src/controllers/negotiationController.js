const negotiationService = require('../services/negotiationService');

const sendSuccess = (res, data, message, statusCode = 200) =>
  res.status(statusCode).json({ success: true, message, data });

const createOffer = async (req, res, next) => {
  try {
    const negotiation = await negotiationService.createOffer(
      req.user.userId,
      req.body,
      req.user.role
    );
    return sendSuccess(res, negotiation, 'Price offer submitted successfully', 201);
  } catch (err) {
    next(err);
  }
};

const getCustomerNegotiations = async (req, res, next) => {
  try {
    const negotiations = await negotiationService.getCustomerNegotiations(req.user.userId, req.query);
    return sendSuccess(res, negotiations, 'Customer negotiations retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const customerRespond = async (req, res, next) => {
  try {
    const negotiation = await negotiationService.customerRespond(
      req.user.userId,
      req.params.id,
      req.body
    );
    return sendSuccess(res, negotiation, 'Negotiation updated successfully');
  } catch (err) {
    next(err);
  }
};

const getProviderNegotiations = async (req, res, next) => {
  try {
    const data = await negotiationService.getProviderNegotiations(req.user.userId, req.query);
    return sendSuccess(res, data, 'Provider negotiations retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const providerRespond = async (req, res, next) => {
  try {
    const negotiation = await negotiationService.providerRespond(
      req.user.userId,
      req.params.id,
      req.body
    );
    return sendSuccess(res, negotiation, 'Negotiation response recorded successfully');
  } catch (err) {
    next(err);
  }
};

const providerToggleNegotiation = async (req, res, next) => {
  try {
    const provider = await negotiationService.providerToggleNegotiation(
      req.user.userId,
      req.body.acceptsNegotiation
    );
    return sendSuccess(res, provider, 'Provider negotiation preference updated');
  } catch (err) {
    next(err);
  }
};

const getNegotiationById = async (req, res, next) => {
  try {
    const negotiation = await negotiationService.getNegotiationById(
      req.user.userId,
      req.user.role,
      req.params.id
    );
    return sendSuccess(res, negotiation, 'Negotiation details retrieved');
  } catch (err) {
    next(err);
  }
};

const getConfig = async (req, res, next) => {
  try {
    const config = await negotiationService.getNegotiationConfig();
    return sendSuccess(res, config, 'Negotiation configuration retrieved');
  } catch (err) {
    next(err);
  }
};

const updateConfig = async (req, res, next) => {
  try {
    const config = await negotiationService.updateNegotiationConfig(req.user.userId, req.body);
    return sendSuccess(res, config, 'Negotiation configuration updated');
  } catch (err) {
    next(err);
  }
};

const adminListNegotiations = async (req, res, next) => {
  try {
    const result = await negotiationService.adminListNegotiations(req.query);
    return sendSuccess(res, result, 'All negotiations retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const adminAdjustNegotiation = async (req, res, next) => {
  try {
    const updated = await negotiationService.adminAdjustNegotiation(
      req.user.userId,
      req.params.id,
      req.body
    );
    return sendSuccess(res, updated, 'Negotiation price adjusted by admin');
  } catch (err) {
    next(err);
  }
};

const adminToggleCategoryNegotiation = async (req, res, next) => {
  try {
    const updated = await negotiationService.adminToggleEntityNegotiation(
      'category',
      req.params.categoryId,
      req.body
    );
    return sendSuccess(res, updated, 'Category negotiation setting updated');
  } catch (err) {
    next(err);
  }
};

const adminToggleServiceNegotiation = async (req, res, next) => {
  try {
    const updated = await negotiationService.adminToggleEntityNegotiation(
      'service',
      req.params.serviceId,
      req.body
    );
    return sendSuccess(res, updated, 'Service negotiation setting updated');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  createOffer,
  getCustomerNegotiations,
  customerRespond,
  getProviderNegotiations,
  providerRespond,
  providerToggleNegotiation,
  getNegotiationById,
  getConfig,
  updateConfig,
  adminListNegotiations,
  adminAdjustNegotiation,
  adminToggleCategoryNegotiation,
  adminToggleServiceNegotiation
};
