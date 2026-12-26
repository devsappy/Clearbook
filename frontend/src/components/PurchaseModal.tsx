'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FileText, PackagePlus, Plus, Upload } from 'lucide-react';
import { Product, SupplierItem } from '@/types';
import { api, apiSuppliers } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { useEscapeKey } from '@/lib/useEscapeKey';
import {
  InputModal,
  InputModalDropzone,
  InputModalField,
  InputModalPrimaryButton,
  InputModalSecondaryButton,
  InputModalTabs,
  MODAL_INPUT_CLASS,
  MODAL_SELECT_CLASS,
  MODAL_SURFACE_CARD_CLASS,
} from './ui/input-modal';

interface PurchaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  onSuccess: (msg: string) => void;
}

export function PurchaseModal({ isOpen, onClose, products, onSuccess }: PurchaseModalProps) {
  useEscapeKey(isOpen, onClose);
  const { symbol } = useCurrency();
  const [tab, setTab] = useState<'details' | 'memo'>('details');
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [supplierId, setSupplierId] = useState<number | ''>('');
  const [productId, setProductId] = useState<number>(products[0]?.id || 1);
  const [qty, setQty] = useState('50');
  const [unitCost, setUnitCost] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paidAmount, setPaidAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [memoFileName, setMemoFileName] = useState<string | null>(null);
  const [memoPreview, setMemoPreview] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');

  useEffect(() => {
    if (products.length > 0 && !products.some((p) => p.id === productId)) {
      setProductId(products[0].id);
    }
  }, [products, productId]);

  useEffect(() => {
    if (isOpen) {
      apiSuppliers
        .list()
        .then((res) => {
          const list = res.suppliers || [];
          setSuppliers(list);
          if (list.length > 0) {
            setSupplierId((prev) => prev || list[0].id);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setMemoFileName(file.name);
      const reader = new FileReader();
      reader.onload = (ev) => {
        setMemoPreview(ev.target?.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCreateSupplierInline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) return;
    try {
      const res = await apiSuppliers.create({
        name: newSupName.trim(),
        phone: newSupPhone.trim() || undefined,
        terms_days: 30,
      });
      const newId = res.id;
      const updatedList = await apiSuppliers.list();
      setSuppliers(updatedList.suppliers || []);
      setSupplierId(newId);
      setShowAddSupplier(false);
      setNewSupName('');
      setNewSupPhone('');
      setError(null);
    } catch (err: any) {
      setError(err.message || 'Failed to add supplier');
    }
  };

  const q = parseInt(qty, 10) || 0;
  const cost = parseFloat(unitCost) || 0;
  const totalBatchCost = q * cost;
  const paid = parseFloat(paidAmount) || 0;
  const balanceRemaining = Math.max(0, totalBatchCost - paid);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (q <= 0 || cost <= 0) {
      setError('Please enter valid quantity and unit purchase price.');
      setTab('details');
      return;
    }

    setLoading(true);
    setError(null);
    try {
      await api.post('/api/purchases', {
        product_id: productId,
        qty: q,
        unit_cost: cost,
        supplier_id: supplierId || undefined,
        date,
        paid_amount: paid,
      });
      onSuccess(`Successfully recorded purchase of ${q} units! Inventory, moving cost & supplier ledger updated.`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to record purchase');
    } finally {
      setLoading(false);
    }
  };

  return (
    <InputModal
      isOpen={isOpen}
      onClose={onClose}
      icon={<PackagePlus className="w-5 h-5 sm:w-6 sm:h-6" />}
      title="Record Product Purchase"
      description="Receive inventory batches, recalculate moving-average unit cost, and update your supplier payables ledger."
      footer={
        <>
          <InputModalSecondaryButton onClick={onClose} disabled={loading}>
            Cancel
          </InputModalSecondaryButton>
          <InputModalPrimaryButton type="submit" form="clearbook-purchase-form" disabled={loading}>
            <Plus className="w-4 h-4" />
            <span>{loading ? 'Posting Purchase…' : 'Post Stock & Moving Cost'}</span>
          </InputModalPrimaryButton>
        </>
      }
    >
      <InputModalTabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'details', label: 'Purchase Entry', shortLabel: 'Details', icon: <PackagePlus className="w-4 h-4" /> },
          { id: 'memo', label: 'Upload Supplier Memo', shortLabel: 'Memo', icon: <Upload className="w-4 h-4" /> },
        ]}
      />

      {error && (
        <div className="mb-4 p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-medium">
          {error}
        </div>
      )}

      <form id="clearbook-purchase-form" onSubmit={handleSubmit} className="space-y-5">
        <input
          type="file"
          ref={fileInputRef}
          accept="image/*,application/pdf"
          onChange={handleFileChange}
          className="hidden"
        />

        {tab === 'memo' ? (
          <div className="space-y-4">
            {memoFileName ? (
              <div className={MODAL_SURFACE_CARD_CLASS}>
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-neutral-700 dark:text-neutral-300 shrink-0" />
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {memoFileName}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMemoFileName(null);
                      setMemoPreview(null);
                    }}
                    className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline shrink-0"
                  >
                    Remove
                  </button>
                </div>
                {memoPreview && memoPreview.startsWith('data:image/') && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={memoPreview}
                    alt="Memo preview"
                    className="mt-3 h-28 w-auto rounded-lg border border-neutral-200 dark:border-neutral-700 object-cover"
                  />
                )}
              </div>
            ) : (
              <InputModalDropzone
                title="Drop supplier invoice or memo here"
                subtitle="Support for PDF, PNG, JPG receipts up to 10MB"
                buttonLabel="Browse Memo Files"
                onBrowse={() => fileInputRef.current?.click()}
              />
            )}
          </div>
        ) : (
          <>
            <div className={MODAL_SURFACE_CARD_CLASS}>
              <InputModalField
                label="Supplier / Vendor"
                htmlFor="purchase-supplier"
                rightSlot={
                  <button
                    type="button"
                    onClick={() => setShowAddSupplier(!showAddSupplier)}
                    className="text-xs font-semibold text-neutral-900 dark:text-neutral-200 hover:underline"
                  >
                    {showAddSupplier ? 'Cancel' : '+ Add New Supplier'}
                  </button>
                }
              >
                {showAddSupplier ? (
                  <div className="space-y-2.5 pt-1">
                    <input
                      type="text"
                      placeholder="New supplier name"
                      value={newSupName}
                      onChange={(e) => setNewSupName(e.target.value)}
                      className={MODAL_INPUT_CLASS}
                    />
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Phone number"
                        value={newSupPhone}
                        onChange={(e) => setNewSupPhone(e.target.value)}
                        className={MODAL_INPUT_CLASS}
                      />
                      <InputModalPrimaryButton type="button" onClick={handleCreateSupplierInline} className="px-5">
                        Save
                      </InputModalPrimaryButton>
                    </div>
                  </div>
                ) : (
                  <select
                    id="purchase-supplier"
                    value={supplierId}
                    onChange={(e) => setSupplierId(parseInt(e.target.value, 10) || '')}
                    className={MODAL_SELECT_CLASS}
                  >
                    <option value="">Select a supplier (or cash purchase)</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} {s.phone ? `(${s.phone})` : ''} · Payable: {symbol.trim()}
                        {Math.round(s.payable_balance_taka || 0)}
                      </option>
                    ))}
                  </select>
                )}
              </InputModalField>
            </div>

            <InputModalField label="Product SKU" htmlFor="purchase-product" badge="Weighted COGS">
              <select
                id="purchase-product"
                value={productId}
                onChange={(e) => setProductId(parseInt(e.target.value, 10))}
                className={MODAL_SELECT_CLASS}
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sku || `ID #${p.id}`}) — Current Stock: {p.stock_qty || 0}
                  </option>
                ))}
              </select>
            </InputModalField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
              <InputModalField label="Quantity Received" htmlFor="purchase-qty">
                <input
                  id="purchase-qty"
                  type="number"
                  placeholder="e.g. 50"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  required
                  min="1"
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>
              <InputModalField label={`Unit Cost (${symbol.trim()})`} htmlFor="purchase-unit-cost">
                <input
                  id="purchase-unit-cost"
                  type="number"
                  step="any"
                  placeholder="e.g. 280"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  required
                  min="0.01"
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>
            </div>

            <div className={`${MODAL_SURFACE_CARD_CLASS} flex items-center justify-between`}>
              <div>
                <span className="text-neutral-600 dark:text-neutral-400 font-medium block text-xs">
                  Total Batch Cost
                </span>
                <span className="text-base sm:text-lg font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                  {symbol.trim()}
                  {totalBatchCost.toLocaleString('en-US')}
                </span>
              </div>
              <div className="text-right">
                <span className="text-neutral-600 dark:text-neutral-400 font-medium block text-xs">
                  {balanceRemaining > 0 ? 'Payable Balance' : 'Fully Paid'}
                </span>
                <span
                  className={`text-base sm:text-lg font-bold tabular-nums ${
                    balanceRemaining > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {symbol.trim()}
                  {balanceRemaining.toLocaleString('en-US')}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
              <InputModalField label={`Amount Paid (${symbol.trim()})`} htmlFor="purchase-paid">
                <input
                  id="purchase-paid"
                  type="number"
                  step="any"
                  placeholder="0 for credit"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>
              <InputModalField label="Purchase Date" htmlFor="purchase-date">
                <input
                  id="purchase-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className={MODAL_INPUT_CLASS}
                />
              </InputModalField>
            </div>
          </>
        )}
      </form>
    </InputModal>
  );
}
