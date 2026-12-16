import React, { useState, useEffect, useCallback } from 'react';
import { negotiationApi, categoryApi, serviceApi } from '../../services/api';
import Card from '../../components/common/Card';
import Badge from '../../components/common/Badge';
import LoadingSpinner from '../../components/common/LoadingSpinner';

const STATUS_VARIANTS = {
  pending_provider: 'warning',
  pending_customer: 'info',
  accepted: 'success',
  rejected: 'danger',
  withdrawn: 'default',
  expired: 'default'
};

const NegotiationsPage = () => {
  const [negotiations, setNegotiations] = useState([]);
  const [categories, setCategories] = useState([]);
  const [services, setServices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [maxCounterRounds, setMaxCounterRounds] = useState(3);
  const [offerExpiryHours, setOfferExpiryHours] = useState(24);
  const [savingConfig, setSavingConfig] = useState(false);

  const [selectedNeg, setSelectedNeg] = useState(null);
  const [adjustPrice, setAdjustPrice] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  const loadData = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const params = { _t: Date.now() };
      if (statusFilter) params.status = statusFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;

      const [negRes, catRes, srvRes] = await Promise.all([
        negotiationApi.listAll(params),
        categoryApi.getAdminCategories({ limit: 100, _t: Date.now() }),
        serviceApi.getAdminServices({ limit: 100, _t: Date.now() })
      ]);

      const payload = negRes?.data || {};
      setNegotiations(Array.isArray(payload.negotiations) ? payload.negotiations : []);
      if (payload.config) {
        setMaxCounterRounds(payload.config.maxCounterRounds ?? 3);
        setOfferExpiryHours(payload.config.offerExpiryHours ?? 24);
      }
      const catList = Array.isArray(catRes?.data?.categories)
        ? catRes.data.categories
        : Array.isArray(catRes?.data)
        ? catRes.data
        : [];
      const srvList = Array.isArray(srvRes?.data?.services)
        ? srvRes.data.services
        : Array.isArray(srvRes?.data)
        ? srvRes.data
        : [];
      setCategories(catList);
      setServices(srvList);
    } catch (err) {
      setError(err.userMessage || err.message || 'Failed to load negotiations');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, dateFrom, dateTo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    setSavingConfig(true);
    try {
      await negotiationApi.updateConfig({
        maxCounterRounds: Number(maxCounterRounds),
        offerExpiryHours: Number(offerExpiryHours),
        reason: 'Updated via Admin Panel Price Negotiations page'
      });
      await loadData();
    } catch (err) {
      setError(err.userMessage || 'Failed to update negotiation configuration');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleToggleCategory = async (cat) => {
    if (togglingId) return;
    setTogglingId(cat._id);
    setError(null);
    const nextValue = !Boolean(cat.allowNegotiation);
    try {
      const res = await negotiationApi.toggleCategory(cat._id, { allowNegotiation: nextValue });
      const persisted = res?.data?.allowNegotiation !== undefined ? Boolean(res.data.allowNegotiation) : nextValue;
      setCategories((prev) =>
        prev.map((c) => (c._id === cat._id ? { ...c, allowNegotiation: persisted } : c))
      );
      await loadData({ silent: true });
    } catch (err) {
      setError(err.userMessage || 'Failed to toggle category negotiation');
    } finally {
      setTogglingId(null);
    }
  };

  const handleToggleService = async (srv) => {
    if (togglingId) return;
    setTogglingId(srv._id);
    setError(null);
    const nextValue = !Boolean(srv.allowNegotiation);
    try {
      const res = await negotiationApi.toggleService(srv._id, { allowNegotiation: nextValue });
      const persisted = res?.data?.allowNegotiation !== undefined ? Boolean(res.data.allowNegotiation) : nextValue;
      setServices((prev) =>
        prev.map((s) => (s._id === srv._id ? { ...s, allowNegotiation: persisted } : s))
      );
      await loadData({ silent: true });
    } catch (err) {
      setError(err.userMessage || 'Failed to toggle service negotiation');
    } finally {
      setTogglingId(null);
    }
  };

  const handleAdjustPrice = async (e) => {
    e.preventDefault();
    if (!selectedNeg) return;
    setAdjusting(true);
    try {
      const res = await negotiationApi.adjustPrice(selectedNeg._id, {
        finalAgreedPrice: Number(adjustPrice),
        reason: adjustReason.trim()
      });
      if (res?.data) setSelectedNeg(res.data);
      setAdjustPrice('');
      setAdjustReason('');
      await loadData();
    } catch (err) {
      setError(err.userMessage || 'Failed to adjust negotiation price');
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Price Negotiations</h1>
          <p className="text-sm text-slate-500 mt-1">
            Monitor bargaining rounds, audit logs, and configure negotiation eligibility.
          </p>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Global Config */}
      <Card>
        <h2 className="text-base font-semibold text-slate-900 mb-3">Global Negotiation Limits</h2>
        <form onSubmit={handleSaveConfig} className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Max Counter-Offer Rounds
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={maxCounterRounds}
              onChange={(e) => setMaxCounterRounds(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm w-36"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Offer Expiry (Hours)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={offerExpiryHours}
              onChange={(e) => setOfferExpiryHours(e.target.value)}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm w-36"
            />
          </div>
          <button
            type="submit"
            disabled={savingConfig}
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 disabled:opacity-50"
          >
            {savingConfig ? 'Saving...' : 'Save Limits'}
          </button>
        </form>
      </Card>

      {/* Filters & Negotiations Table */}
      <Card>
        <div className="flex flex-wrap gap-3 mb-4">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
          >
            <option value="">All Statuses</option>
            <option value="pending_provider">Awaiting Provider</option>
            <option value="pending_customer">Awaiting Customer</option>
            <option value="accepted">Accepted</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
            <option value="expired">Expired</option>
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
          />
        </div>

        {loading ? (
          <LoadingSpinner />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Reference</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Service</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Customer</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Provider</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Listed</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Current / Agreed</th>
                  <th className="px-4 py-3 text-left font-semibold text-slate-600">Status</th>
                  <th className="px-4 py-3 text-right font-semibold text-slate-600">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {negotiations.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                      No negotiations found.
                    </td>
                  </tr>
                ) : (
                  negotiations.map((neg) => (
                    <tr key={neg._id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-medium text-slate-900">{neg.negotiationReference}</td>
                      <td className="px-4 py-3 text-slate-700">{neg.service?.name || '-'}</td>
                      <td className="px-4 py-3 text-slate-700">{neg.customer?.user?.name || '-'}</td>
                      <td className="px-4 py-3 text-slate-700">{neg.provider?.businessName || '-'}</td>
                      <td className="px-4 py-3 text-slate-600">₹{neg.originalListedPrice}</td>
                      <td className="px-4 py-3 font-bold text-indigo-600">
                        ₹{neg.finalAgreedPrice || neg.currentOfferAmount}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={STATUS_VARIANTS[neg.status] || 'default'}>
                          {neg.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => setSelectedNeg(neg)}
                          className="text-indigo-600 hover:underline font-medium"
                        >
                          History & Audit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Category & Service Eligibility Toggles */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <h2 className="text-base font-semibold text-slate-900 mb-3">Category Bargaining Eligibility</h2>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {categories.map((cat) => (
              <div key={cat._id} className="flex items-center justify-between py-2 border-b border-slate-100 text-sm">
                <span className="font-medium text-slate-800">{cat.name}</span>
                <button
                  onClick={() => handleToggleCategory(cat)}
                  disabled={togglingId === cat._id}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    cat.allowNegotiation
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  } disabled:opacity-50`}
                >
                  {togglingId === cat._id ? 'Saving...' : cat.allowNegotiation ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-slate-900 mb-3">Service Bargaining Eligibility</h2>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {services.map((srv) => (
              <div key={srv._id} className="flex items-center justify-between py-2 border-b border-slate-100 text-sm">
                <span className="font-medium text-slate-800">{srv.name} (₹{srv.price})</span>
                <button
                  onClick={() => handleToggleService(srv)}
                  disabled={togglingId === srv._id}
                  className={`px-3 py-1 rounded-full text-xs font-semibold ${
                    srv.allowNegotiation
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-slate-100 text-slate-600'
                  } disabled:opacity-50`}
                >
                  {togglingId === srv._id ? 'Saving...' : srv.allowNegotiation ? 'Enabled' : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* History & Audit Modal */}
      {selectedNeg && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  {selectedNeg.negotiationReference} — Offer History & Audit
                </h3>
                <p className="text-xs text-slate-500">
                  Listed ₹{selectedNeg.originalListedPrice} • Current/Agreed ₹
                  {selectedNeg.finalAgreedPrice || selectedNeg.currentOfferAmount}
                </p>
              </div>
              <button
                onClick={() => setSelectedNeg(null)}
                className="text-slate-400 hover:text-slate-700 font-bold"
              >
                Close
              </button>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Offer Timeline</h4>
              <div className="space-y-2">
                {(selectedNeg.offers || []).map((o, i) => (
                  <div key={o._id || i} className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm">
                    <div className="flex justify-between font-semibold">
                      <span>{o.actorRole.toUpperCase()} ({o.action})</span>
                      <span className="text-indigo-600">₹{o.amount}</span>
                    </div>
                    {o.message && <p className="text-xs text-slate-600 mt-1">{o.message}</p>}
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Audit Trail</h4>
              <div className="space-y-1 text-xs text-slate-600">
                {(selectedNeg.auditLogs || []).map((log, i) => (
                  <div key={log._id || i} className="p-2 bg-slate-50 rounded border border-slate-100">
                    <span className="font-semibold text-slate-800">{log.action}</span> by{' '}
                    {log.actorRole} • ₹{log.previousAmount} → ₹{log.newAmount} ({log.note})
                  </div>
                ))}
              </div>
            </div>

            <form onSubmit={handleAdjustPrice} className="border-t pt-4 space-y-3">
              <h4 className="text-xs font-bold uppercase text-slate-500">Audited Admin Price Adjustment</h4>
              <div className="flex flex-wrap gap-3">
                <input
                  type="number"
                  min={1}
                  max={selectedNeg.originalListedPrice}
                  placeholder="Adjusted final ₹"
                  value={adjustPrice}
                  onChange={(e) => setAdjustPrice(e.target.value)}
                  required
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm w-40"
                />
                <input
                  type="text"
                  placeholder="Mandatory audit reason..."
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  required
                  className="px-3 py-2 border border-slate-200 rounded-lg text-sm flex-1"
                />
                <button
                  type="submit"
                  disabled={adjusting}
                  className="px-4 py-2 bg-indigo-600 text-white text-sm font-semibold rounded-lg"
                >
                  {adjusting ? 'Applying...' : 'Apply Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default NegotiationsPage;
