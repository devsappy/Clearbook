'use client';

import React, { useState, useEffect, useRef } from 'react';
import { apiSuppliers, newIdempotencyKey } from '@/lib/api';
import { useCurrency } from '@/lib/currencyContext';
import { SupplierItem, SupplierStatementData, MemoDraftData } from '@/types';
import { CheckIcon, CameraIcon, FileTextIcon, CloseIcon } from './icons';

interface SuppliersViewProps {
  products?: any[];
  userRole?: string;
  onOpenNewPurchase?: () => void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function SuppliersView({ products: propsProducts, userRole, onOpenNewPurchase, showToast }: SuppliersViewProps) {
  const { symbol, formatMoney } = useCurrency();
  const sym = symbol.trim();
  const hideSupplierPrices = userRole === 'manager';
  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState<number | null>(null);
  const [statement, setStatement] = useState<SupplierStatementData | null>(null);
  const [loading, setLoading] = useState(true);
  const [statementLoading, setStatementLoading] = useState(false);
  const [productList, setProductList] = useState<any[]>(propsProducts || []);

  // New Purchase Form state
  const [purchaseSupplierId, setPurchaseSupplierId] = useState<number | ''>('');
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [batchCode, setBatchCode] = useState(() => `PB-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}`);
  const [productId, setProductId] = useState<number | ''>('');
  const [productSku, setProductSku] = useState('');
  const [productPreviousCost, setProductPreviousCost] = useState(0);
  const [qty, setQty] = useState<number | ''>(1);
  const [unitCost, setUnitCost] = useState<number | ''>('');
  const [paidAmount, setPaidAmount] = useState<number | ''>(0);
  const [isSavingPurchase, setIsSavingPurchase] = useState(false);
  const [purchaseSuccess, setPurchaseSuccess] = useState('');
  const purchaseFormRef = useRef<HTMLDivElement>(null);
  const memoFileInputRef = useRef<HTMLInputElement>(null);
  const purchaseIdemKeyRef = useRef<string>('');

  // Record Payment Modal State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentNote, setPaymentNote] = useState('');
  const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
  const paymentIdemKeyRef = useRef<string>('');

  // Add Supplier Modal State (PDF Requirement 7)
  const [addSupplierModalOpen, setAddSupplierModalOpen] = useState(false);
  const [newSupName, setNewSupName] = useState('');
  const [newSupPhone, setNewSupPhone] = useState('');
  const [newSupAddress, setNewSupAddress] = useState('');
  const [newSupTerms, setNewSupTerms] = useState('30');
  const [newSupCategory, setNewSupCategory] = useState('');
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSupName.trim()) return;
    setIsSavingSupplier(true);
    try {
      await apiSuppliers.create({
        name: newSupName.trim(),
        phone: newSupPhone.trim() || undefined,
        address: newSupAddress.trim() || undefined,
        terms_days: parseInt(newSupTerms, 10) || 30,
        categories: newSupCategory.trim() || undefined,
      } as any);
      setAddSupplierModalOpen(false);
      setNewSupName('');
      setNewSupPhone('');
      setNewSupAddress('');
      setNewSupCategory('');
      if (showToast) showToast('Supplier added.', 'success');
      await loadSuppliers();
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to add supplier', 'error');
    } finally {
      setIsSavingSupplier(false);
    }
  };

  // OCR Memo Draft State initialized cleanly as null
  const [memoDraft, setMemoDraft] = useState<MemoDraftData | null>(null);

  useEffect(() => {
    if (propsProducts && propsProducts.length > 0) {
      setProductList(propsProducts);
      setProductId((prev) => {
        if (prev !== '') return prev;
        setProductSku(propsProducts[0].sku || '');
        const cost = propsProducts[0].purchase_price ? propsProducts[0].purchase_price / 100 : (propsProducts[0].cost_price ? propsProducts[0].cost_price / 100 : 0);
        setProductPreviousCost(cost);
        return propsProducts[0].id;
      });
    } else {
      import('@/lib/api').then(({ api }) => {
        api.get<any>('/api/products').then((res) => {
          const list = Array.isArray(res) ? res : (res?.rows || res?.products || []);
          if (Array.isArray(list) && list.length > 0) {
            setProductList(list);
            setProductId((prev) => {
              if (prev !== '') return prev;
              setProductSku(list[0].sku || '');
              const cost = list[0].purchase_price ? list[0].purchase_price / 100 : (list[0].cost_price ? list[0].cost_price / 100 : 0);
              setProductPreviousCost(cost);
              return list[0].id;
            });
          }
        }).catch(() => {});
      });
    }
  }, [propsProducts]);

  const handleMemoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const supName = suppliers.find((s) => s.id === purchaseSupplierId)?.name || 'Selected Supplier';
    const activeProd = productList.find((p) => p.id === productId);
    const prodName = activeProd ? `${activeProd.name} (${activeProd.sku})` : 'Catalog Item';
    const uCost = Number(unitCost) || productPreviousCost || 0;
    const q = Number(qty) || 1;
    setMemoDraft({
      id: Date.now(),
      fileName: file.name,
      supplier_name: supName,
      date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
      item_name: prodName,
      unit_cost_taka: uCost,
      total_cost_taka: uCost * q,
    });
  };

  const loadSuppliers = React.useCallback(async () => {
    try {
      setLoading(true);
      const res = await apiSuppliers.list();
      const list = res.suppliers || [];
      setSuppliers(list);
      if (list.length > 0) {
        setSelectedSupplierId((prev) => prev ?? list[0].id);
        setPurchaseSupplierId((prev) => (prev === '' ? list[0].id : prev));
      }
    } catch (err: any) {
      if (showToast) showToast(err?.message || 'Failed to load suppliers', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const loadStatement = React.useCallback(async (supplierId: number) => {
    try {
      setStatementLoading(true);
      const res = await apiSuppliers.getStatement(supplierId);
      setStatement(res);
    } catch (err: any) {
      setStatement(null);
      if (err?.status !== 403 && showToast) {
        showToast(err?.message || 'Failed to load supplier statement', 'error');
      }
    } finally {
      setStatementLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadSuppliers();
  }, [loadSuppliers]);

  useEffect(() => {
    if (selectedSupplierId) {
      if (!hideSupplierPrices) {
        loadStatement(selectedSupplierId);
      }
      setPurchaseSupplierId(selectedSupplierId);
    }
  }, [selectedSupplierId, loadStatement, hideSupplierPrices]);

  const totalPayablePoisha = suppliers.reduce((sum, s) => sum + (s.payable_balance_poisha || 0), 0);
  const totalAdvancesPoisha = suppliers.reduce((sum, s) => sum + (s.advance_balance_poisha || 0), 0);

  const selectedSupplier = suppliers.find((s) => s.id === selectedSupplierId) || suppliers[0];

  const handleSaveDraft = () => {
    const supName = suppliers.find((s) => s.id === purchaseSupplierId)?.name || 'Selected Supplier';
    const activeProd = productList.find((p) => p.id === productId);
    const prodName = activeProd ? `${activeProd.name} (${activeProd.sku || `PROD-${activeProd.id}`})` : 'Catalog Item';
    const uCost = Number(unitCost) || productPreviousCost || 0;
    const q = Number(qty) || 1;
    setMemoDraft({
      id: Date.now(),
      fileName: `${batchCode || 'draft'}.draft`,
      supplier_name: supName,
      date: purchaseDate,
      item_name: prodName,
      unit_cost_taka: uCost,
      total_cost_taka: uCost * q,
    });
    if (showToast) showToast('Purchase draft staged on the right — click Save purchase to post to ledger.', 'info');
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseSupplierId || !productId || !qty || unitCost === '') {
      if (showToast) showToast('Select supplier, product, quantity, and unit cost.', 'error');
      return;
    }

    setIsSavingPurchase(true);
    setPurchaseSuccess('');
    try {
      const idemKey = purchaseIdemKeyRef.current || newIdempotencyKey('pur');
      purchaseIdemKeyRef.current = idemKey;
      await apiSuppliers.createPurchase({
        supplierId: Number(purchaseSupplierId),
        productId: Number(productId),
        qty: Number(qty),
        unitCost: Number(unitCost),
        date: purchaseDate,
        paidAmount: Number(paidAmount || 0),
        batchNo: batchCode.trim() || undefined,
      }, { idempotencyKey: idemKey });
      purchaseIdemKeyRef.current = '';
      setPurchaseSuccess('Purchase saved & stock updated.');
      setMemoDraft(null);
      if (showToast) showToast('Purchase saved & stock updated.', 'success');
      setTimeout(() => setPurchaseSuccess(''), 3000);
      await loadSuppliers();
      if (selectedSupplierId && !hideSupplierPrices) await loadStatement(selectedSupplierId);
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to save purchase', 'error');
    } finally {
      setIsSavingPurchase(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierId || !paymentAmount) {
      if (showToast) showToast('Select a supplier and enter payment amount.', 'error');
      return;
    }

    setIsSubmittingPayment(true);
    try {
      const idemKey = paymentIdemKeyRef.current || newIdempotencyKey('sup-pay');
      paymentIdemKeyRef.current = idemKey;
      await apiSuppliers.paySupplier({
        supplierId: selectedSupplierId,
        amount: parseFloat(paymentAmount),
        date: paymentDate,
        note: paymentNote,
      }, { idempotencyKey: idemKey });
      paymentIdemKeyRef.current = '';
      setPaymentModalOpen(false);
      setPaymentAmount('');
      setPaymentNote('');
      if (showToast) showToast('Supplier payment recorded.', 'success');
      await loadSuppliers();
      if (!hideSupplierPrices) await loadStatement(selectedSupplierId);
    } catch (err: any) {
      if (showToast) showToast(err.message || 'Failed to record payment', 'error');
    } finally {
      setIsSubmittingPayment(false);
    }
  };

  const calculatedBatchTotal = (Number(qty) || 0) * (Number(unitCost) || 0);

  return (
    <div className="flex flex-col gap-6 w-full pb-12">
      {/* View Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between pb-4 gap-4 border-b border-slate-200/80">
        <div className="flex flex-col">
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">Suppliers &amp; purchases</h1>
          <p className="text-sm text-slate-600 mt-1 tabular-nums">
            {hideSupplierPrices ? 'Payable totals restricted' : `${formatMoney(totalPayablePoisha)} payable`} across {suppliers.length} suppliers · ledger live
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            onClick={() => setAddSupplierModalOpen(true)}
            className="border border-[#025033] bg-[#E6F7EF] hover:bg-[#CAE4D8] text-[#025033] px-4 py-2 rounded-xl text-sm font-bold shadow-sm transition"
          >
            + Add supplier
          </button>
          <button
            onClick={() => setPaymentModalOpen(true)}
            className="border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 px-4 py-2 rounded-xl text-sm font-semibold shadow-sm transition"
          >
            Record payment
          </button>
          <button
            onClick={() => (onOpenNewPurchase ? onOpenNewPurchase() : purchaseFormRef.current?.scrollIntoView({ behavior: 'smooth' }))}
            className="bg-[#062E1F] hover:bg-[#0B3B28] text-white px-4.5 py-2 rounded-xl text-sm font-semibold shadow-sm transition"
          >
            New purchase
          </button>
        </div>
      </div>

      {/* 3-Pane Layout matching Improvements/2.jpeg */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Pane 1: Suppliers Master List (~25% width / col-span-3) */}
        <div className="no-print lg:col-span-3 flex flex-col gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-800 uppercase tracking-wider">Suppliers</span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">
                  {suppliers.length}
                </span>
              </div>
              <button
                onClick={() => setAddSupplierModalOpen(true)}
                className="text-sm font-bold text-[#025033] hover:underline"
              >
                + Add
              </button>
            </div>

            {/* Vendor Items List */}
            <div className="divide-y divide-slate-100 max-h-[500px] overflow-y-auto">
              {loading && suppliers.length === 0 ? (
                <div className="p-6 text-center text-sm text-slate-400">Loading suppliers...</div>
              ) : (
                suppliers.map((s) => {
                const isSelected = s.id === selectedSupplierId;
                return (
                  <button
                    key={s.id}
                    onClick={() => setSelectedSupplierId(s.id)}
                    className={`w-full text-left p-3.5 transition flex flex-col gap-1 border-l-4 ${
                      isSelected
                        ? 'bg-[#E6F7EF] border-[#025033]'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className={`text-sm font-bold truncate ${isSelected ? 'text-[#025033]' : 'text-slate-900'}`}>
                        {s.name}
                      </span>
                      <span className="text-sm font-bold text-slate-900 font-mono tabular-nums shrink-0 ml-2">
                        {s.payable_balance_poisha === null || s.payable_balance_poisha === undefined
                          ? <span className="text-xs font-sans text-slate-400">Restricted</span>
                          : formatMoney(s.payable_balance_poisha)}
                      </span>
                    </div>
                    <span className="text-xs text-slate-500 leading-normal tabular-nums">
                      {s.advance_balance_poisha > 0 ? `Advance paid ${formatMoney(s.advance_balance_poisha)} · ` : ''}{s.categories_summary || 'General supplier'}
                    </span>
                  </button>
                );
              }))}
            </div>

            {/* Bottom Dark Banner */}
            <div className="p-4 bg-[#062E1F] text-white flex flex-col gap-1.5 text-xs font-semibold border-t border-[#0A3725]">
              <div className="flex items-center justify-between">
                <span className="text-[#8CAFA0]">TOTAL PAYABLE</span>
                <span className="font-bold text-sm font-mono tabular-nums">{hideSupplierPrices ? 'Restricted' : formatMoney(totalPayablePoisha)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-[#8CAFA0]">
                <span>Advances paid out</span>
                <span className="font-medium font-mono tabular-nums">{formatMoney(totalAdvancesPoisha)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Pane 2: Selected Supplier Statement & Running Ledger (~42% width / col-span-5) */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          <div className="print-area bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-5">
            {/* Vendor Header */}
            <div className="flex items-start justify-between pb-3 border-b border-slate-100">
              <div className="flex flex-col">
                <h2 className="text-base font-bold text-slate-900">{selectedSupplier?.name || 'Supplier'}</h2>
                <span className="text-xs text-slate-500 mt-0.5">
                  {[selectedSupplier?.address, selectedSupplier?.phone].filter(Boolean).join(' · ')}{selectedSupplier?.terms_days ? ` · ${selectedSupplier.terms_days}d terms` : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-[#E6F7EF] text-[#025033] border border-[#CAE4D8] tabular-nums">
                  {selectedSupplier?.payable_balance_poisha === null || selectedSupplier?.payable_balance_poisha === undefined
                    ? 'Payable Restricted'
                    : `Payable ${formatMoney(selectedSupplier?.payable_balance_poisha)}`}
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="no-print text-xs font-semibold px-2.5 py-1 border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
                >
                  Statement
                </button>
              </div>
            </div>

            {/* Section 1: PURCHASE BATCHES */}
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  PURCHASE BATCHES
                </span>
                {statementLoading && (
                  <span className="text-xs text-slate-500">Syncing statement...</span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-bold text-slate-600">
                      <th className="py-2.5 px-3">BATCH</th>
                      <th className="py-2.5 px-3">DATE</th>
                      <th className="py-2.5 px-3">ITEMS</th>
                      <th className="py-2.5 px-3 text-right">VALUE</th>
                      <th className="py-2.5 px-3 text-right">STATUS</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-normal">
                    {statement?.batches && statement.batches.length > 0 ? (
                      statement.batches.map((b: any, idx: number) => (
                        <tr key={b.batch_no || idx} className="hover:bg-slate-50">
                          <td className="py-2.5 px-3 font-semibold text-slate-800 whitespace-nowrap">{b.batch_no}</td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{b.date || b.purchase_date}</td>
                          <td className="py-2.5 px-3 text-slate-700 truncate max-w-[130px]">{b.items_summary}</td>
                          <td className="py-2.5 px-3 text-right font-bold font-mono tabular-nums text-slate-900 whitespace-nowrap">{formatMoney(b.total_value_poisha ?? b.total_cost_poisha)}</td>
                          <td className="py-2.5 px-3 text-right">
                            {renderBatchStatusBadge(b.status)}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-500 text-sm">
                          {hideSupplierPrices ? 'Purchase batch pricing is restricted for Manager role.' : 'No purchase batches recorded.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Section 2: PAYMENTS & RUNNING BALANCE */}
            <div className="flex flex-col gap-2.5 pt-2 border-t border-slate-100">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                PAYMENTS &amp; RUNNING BALANCE
              </span>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-bold text-slate-600">
                      <th className="py-2.5 px-3">DATE</th>
                      <th className="py-2.5 px-3">ENTRY</th>
                      <th className="py-2.5 px-3">METHOD</th>
                      <th className="py-2.5 px-3 text-right">AMOUNT</th>
                      <th className="py-2.5 px-3 text-right">BALANCE</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-normal">
                    {(statement?.running_ledger || statement?.ledger || []).length > 0 ? (
                      (statement?.running_ledger || statement?.ledger || []).map((l: any) => {
                        const isPayment = l.amount_poisha < 0 || l.kind === 'payment';
                        return (
                          <tr key={l.id} className="hover:bg-slate-50">
                            <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">{l.date}</td>
                            <td className="py-2.5 px-3 text-slate-800 font-medium">{l.entry}</td>
                            <td className="py-2.5 px-3 text-slate-600 capitalize">{l.method || 'Cash'}</td>
                            <td className={`py-2.5 px-3 text-right font-bold font-mono tabular-nums whitespace-nowrap ${isPayment ? 'text-emerald-700' : 'text-slate-900'}`}>
                              {isPayment ? `-${formatMoney(Math.abs(l.amount_poisha))}` : formatMoney(l.amount_poisha)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold font-mono tabular-nums text-slate-900 whitespace-nowrap">
                              {formatMoney(l.running_balance_poisha ?? l.balance_poisha)}
                            </td>
                          </tr>
                        );
                      })
                    ) : (
                      <tr>
                        <td colSpan={5} className="py-4 text-center text-slate-500 text-sm">
                          {hideSupplierPrices ? 'Supplier running ledger is restricted for Manager role.' : 'No ledger timeline records found.'}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Advance Footnote */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed flex items-center justify-between">
              <span>
                {statement?.advance_note || (
                  ((statement?.supplier?.advance_balance_poisha ?? selectedSupplier?.advance_balance_poisha ?? 0) > 0)
                    ? `An advance of ${formatMoney(statement?.supplier?.advance_balance_poisha ?? selectedSupplier?.advance_balance_poisha)} is recorded with this supplier.`
                    : 'No unbilled advance payments pending for this vendor.'
                )}
              </span>
              <span className="font-bold text-slate-900 shrink-0 ml-3 text-sm">
                {formatMoney(selectedSupplier?.payable_balance_poisha)}
              </span>
            </div>
          </div>
        </div>

        {/* Pane 3: New Purchase Form & Memo OCR Draft (~33% width / col-span-4) */}
        <div ref={purchaseFormRef} className="no-print lg:col-span-4 flex flex-col gap-6">
          {/* Card: New purchase */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="text-base font-bold text-slate-900">New purchase</span>
              <span className="text-xs font-semibold text-slate-500">Posts to stock on save</span>
            </div>

            {purchaseSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-semibold flex items-center gap-2">
                <CheckIcon className="w-4 h-4 shrink-0" />
                <span>{purchaseSuccess}</span>
              </div>
            )}

            <form onSubmit={handleSavePurchase} className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Supplier</label>
                <select
                  value={purchaseSupplierId}
                  onChange={(e) => setPurchaseSupplierId(Number(e.target.value))}
                  className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-slate-700">Purchase date</label>
                  <input
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-slate-700">Batch code</label>
                  <input
                    type="text"
                    value={batchCode}
                    onChange={(e) => setBatchCode(e.target.value)}
                    className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Product SKU</label>
                <select
                  value={productId}
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    setProductId(id);
                    const prod = productList.find((p) => p.id === id);
                    if (prod) {
                      setProductSku(prod.sku || '');
                      const cost = prod.purchase_price ? prod.purchase_price / 100 : (prod.cost_price ? prod.cost_price / 100 : 0);
                      setProductPreviousCost(cost);
                      if (!unitCost || unitCost === 0) {
                        setUnitCost(cost || '');
                      }
                    }
                  }}
                  className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                >
                  {productList.length === 0 ? (
                    <option value="">No products in catalog</option>
                  ) : (
                    productList.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku ? `${p.sku} — ` : ''}{p.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-slate-700">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={qty}
                    onChange={(e) => setQty(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-bold text-slate-700">Unit cost ({sym})</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                  />
                </div>
              </div>

              {/* Dynamic Batch Total */}
              <div className="flex items-center justify-between text-sm py-2 px-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-slate-600 font-medium">Batch total:</span>
                <span className="font-bold text-slate-900 text-base">{sym}{calculatedBatchTotal.toLocaleString()}</span>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-bold text-slate-700">Paid upfront now ({sym}, optional)</label>
                <input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full text-sm px-3.5 py-2.5 border border-slate-200 rounded-xl bg-white text-slate-900 font-medium focus:outline-none focus:ring-1 focus:ring-[#062E1F]"
                />
              </div>

              {/* FIFO Versioned Cost Price Note */}
              <div className="p-3 rounded-xl bg-[#FAFCF9] border border-slate-200 text-xs text-slate-700 leading-relaxed">
                Saving opens a new dated cost price of <strong>{sym}{unitCost || 0}</strong> for <strong>{productSku}</strong> from {purchaseDate}. Orders delivered before then keep <strong>{sym}{productPreviousCost}</strong>.
              </div>

              {/* Memo Photo OCR Upload Input */}
              <input
                type="file"
                ref={memoFileInputRef}
                accept="image/*,.pdf"
                onChange={handleMemoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => memoFileInputRef.current?.click()}
                className="w-full text-center border border-dashed border-slate-300 hover:border-[#062E1F] bg-slate-50 hover:bg-white text-slate-700 hover:text-slate-900 py-2.5 rounded-xl text-sm font-semibold transition flex items-center justify-center gap-2"
              >
                <CameraIcon className="w-4 h-4 shrink-0" />
                <span>Upload memo photo for OCR draft</span>
              </button>

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="w-1/2 border border-slate-200 hover:bg-slate-50 text-slate-700 py-2.5 rounded-xl text-sm font-semibold transition"
                >
                  Save draft
                </button>
                <button
                  type="submit"
                  disabled={isSavingPurchase}
                  className="w-1/2 bg-[#062E1F] hover:bg-[#0B3B28] text-white py-2.5 rounded-xl text-sm font-semibold shadow-sm transition disabled:opacity-50"
                >
                  {isSavingPurchase ? 'Saving...' : 'Save purchase'}
                </button>
              </div>
            </form>
          </div>

          {/* Card: Memo photo — draft */}
          {memoDraft && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-base font-bold text-slate-900">Memo photo — draft</span>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  Nothing saved yet
                </span>
              </div>

              {/* Thumbnail representation */}
              <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="w-10 h-10 rounded-lg bg-slate-200 text-slate-700 flex items-center justify-center shrink-0">
                  <FileTextIcon className="w-5 h-5" />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-semibold text-slate-800 truncate">{memoDraft.fileName}</span>
                  <span className="text-xs text-slate-600">Scanned memo image</span>
                </div>
              </div>

              {/* WHAT WE READ */}
              <div className="flex flex-col gap-2 pt-1 text-sm">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">WHAT WE READ</span>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Supplier:</span>
                  <span className="font-semibold text-slate-800">{memoDraft.supplier_name}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Date:</span>
                  <span className="font-semibold text-slate-800">{memoDraft.date}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Item:</span>
                  <span className="font-semibold text-slate-800">{memoDraft.item_name}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-slate-100">
                  <span className="text-slate-600">Unit cost:</span>
                  <span className="font-semibold text-slate-800">{sym}{memoDraft.unit_cost_taka}</span>
                </div>
                <div className="flex justify-between py-1">
                  <span className="text-slate-600">Total:</span>
                  <span className="font-bold text-slate-900">{sym}{memoDraft.total_cost_taka?.toLocaleString()}</span>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-600">
                <span className="leading-normal">
                  Check every line. The draft is filled in on the left, and nothing reaches the ledger until you press Save purchase.
                </span>
                <button
                  type="button"
                  onClick={() => setMemoDraft(null)}
                  className="text-xs font-bold text-red-700 hover:underline ml-3 shrink-0"
                >
                  Discard
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Record Payment Modal */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-neutral-950 rounded-3xl max-w-md w-full p-5 sm:p-7 shadow-2xl flex flex-col gap-5 border border-neutral-200 dark:border-neutral-800">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Record supplier payment
                </h3>
                <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-400 mt-0.5">
                  Settles supplier payable balance and updates your cash account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalOpen(false)}
                aria-label="Close modal"
                className="text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="flex flex-col gap-4">
              <div className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/50">
                <label className="text-xs font-medium text-neutral-600 dark:text-neutral-400 block">Supplier</label>
                <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                  {selectedSupplier?.name}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Amount ({sym})</label>
                  <input
                    type="number"
                    required
                    min="1"
                    placeholder="4000"
                    value={paymentAmount}
                    onChange={(e) => setPaymentAmount(e.target.value)}
                    className="h-12 text-sm font-medium px-3.5 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  />
                </div>

                <div className="flex flex-col gap-2">
                  <label className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Payment Date</label>
                  <input
                    type="date"
                    required
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="h-12 text-sm font-medium px-3.5 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Note / Reference</label>
                <input
                  type="text"
                  placeholder="e.g. Bank IMPS / TrxID reference"
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  className="h-12 text-sm font-medium px-3.5 border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="rounded-xl px-5 h-11 border border-neutral-300 dark:border-neutral-700 bg-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800 text-sm font-medium text-neutral-800 dark:text-neutral-200 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingPayment}
                  className="px-6 h-11 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 dark:text-neutral-900 text-white rounded-xl text-sm font-medium transition disabled:opacity-50"
                >
                  {isSubmittingPayment ? 'Recording…' : 'Post payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Add Supplier Modal (PDF Requirement 7) */}
      {addSupplierModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="bg-white dark:bg-neutral-950 rounded-3xl p-5 sm:p-7 border border-neutral-200 dark:border-neutral-800 max-w-lg w-full shadow-2xl flex flex-col gap-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-semibold text-neutral-900 dark:text-neutral-100">
                  Add New Supplier
                </h3>
                <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-0.5">
                  Register vendor for purchasing, stock batches &amp; running ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAddSupplierModalOpen(false)}
                aria-label="Close modal"
                className="text-neutral-400 hover:text-neutral-700 dark:text-neutral-500 dark:hover:text-neutral-200 p-2 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                <CloseIcon className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSupplier} className="flex flex-col gap-4">
              <div>
                <label className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 mb-2">
                  Supplier Name <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Global Fabrics Ltd"
                  value={newSupName}
                  onChange={(e) => setNewSupName(e.target.value)}
                  className="w-full h-12 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 mb-2">
                    Phone Number
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. +1 555-0192"
                    value={newSupPhone}
                    onChange={(e) => setNewSupPhone(e.target.value)}
                    className="w-full h-12 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 mb-2">
                    Credit Terms (Days)
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="30"
                    value={newSupTerms}
                    onChange={(e) => setNewSupTerms(e.target.value)}
                    className="w-full h-12 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 mb-2">
                  Address / Market Location
                </label>
                <input
                  type="text"
                  placeholder="e.g. Unit 42, Wholesale District"
                  value={newSupAddress}
                  onChange={(e) => setNewSupAddress(e.target.value)}
                  className="w-full h-12 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-neutral-900 dark:text-neutral-100 mb-2">
                  Material Categories
                </label>
                <input
                  type="text"
                  placeholder="e.g. Textiles, Packaging, Components"
                  value={newSupCategory}
                  onChange={(e) => setNewSupCategory(e.target.value)}
                  className="w-full h-12 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-xl px-3.5 text-sm font-medium text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-neutral-900/15 dark:focus:ring-neutral-100/20"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-neutral-200 dark:border-neutral-800">
                <button
                  type="button"
                  onClick={() => setAddSupplierModalOpen(false)}
                  className="rounded-xl px-5 h-11 border border-neutral-300 dark:border-neutral-700 bg-transparent hover:bg-neutral-100 dark:hover:bg-neutral-800 text-sm font-medium text-neutral-800 dark:text-neutral-200 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingSupplier}
                  className="px-6 h-11 bg-neutral-900 hover:bg-neutral-800 dark:bg-neutral-100 dark:hover:bg-neutral-200 dark:text-neutral-900 text-white rounded-xl text-sm font-medium transition disabled:opacity-50"
                >
                  {isSavingSupplier ? 'Saving…' : 'Add Supplier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function renderBatchStatusBadge(status: string) {
  const s = status?.toLowerCase() || '';
  if (s === 'paid') {
    return <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">Paid</span>;
  }
  if (s === 'part_paid') {
    return <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">Part paid</span>;
  }
  return <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-800 border border-rose-200">Unpaid</span>;
}
