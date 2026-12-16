/**
 * Resolves provider-facing booking status label & visual badge metadata
 * directly from backend booking state and confirmation fields.
 */
export const getProviderBookingStatusMeta = (bookingOrStatus) => {
  const booking =
    bookingOrStatus && typeof bookingOrStatus === 'object' ? bookingOrStatus : { status: bookingOrStatus };
  const status = String(booking?.status || 'pending').toLowerCase();

  if (status === 'pending') {
    return { label: 'Awaiting Your Response', variant: 'warning' };
  }

  if (status === 'accepted') {
    const waitingCustomer =
      booking?.spareParts?.status === 'pending_customer_approval' ||
      booking?.customerActionRequired === true;
    if (waitingCustomer) {
      return { label: 'Awaiting Customer', variant: 'warning' };
    }
    return { label: 'Customer Confirmed', variant: 'secondary' };
  }

  if (status === 'in_progress') {
    return { label: 'Service In Progress', variant: 'primary' };
  }

  if (status === 'completed') {
    return { label: 'Completed', variant: 'success' };
  }

  if (status === 'cancelled' || status === 'rejected') {
    return { label: 'Cancelled', variant: 'danger' };
  }

  return { label: status.toUpperCase(), variant: 'slate' };
};
