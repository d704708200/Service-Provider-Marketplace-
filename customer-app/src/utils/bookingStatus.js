/**
 * Resolves customer-facing booking status label & visual badge metadata
 * directly from backend booking state and confirmation fields.
 */
export const getCustomerBookingStatusMeta = (bookingOrStatus) => {
  const booking =
    bookingOrStatus && typeof bookingOrStatus === 'object' ? bookingOrStatus : { status: bookingOrStatus };
  const status = String(booking?.status || 'pending').toLowerCase();

  if (status === 'pending') {
    return { label: 'Awaiting Provider', variant: 'warning', tone: 'yellow' };
  }

  if (status === 'accepted') {
    const needsCustomerAction =
      booking?.spareParts?.status === 'pending_customer_approval' ||
      booking?.customerActionRequired === true;
    if (needsCustomerAction) {
      return { label: 'Awaiting Your Confirmation', variant: 'warning', tone: 'yellow' };
    }
    return { label: 'Confirmed', variant: 'success', tone: 'green' };
  }

  if (status === 'in_progress') {
    return { label: 'Service In Progress', variant: 'secondary', tone: 'blue' };
  }

  if (status === 'completed') {
    return { label: 'Completed', variant: 'success', tone: 'green' };
  }

  if (status === 'cancelled' || status === 'rejected') {
    return { label: 'Cancelled', variant: 'danger', tone: 'red' };
  }

  return { label: status.toUpperCase(), variant: 'warning', tone: 'yellow' };
};
