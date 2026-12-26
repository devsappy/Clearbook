'use client';

import React, { useEffect, useState } from 'react';
import { Check, Search, Shield } from 'lucide-react';
import { api } from '@/lib/api';
import { useEscapeKey } from '@/lib/useEscapeKey';
import { InputModal, InputModalSecondaryButton, MODAL_INPUT_CLASS } from './ui/input-modal';

interface Tenant {
  id: number;
  name: string;
  owner: {
    name: string;
    email: string | null;
  };
  metrics: {
    total_orders: number;
    total_gmv: number;
  };
}

interface TenantSwitcherModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTenant: (merchantId: number, merchantName: string) => void;
  activeMerchantId?: number;
}

export function TenantSwitcherModal({
  isOpen,
  onClose,
  onSelectTenant,
  activeMerchantId,
}: TenantSwitcherModalProps) {
  useEscapeKey(isOpen, onClose);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    api
      .get<{ tenants: Tenant[] }>('/api/admin/tenants')
      .then((res) => setTenants(res.tenants || []))
      .catch(() => setTenants([]))
      .finally(() => setLoading(false));
  }, [isOpen]);

  const filtered = tenants.filter(
    (t) =>
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      (t.owner.name && t.owner.name.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <InputModal
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClass="max-w-md"
      icon={<Shield className="w-5 h-5 sm:w-6 sm:h-6" />}
      title="Switch Tenant Dashboard"
      description="Inspect live double-entry books for any merchant tenant."
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            All metrics scope to chosen tenant
          </span>
          <InputModalSecondaryButton onClick={onClose}>Close</InputModalSecondaryButton>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search stores or owners…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${MODAL_INPUT_CLASS} pl-10`}
          />
        </div>

        <div className="flex flex-col gap-2 max-h-72 overflow-y-auto pr-1">
          {loading && (
            <div className="py-8 text-center text-sm text-neutral-500">Loading tenants…</div>
          )}

          {!loading &&
            filtered.map((t) => {
              const isSelected = t.id === activeMerchantId;
              return (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => {
                    onSelectTenant(t.id, t.name);
                    onClose();
                  }}
                  className={`w-full p-4 rounded-xl border text-left flex items-center justify-between transition ${
                    isSelected
                      ? 'border-neutral-400 dark:border-neutral-600 bg-neutral-100 dark:bg-neutral-800'
                      : 'border-neutral-200 dark:border-neutral-700 hover:border-neutral-300 dark:hover:border-neutral-600 bg-white dark:bg-neutral-900/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-neutral-900 dark:bg-neutral-700 text-white font-bold text-xs flex items-center justify-center shrink-0">
                      {t.name
                        .split(' ')
                        .map((n) => n[0])
                        .slice(0, 2)
                        .join('')}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-neutral-900 dark:text-neutral-100 text-sm truncate">
                          {t.name}
                        </span>
                        <span className="text-xs text-neutral-500 font-mono">#{t.id}</span>
                      </div>
                      <span className="text-xs text-neutral-600 dark:text-neutral-400 truncate">
                        Owner: {t.owner.name} &bull; {t.metrics.total_orders} orders
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/30 px-2.5 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0">
                      <Check className="w-3 h-3" /> Active
                    </span>
                  )}
                </button>
              );
            })}

          {!loading && filtered.length === 0 && (
            <div className="py-8 text-center text-sm text-neutral-500">
              No matching tenants found.
            </div>
          )}
        </div>
      </div>
    </InputModal>
  );
}
