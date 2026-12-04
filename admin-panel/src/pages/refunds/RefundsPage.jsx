import React, { useState, useEffect, useCallback } from 'react';
import { RotateCcw, Eye, CheckCircle2, XCircle, AlertTriangle, RefreshCw, X } from 'lucide-react';
import { refundApi } from '../../services/api';
import DataTable from '../../components/tables/DataTable';

const STATUS_BADGES = {
  REQUESTED: 'bg-amber-100 text-amber-800 border-amber-200',
  UNDER_REVIEW: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  APPROVED: 'bg-blue-100 text-blue-800 border-blue-200',
  PROCESSING: 'bg-violet-100 text-violet-800 border-violet-200',
  PROCESSED: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  REJECTED: 'bg-rose-100 text-rose-800 border-rose-200',
  FAILED: 'bg-red-100 text-red-800 border-red-200'
};

const RefundsPage = () => {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 1, limit: 20 });

  const [selected, setSelected] = useState(null);
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [actionSuccess, setActionSuccess] = useState(null);

  const fetchRefunds = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { page, limit: 20 };
      if (statusFilter !== 'all') params.status = statusFilter;
      const res = await refundApi.getAdminRefunds(params);
      if (res?.success) {
        setRequests(res.data || []);
        if (res.pagination) setPagination(res.pagination);
      } else {
        throw new Error(res?.message || 'Failed to load refund requests');
      }
    } catch (err) {
      setError(err.userMessage || err.message || 'Unable to load refund requests');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter]);

  useEffect(() => {
    fetchRefunds();
  }, [fetchRefunds]);

  const handleOpenDetail = async (row) => {
    setActionError(null);
    setActionSuccess(null);
    setConfirmApproveOpen(false);
    setRejectOpen(false);
    setRejectionReason('');
    setSelected(row);
    try {
      const res = await refundApi.getAdminRefundById(row._id);
      if (res?.success && res.data) {
        setSelected(res.data);
      }
    } catch (_) {}
  };

  const handleApprove = async () => {
    if (!selected || actionLoading) return;
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await refundApi.approveRefund(selected._id);
      if (res?.success && res.data) {
        setSelected(res.data);
        setActionSuccess(res.message || 'Refund approved and submitted to Razorpay.');
        setConfirmApproveOpen(false);
        fetchRefunds();
      }
    } catch (err) {
      setActionError(
        err.response?.data?.error?.message || err.userMessage || err.message || 'Approval failed'
      );
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async () => {
    if (!selected || actionLoading) return;
    const trimmed = rejectionReason.trim();
    if (trimmed.length < 5) {
      setActionError('Please enter a clear rejection explanation (minimum 5 characters).');
      return;
    }
    setActionLoading(true);
    setActionError(null);
    try {
      const res = await refundApi.rejectRefund(selected._id, trimmed);
      if (res?.success && res.data) {
        setSelected(res.data);
        setActionSuccess('Refund request rejected.');
        setRejectOpen(false);
        setRejectionReason('');
        fetchRefunds();
      }
    } catch (err) {
      setActionError(
        err.response?.data?.error?.message || err.userMessage || err.message || 'Rejection failed'
      );
    } finally {
      setActionLoading(false);
    }
  };

  const columns = [
    {
      header: 'Booking ID',
      render: (row) => (
        <div>
          <p className="font-mono text-xs font-bold text-indigo-700">
            {row.bookingId?.bookingReference || row.bookingId?._id || '—'}
          </p>
          <p className="text-[11px] text-slate-500">{row.bookingId?.service?.name || 'Service'}</p>
        </div>
      )
    },
    {
      header: 'Customer',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-800">
            {row.customerId?.user?.name || 'Customer'}
          </p>
          <p className="text-[11px] text-slate-500">{row.customerId?.user?.phone || row.customerId?.user?.email || '—'}</p>
        </div>
      )
    },
    {
      header: 'Provider',
      render: (row) => (
        <div>
          <p className="text-xs font-semibold text-slate-800">
            {row.providerId?.businessName || row.providerId?.user?.name || 'Provider'}
          </p>
          <p className="text-[11px] text-rose-600 max-w-[200px] truncate" title={row.bookingId?.cancellationReason}>
            {row.bookingId?.cancellationReason || '—'}
          </p>
        </div>
      )
    },
    {
      header: 'Customer Reason',
      render: (row) => (
        <div className="max-w-[190px]">
          <p className="text-xs text-slate-700 font-medium truncate" title={row.refundReason}>
            {row.refundReason}
          </p>
          <p className="text-[11px] font-mono text-slate-400 truncate">{row.razorpayPaymentId}</p>
        </div>
      )
    },
    {
      header: 'Amounts',
      render: (row) => (
        <div className="text-xs">
          <p className="font-bold text-slate-800">Eligible: ₹{row.eligibleAmount}</p>
          <p className="text-[11px] text-slate-500">Original: ₹{row.originalAmount}</p>
        </div>
      )
    },
    {
      header: 'Status',
      render: (row) => (
        <span
          className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
            STATUS_BADGES[row.refundStatus] || STATUS_BADGES.REQUESTED
          }`}
        >
          {row.refundStatus}
        </span>
      )
    },
    {
      header: 'Requested',
      render: (row) => (
        <span className="text-xs text-slate-600">
          {row.requestedAt ? new Date(row.requestedAt).toLocaleString('en-IN') : '—'}
        </span>
      )
    },
    {
      header: 'Action',
      render: (row) => (
        <button
          type="button"
          onClick={() => handleOpenDetail(row)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-lg border border-indigo-200 transition-colors"
        >
          <Eye className="w-3.5 h-3.5" />
          View Details
        </button>
      )
    }
  ];

  const canAct =
    selected && ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'FAILED'].includes(selected.refundStatus);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <RotateCcw className="w-6 h-6 text-indigo-600" />
            <span>Refund Requests</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Review, approve, or reject customer refund applications for provider-cancelled online bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={fetchRefunds}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 self-start sm:self-auto"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      <div className="bg-white p-4 rounded-xl border border-slate-200 flex flex-wrap items-center gap-3">
        <span className="text-xs font-bold uppercase text-slate-500">Filter by Status:</span>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg text-slate-800"
        >
          <option value="all">All Statuses</option>
          <option value="REQUESTED">REQUESTED</option>
          <option value="UNDER_REVIEW">UNDER_REVIEW</option>
          <option value="APPROVED">APPROVED</option>
          <option value="PROCESSING">PROCESSING</option>
          <option value="PROCESSED">PROCESSED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="FAILED">FAILED</option>
        </select>
      </div>

      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-700">
          {error}
        </div>
      )}

      <DataTable
        columns={columns}
        data={requests}
        isLoading={loading}
        pagination={pagination}
        onPageChange={setPage}
        emptyTitle="No Refund Requests"
        emptyDescription="No customer refund requests match the selected filter."
      />

      {/* Detail & Action Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h2 className="text-lg font-bold text-slate-900">Refund Request Details</h2>
              <button
                type="button"
                disabled={actionLoading}
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4">
            {actionSuccess && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 font-semibold">
                {actionSuccess}
              </div>
            )}
            {actionError && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-800 font-semibold">
                {actionError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
              <div>
                <span className="text-slate-400 block">Booking Reference</span>
                <span className="font-mono font-bold text-slate-800">
                  {selected.bookingId?.bookingReference || '—'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Current Refund Status</span>
                <span
                  className={`inline-flex mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    STATUS_BADGES[selected.refundStatus] || STATUS_BADGES.REQUESTED
                  }`}
                >
                  {selected.refundStatus}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Customer</span>
                <span className="font-semibold text-slate-800">
                  {selected.customerId?.user?.name || 'Customer'} ({selected.customerId?.user?.phone || selected.customerId?.user?.email || '—'})
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Provider</span>
                <span className="font-semibold text-slate-800">
                  {selected.providerId?.businessName || selected.providerId?.user?.name || 'Provider'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Original Paid Amount</span>
                <span className="font-bold text-slate-800">₹{selected.originalAmount}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Eligible / Requested Refund</span>
                <span className="font-bold text-emerald-700">₹{selected.eligibleAmount}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Razorpay Payment Reference</span>
                <span className="font-mono text-slate-700">{selected.razorpayPaymentId}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Razorpay Refund ID</span>
                <span className="font-mono text-slate-700">{selected.razorpayRefundId || 'Not initiated yet'}</span>
              </div>
            </div>

            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs space-y-1">
              <span className="font-bold text-rose-800 block">Provider Cancellation Reason</span>
              <p className="text-rose-900">{selected.bookingId?.cancellationReason || '—'}</p>
              {selected.bookingId?.cancellationAdditionalDetails && (
                <p className="text-rose-700">Details: {selected.bookingId.cancellationAdditionalDetails}</p>
              )}
            </div>

            <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl text-xs space-y-1">
              <span className="font-bold text-indigo-800 block">Customer Refund Reason</span>
              <p className="text-indigo-900">{selected.refundReason}</p>
              {selected.refundAdditionalDetails && (
                <p className="text-indigo-700">Additional Details: {selected.refundAdditionalDetails}</p>
              )}
            </div>

            {selected.rejectionReason && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800">
                <span className="font-bold block">Admin Rejection Reason:</span>
                {selected.rejectionReason}
              </div>
            )}

            {selected.failureReason && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
                <span className="font-bold block">Gateway Failure Reason:</span>
                {selected.failureReason}
              </div>
            )}

            {Array.isArray(selected.auditTrail) && selected.auditTrail.length > 0 && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                <span className="font-bold text-slate-700 uppercase text-[11px] block">Audit Trail</span>
                {selected.auditTrail.map((entry, idx) => (
                  <div key={idx} className="text-slate-600">
                    • [{entry.actorRole}] <strong>{entry.status}</strong> — {entry.note || entry.action} (
                    {entry.timestamp ? new Date(entry.timestamp).toLocaleString('en-IN') : ''})
                  </div>
                ))}
              </div>
            )}

            {/* Approval Confirmation Box */}
            {confirmApproveOpen && canAct && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-900">
                  <AlertTriangle className="w-4 h-4 text-emerald-700" />
                  <span>
                    Confirm initiating official Razorpay refund of ₹{selected.eligibleAmount} to payment{' '}
                    <span className="font-mono">{selected.razorpayPaymentId}</span>?
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleApprove}
                    className="px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
                  >
                    {actionLoading ? 'Initiating...' : `Confirm & Initiate ₹${selected.eligibleAmount} Refund`}
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => setConfirmApproveOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Rejection Form */}
            {rejectOpen && canAct && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-3">
                <label className="block text-xs font-bold text-rose-900">
                  Mandatory Rejection Explanation *
                </label>
                <textarea
                  rows={3}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="Provide a clear reason for rejecting this refund request..."
                  className="w-full p-2.5 text-xs bg-white border border-rose-300 rounded-lg text-slate-800"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={handleReject}
                    className="px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-50"
                  >
                    {actionLoading ? 'Rejecting...' : 'Confirm Rejection'}
                  </button>
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={() => setRejectOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {/* Primary Actions */}
            {canAct && !confirmApproveOpen && !rejectOpen && (
              <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setConfirmApproveOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Approve Refund
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActionError(null);
                    setRejectOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-lg"
                >
                  <XCircle className="w-4 h-4" />
                  Reject Refund
                </button>
              </div>
            )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default RefundsPage;
