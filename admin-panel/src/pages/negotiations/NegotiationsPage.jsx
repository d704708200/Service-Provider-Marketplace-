import React, { useState, useEffect, useCallback } from 'react';
import { negotiationApi, categoryApi } from '../../services/api';
import Card from '../../components/common/Card';
import LoadingSpinner from '../../components/common/LoadingSpinner';

const NegotiationsPage = () => {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [togglingId, setTogglingId] = useState(null);

  const loadCategories = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) setLoading(true);
      setError(null);
      const catRes = await categoryApi.getAdminCategories({ limit: 100, _t: Date.now() });
      const catList = Array.isArray(catRes?.data?.categories)
        ? catRes.data.categories
        : Array.isArray(catRes?.data)
        ? catRes.data
        : [];
      setCategories(catList);
    } catch (err) {
      setError(err.userMessage || err.message || 'Failed to load category bargaining eligibility');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const handleToggleCategory = async (cat) => {
    if (togglingId) return;
    setTogglingId(cat._id);
    setError(null);
    const nextValue = !Boolean(cat.allowNegotiation);
    try {
      const res = await negotiationApi.toggleCategory(cat._id, { allowNegotiation: nextValue });
      const persisted =
        res?.data?.allowNegotiation !== undefined ? Boolean(res.data.allowNegotiation) : nextValue;
      setCategories((prev) =>
        prev.map((c) => (c._id === cat._id ? { ...c, allowNegotiation: persisted } : c))
      );
      await loadCategories({ silent: true });
    } catch (err) {
      setError(err.userMessage || err.message || 'Failed to toggle category negotiation');
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-6 w-full">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Price Negotiations</h1>
        <p className="text-sm text-slate-500 mt-1">
          Manage category bargaining eligibility.
        </p>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      <Card className="w-full">
        <h2 className="text-base font-semibold text-slate-900 mb-4">
          Category Bargaining Eligibility
        </h2>

        {loading ? (
          <LoadingSpinner />
        ) : categories.length === 0 ? (
          <p className="text-sm text-slate-500 py-4">No categories found.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {categories.map((cat) => (
              <div
                key={cat._id}
                className="flex items-center justify-between py-3 text-sm"
              >
                <span className="font-medium text-slate-800">{cat.name}</span>
                <button
                  type="button"
                  onClick={() => handleToggleCategory(cat)}
                  disabled={togglingId === cat._id}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    cat.allowNegotiation
                      ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  } disabled:opacity-50`}
                >
                  {togglingId === cat._id
                    ? 'Saving...'
                    : cat.allowNegotiation
                    ? 'Enabled'
                    : 'Disabled'}
                </button>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};

export default NegotiationsPage;
