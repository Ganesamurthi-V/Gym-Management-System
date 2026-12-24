'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { invalidateInventoryCache, invalidateInventoryItemCache } from '@/app/owner/inventory/actions'
import { format } from 'date-fns'
import { formatIST } from '@/lib/utils'
import {
  Package, Pencil, Trash2, ShoppingCart, X,
  CheckCircle2, ShieldAlert, Tag, ArrowLeft, Clock
} from 'lucide-react'
import Link from 'next/link'
import { isDuplicateResponse, newSubmission, postOnce, postSettled, type IdempotencySlot } from '@/lib/api/idempotency-client'
import { api, GymFlowAPIError } from '@/lib/api/client'
import { useOptimistic, useOptimisticMutate } from '@/lib/hooks/useOptimistic'
import { isTempId, removeById, tempId } from '@/lib/optimistic/core'
import { optimisticErrorMessage } from '@/lib/optimistic/errors'
import {
  inventoryError, settleWithin, siblingRows, stockAfterSale, withProduct, withSale, withVariant, withoutSale,
} from '@/lib/optimistic/inventory'

interface InventoryProduct {
  id: string
  gym_id: string
  product_name: string
  brand: string | null
  category: string | null
  sku: string | null
  description: string | null
  variant_name: string
  cost_price: number
  selling_price: number
  member_price: number | null
  initial_stock: number
  low_stock_threshold: number | null
  created_at: string
  updated_at: string
}

interface InventorySale {
  id: string
  product_name: string
  variant_name: string
  quantity: number
  unit_price: number
  total_price: number
  payment_mode: string
  sold_at: string
}

interface Props {
  product: InventoryProduct
  gymId: string
  sales: InventorySale[]
  siblings: Partial<InventoryProduct>[]
}

type Sibling = Partial<InventoryProduct> & { id: string }

const EMPTY_VARIANT = {
  variant_name: '', sku: '', cost_price: '', selling_price: '', member_price: '', initial_stock: '', low_stock_threshold: ''
}

function formFrom(product: InventoryProduct) {
  return {
    product_name: product.product_name,
    brand: product.brand || '',
    category: product.category || '',
    sku: product.sku || '',
    description: product.description || '',
    variant_name: product.variant_name,
    cost_price: String(product.cost_price),
    selling_price: String(product.selling_price),
    member_price: product.member_price ? String(product.member_price) : '',
    initial_stock: String(product.initial_stock),
    low_stock_threshold: product.low_stock_threshold ? String(product.low_stock_threshold) : '',
  }
}

export default function InventoryDetailClient({ product: serverProduct, gymId, sales: serverSales, siblings: serverSiblings }: Props) {
  const router = useRouter()

  const server = useMemo(
    () => ({ product: serverProduct, sales: serverSales, siblings: serverSiblings as Sibling[] }),
    [serverProduct, serverSales, serverSiblings],
  )
  // Scoped by product, so leaving and coming back while a save is in flight still shows it as saving.
  const { value, mutate, isPending } = useOptimistic(server, `inventory-item:${serverProduct.id}`)
  const { product, sales } = value
  const siblings = siblingRows(value.siblings, product)
  // The list page (InventoryRows) shows this scope, so a delete started here is already applied there.
  const mutateList = useOptimisticMutate<{ id: string }[]>('inventory')

  // Sell, edit and sale delete all write the stock count, so only one of them saves at a time.
  const stockBusy = isPending('stock')
  const variantBusy = isPending('variant')

  // Modal states
  const [showEditModal, setShowEditModal] = useState(false)
  const [showSellModal, setShowSellModal] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [showAddVariantModal, setShowAddVariantModal] = useState(false)

  // Action states
  const [editError, setEditError] = useState('')
  const [sellError, setSellError] = useState('')
  const [variantError, setVariantError] = useState('')
  const [success, setSuccess] = useState('')

  // Edit form
  const [editForm, setEditForm] = useState(() => formFrom(product))
  /** The stock shown when the edit dialog was opened. */
  const openedStock = useRef('')

  // Add Variant form
  const [addVariantForm, setAddVariantForm] = useState(EMPTY_VARIANT)

  // Sell form
  const [sellQty, setSellQty] = useState('1')
  const [sellUnitPrice, setSellUnitPrice] = useState(String(product.selling_price))
  const [sellPaymentMode, setSellPaymentMode] = useState('cash')
  const idemSlot: IdempotencySlot = useRef(null)
  const variantSlot = useRef<{ fingerprint: string; key: string } | null>(null)

  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const modalOpen = useRef(false)
  modalOpen.current = showEditModal || showSellModal || showDeleteConfirm || showAddVariantModal

  /** A failed save may reopen its dialog only if the user is still here and not in another one. */
  const canReopen = () => mounted.current && !modalOpen.current
  /** Deleted on another device: this page is about to go, and a dialog on it would take the message with it. */
  const productGone = (err: unknown) => err instanceof GymFlowAPIError && err.status === 404

  const flash = (message: string, ms = 3000) => {
    setSuccess(message)
    setTimeout(() => setSuccess(''), ms)
  }

  // --- Handlers ---

  const openEdit = () => {
    setEditForm(formFrom(product))
    openedStock.current = String(product.initial_stock)
    setEditError('')
    setShowEditModal(true)
  }

  const openSell = () => {
    // Opened afresh, so this is a new sale: a key left over from a lost response would make the
    // server call it a duplicate and drop it. The dialog reopened by a failed save keeps its key.
    newSubmission(idemSlot)
    setSellUnitPrice(String(product.selling_price))
    setSellError('')
    setShowSellModal(true)
  }

  const handleEdit = () => {
    const body = {
      product_name: editForm.product_name,
      brand: editForm.brand || null,
      category: editForm.category || null,
      sku: editForm.sku || null,
      description: editForm.description || null,
      variant_name: editForm.variant_name,
      cost_price: parseFloat(editForm.cost_price),
      selling_price: parseFloat(editForm.selling_price),
      member_price: editForm.member_price ? parseFloat(editForm.member_price) : null,
      // Only when the owner changed it: sending the old number back wiped out a sale made meanwhile on another phone.
      ...(editForm.initial_stock !== openedStock.current && { initial_stock: parseInt(editForm.initial_stock, 10) }),
      low_stock_threshold: editForm.low_stock_threshold ? parseInt(editForm.low_stock_threshold, 10) : null,
    }
    if (![body.cost_price, body.selling_price, body.initial_stock ?? 0].every(n => n >= 0)) {
      setEditError('Enter the cost price, selling price and stock as 0 or more.')
      return
    }
    setShowEditModal(false)
    setEditError('')
    setSuccess('')
    void mutate({
      key: 'stock',
      apply: v => withProduct(v, body),
      commit: async () => {
        await api.patch(`/api/inventory/${product.id}`, body)
        await settleWithin(invalidateInventoryItemCache(gymId, product.id))
      },
      onSuccess: () => flash('Product updated successfully'),
      onRollback: err => {
        if (!canReopen() || productGone(err)) return false
        setEditError(optimisticErrorMessage(err))
        setShowEditModal(true)
        return true
      },
    })
  }

  const handleSell = () => {
    const qty = parseInt(sellQty, 10)
    const unitPrice = parseFloat(sellUnitPrice)
    if (stockBusy || !qty || qty < 1 || qty > product.initial_stock || isNaN(unitPrice) || unitPrice < 0) return

    const payload = {
      inventoryId: product.id,
      quantity: qty,
      unitPrice: unitPrice,
      paymentMode: sellPaymentMode,
    }
    const row: InventorySale = {
      id: tempId(),
      product_name: product.product_name,
      variant_name: product.variant_name,
      quantity: qty,
      unit_price: unitPrice,
      total_price: qty * unitPrice,
      payment_mode: sellPaymentMode,
      sold_at: new Date().toISOString(),
    }
    const stock = stockAfterSale(product.initial_stock, qty)
    setShowSellModal(false)
    setSellError('')
    setSuccess('')

    void mutate({
      key: 'stock',
      apply: v => withSale(v, row, stock),
      commit: async () => {
        const res = await postSettled(idemSlot, '/api/inventory/sell', payload)

        // 409 DUPLICATE_REQUEST: this sale is already saved. Not an error; the refresh shows it.
        let saved: { remaining_stock: number; sale: { total_price: number } } | null = null
        if (!(await isDuplicateResponse(res))) {
          const data = await res.json().catch(() => null)
          if (!res.ok || !data) throw inventoryError(res.status, data)
          saved = data
        }
        await settleWithin(invalidateInventoryItemCache(gymId, product.id))
        return saved
      },
      // Already recorded: the server value has the sale, so adding our guess would count it twice.
      confirm: saved => v => saved ? withSale(v, { ...row, total_price: saved.sale.total_price }, saved.remaining_stock) : v,
      onSuccess: saved => {
        setSellQty('1')
        flash(saved ? `Sold ${qty} unit${qty > 1 ? 's' : ''} — ₹${saved.sale.total_price}` : 'Sale recorded', 4000)
      },
      onRollback: err => {
        if (!canReopen() || productGone(err)) return false
        setSellError(optimisticErrorMessage(err))
        setShowSellModal(true)
        return true
      },
    })
  }

  const handleDelete = () => {
    const id = product.id
    setShowDeleteConfirm(false)
    void mutateList({
      key: id,
      apply: list => removeById(list, id),
      commit: async () => {
        const res = await fetch('/api/inventory/delete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: JSON.stringify({ inventoryId: id }),
        })
        if (!res.ok) throw inventoryError(res.status, await res.json().catch(() => null))
        await settleWithin(invalidateInventoryCache(gymId))
      },
    })
    router.push('/owner/inventory')
  }

  const handleDeleteSale = (sale: InventorySale) => {
    if (!confirm('Are you sure you want to delete this sale? The stock will be restored.')) return

    const stock = product.initial_stock + sale.quantity
    setSuccess('')
    void mutate({
      key: 'stock',
      apply: v => withoutSale(v, sale.id, stock),
      commit: async () => {
        const res = await fetch(`/api/inventory/sales/${sale.id}`, {
          method: 'DELETE',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data) throw inventoryError(res.status, data)
        await settleWithin(invalidateInventoryItemCache(gymId, product.id))
        return data as { restoredQuantity: number }
      },
      onSuccess: data => flash(`Sale deleted and ${data.restoredQuantity} units restored to stock.`, 4000),
    })
  }

  const handleAddVariant = () => {
    const variant = {
      product_name: product.product_name,
      brand: product.brand,
      category: product.category,
      description: product.description,
      variant_name: addVariantForm.variant_name,
      sku: addVariantForm.sku || null,
      cost_price: parseFloat(addVariantForm.cost_price),
      selling_price: parseFloat(addVariantForm.selling_price),
      member_price: addVariantForm.member_price ? parseFloat(addVariantForm.member_price) : null,
      initial_stock: parseInt(addVariantForm.initial_stock, 10),
      low_stock_threshold: addVariantForm.low_stock_threshold ? parseInt(addVariantForm.low_stock_threshold, 10) : null,
    }
    if (![variant.cost_price, variant.selling_price, variant.initial_stock].every(n => n >= 0)) {
      setVariantError('Enter the cost price, selling price and stock as 0 or more.')
      return
    }
    const row: Sibling = { ...variant, id: tempId() }
    setShowAddVariantModal(false)
    setVariantError('')
    setSuccess('')

    void mutate({
      key: 'variant',
      apply: v => withVariant(v, row),
      commit: async () => {
        const res = await postOnce<{ data: { id: string }[] }>(variantSlot, '/api/inventory', { variants: [variant] })
        await settleWithin(invalidateInventoryCache(gymId))
        return res?.data[0]
      },
      // Saved by an earlier attempt: the server value already has it.
      confirm: saved => v => saved ? withVariant(v, { ...row, id: saved.id }) : v,
      onSuccess: () => {
        setAddVariantForm(EMPTY_VARIANT)
        flash('Variant added successfully')
      },
      onRollback: err => {
        if (!canReopen()) return false
        setVariantError(optimisticErrorMessage(err))
        setShowAddVariantModal(true)
        return true
      },
    })
  }

  const [dateRange, setDateRange] = useState(() => {
    const today = new Date()
    return {
      start: new Date(today.setHours(0, 0, 0, 0)),
      end: new Date(today.setHours(23, 59, 59, 999))
    }
  })

  const filteredSales = useMemo(() => sales.filter(sale => {
    const saleDate = new Date(sale.sold_at)
    return saleDate >= dateRange.start && saleDate <= dateRange.end
  }), [sales, dateRange])

  const { totalSalesRevenue, totalUnitsSold } = useMemo(() => ({
    totalSalesRevenue: filteredSales.reduce((s, sale) => s + Number(sale.total_price), 0),
    totalUnitsSold: filteredSales.reduce((s, sale) => s + sale.quantity, 0),
  }), [filteredSales])

  const activities = useMemo(() => [
    {
      id: `created-${product.id}`,
      type: 'creation',
      date: new Date(product.created_at),
      title: `Added to inventory with ${product.initial_stock} units for ₹${product.selling_price}`,
      tag: undefined
    },
    ...sales.map(sale => ({
      id: sale.id,
      type: 'sale',
      date: new Date(sale.sold_at),
      title: `Sold ${sale.quantity} unit${sale.quantity > 1 ? 's' : ''} via ${sale.payment_mode.toUpperCase()} for ₹${sale.total_price.toLocaleString('en-IN')}`,
      tag: 'Sale'
    }))
  ].sort((a, b) => b.date.getTime() - a.date.getTime()), [sales, product.id, product.created_at, product.initial_stock, product.selling_price])

  return (
    <div className="w-full flex flex-col gap-4 pb-4 xs:pb-2">
      {/* Header */}
      <div className="flex-none flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 xs:gap-3 min-w-0">
          <Link href="/owner/inventory" className="w-8 h-8 xs:w-9 xs:h-9 flex items-center justify-center rounded-xl bg-surface border border-slate-200 text-slate-500 hover:bg-slate-50 transition-all flex-shrink-0">
            <ArrowLeft className="w-4 h-4 xs:w-5 xs:h-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="text-lg xs:text-xl md:text-2xl font-bold text-slate-900 truncate">{product.product_name}</h1>
            <p className="text-xs xs:text-sm text-slate-500 mt-0.5 truncate">{product.variant_name} • {product.category || 'Uncategorized'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <button
            onClick={openEdit}
            disabled={stockBusy}
            className="h-9 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 bg-surface border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50 transition-colors"
          >
            <Pencil className="w-3.5 h-3.5" />
            Edit
          </button>
          <button
            onClick={openSell}
            disabled={product.initial_stock === 0 || stockBusy}
            aria-busy={stockBusy}
            className="h-9 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 bg-blue-500 hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed text-white transition-colors border border-blue-600"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Sell Stock</span>
            <span className="xs:hidden">Sell</span>
          </button>
          <button
            onClick={() => setShowDeleteConfirm(true)}
            disabled={stockBusy || variantBusy}
            className="h-9 px-4 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5 bg-surface border border-red-200 text-red-500 hover:bg-red-50 disabled:opacity-50 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden xs:inline">Delete</span>
          </button>
        </div>
      </div>

      {/* Status messages */}
      {success && (
        <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-700 text-sm font-medium flex items-center gap-2.5">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <p>{success}</p>
        </div>
      )}

      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-3 xl:grid-cols-4 gap-4 xs:gap-6">
        {/* Left Col: Product Details */}
        <div className="lg:col-span-1 flex flex-col gap-4 min-h-0">
          {/* Sales Summary Card */}
          <div className="card p-5 space-y-3 border-slate-100">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Sales Summary</h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-emerald-50/50 p-3 rounded-xl border border-emerald-100">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Revenue</p>
                <p className="text-lg font-bold text-emerald-600">₹{totalSalesRevenue.toLocaleString('en-IN')}</p>
                <p className="text-[10px] text-slate-400 mt-1">Total Revenue</p>
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <p className="text-[10px] font-bold text-slate-400 uppercase">Units Sold</p>
                <p className="text-lg font-bold text-slate-900">{totalUnitsSold}</p>
                <p className="text-[10px] text-slate-400 mt-1">Total Units</p>
              </div>
            </div>
          </div>

          {/* Variants Card */}
          <div className="card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">Variants</h3>
              <button 
                onClick={() => { setVariantError(''); setShowAddVariantModal(true) }}
                disabled={variantBusy}
                aria-busy={variantBusy}
                className="text-[10px] font-bold uppercase tracking-widest text-brand-600 bg-brand-50 hover:bg-brand-100 py-1.5 px-2.5 rounded-lg disabled:opacity-60 transition-colors flex items-center gap-1"
              >
                + Add Variant
              </button>
            </div>
            <div className="space-y-2">
              {siblings.map(sib => isTempId(sib.id) ? (
                <div key={sib.id} aria-busy="true" className="p-3 rounded-xl border border-slate-100 opacity-60">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-bold text-slate-700">{sib.variant_name}</p>
                    <p className="text-xs font-bold text-slate-500">₹{sib.selling_price}</p>
                  </div>
                  <p className="text-[10px] font-bold uppercase text-slate-500 mt-1">Saving...</p>
                </div>
              ) : (
                <Link 
                  key={sib.id} 
                  href={`/owner/inventory/${sib.id}`}
                  className={`block p-3 rounded-xl border transition-all ${sib.id === product.id ? 'border-blue-200 bg-blue-50/50' : 'border-slate-100 hover:border-blue-100 hover:bg-slate-50'}`}
                >
                  <div className="flex items-center justify-between">
                    <p className={`text-sm font-bold ${sib.id === product.id ? 'text-brand-900' : 'text-slate-700'}`}>
                      {sib.variant_name}
                    </p>
                    <p className="text-xs font-bold text-slate-500">₹{sib.selling_price}</p>
                  </div>
                  <div className="flex items-center gap-2 mt-1">
                     <span className={`text-[10px] font-bold uppercase ${sib.initial_stock === 0 ? 'text-red-500' : 'text-emerald-500'}`}>
                       {sib.initial_stock} in stock
                     </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>

          <div className="card p-5 space-y-4">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-7 h-7 rounded-lg bg-blue-50 flex items-center justify-center text-blue-600">
                <Package className="w-4 h-4" />
              </div>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-widest">Product Details</h3>
            </div>
            
            <div className="space-y-4">
              <div className="flex justify-between items-center pb-3 border-b border-slate-50">
                <p className="text-sm font-medium text-slate-500">Category</p>
                <p className="text-sm font-bold text-slate-900 capitalize">{product.category || 'N/A'}</p>
              </div>

              <div className="flex justify-between items-center pb-3 border-b border-slate-50">
                <p className="text-sm font-medium text-slate-500">Brand</p>
                <p className="text-sm font-bold text-slate-900">{product.brand || 'N/A'}</p>
              </div>

              <div className="flex justify-between items-center pb-3 border-b border-slate-50">
                <p className="text-sm font-medium text-slate-500">Selling Price</p>
                <p className="text-sm font-bold text-blue-600">₹{product.selling_price}</p>
              </div>

              <div className="flex justify-between items-center pb-3 border-b border-slate-50">
                <p className="text-sm font-medium text-slate-500">Cost Price</p>
                <p className="text-sm font-bold text-slate-900">₹{product.cost_price}</p>
              </div>

              <div className="flex justify-between items-center pb-3 border-b border-slate-50">
                <p className="text-sm font-medium text-slate-500">Stock</p>
                <p className={`text-sm font-bold ${product.initial_stock === 0 ? 'text-red-500' : product.initial_stock <= (product.low_stock_threshold || 5) ? 'text-amber-500' : 'text-emerald-500'}`}>
                  {product.initial_stock} in stock
                </p>
              </div>

              <div className="flex justify-between items-center pb-3">
                <p className="text-sm font-medium text-slate-500">SKU</p>
                <p className="text-sm font-bold text-slate-900">{product.sku || 'N/A'}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Right Col: Sales History */}
        <div className="lg:col-span-2 xl:col-span-3 flex flex-col min-h-0 h-full">
          <div className="card flex flex-col h-full overflow-hidden">
            <div className="flex-none px-5 py-4 border-b border-slate-100 bg-surface flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-600">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-800 uppercase tracking-wide">Sales History</h2>
                  <p className="text-xs text-slate-500 font-medium">{filteredSales.length} transaction{filteredSales.length !== 1 ? 's' : ''}</p>
                </div>
              </div>
              
              <div className="flex flex-wrap items-center gap-2 border border-slate-200 rounded-lg px-3 py-1.5 bg-surface text-sm text-slate-600">
                <Clock className="w-4 h-4 text-slate-400" />
                <input 
                  type="date" 
                  value={format(dateRange.start, 'yyyy-MM-dd')} 
                  onChange={(e) => setDateRange(prev => ({ ...prev, start: new Date(new Date(e.target.value).setHours(0,0,0,0)) }))}
                  className="bg-transparent outline-none text-xs text-slate-600"
                />
                <span>-</span>
                <input 
                  type="date" 
                  value={format(dateRange.end, 'yyyy-MM-dd')} 
                  onChange={(e) => setDateRange(prev => ({ ...prev, end: new Date(new Date(e.target.value).setHours(23,59,59,999)) }))}
                  className="bg-transparent outline-none text-xs text-slate-600"
                />
              </div>
            </div>

            {filteredSales.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-4">
                <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 border border-slate-100">
                  <ShoppingCart className="w-8 h-8 text-slate-300" />
                </div>
                <h3 className="text-sm font-bold text-slate-900 mb-1">No sales yet</h3>
                <p className="text-xs text-slate-500 max-w-[250px] mx-auto">
                  Sell stock to start tracking revenue for this product.
                </p>
              </div>
            ) : (
              <>
                <div className="flex-1 overflow-y-auto custom-scrollbar relative">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50/95 backdrop-blur-sm shadow-sm z-10">
                    <tr className="bg-slate-50/80 border-b border-slate-100">
                      <th className="px-5 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Date</th>
                      <th className="px-5 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest text-right">Qty</th>
                      <th className="px-5 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest text-right">Unit Price</th>
                      <th className="px-5 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest text-right">Total</th>
                      <th className="px-5 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest">Mode</th>
                      <th className="px-5 py-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-surface">
                    {filteredSales.map(sale => (
                      <tr key={sale.id} aria-busy={isTempId(sale.id) && stockBusy} className={`hover:bg-slate-50/80 transition-colors ${isTempId(sale.id) && stockBusy ? 'opacity-60' : ''}`}>
                        <td className="px-5 py-3 text-sm text-slate-600 font-medium">
                          <div className="flex items-center gap-2">
                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                            {formatIST(sale.sold_at, 'dd MMM yyyy, h:mm a')}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-sm font-bold text-slate-900 text-right">{sale.quantity}</td>
                        <td className="px-5 py-3 text-sm text-slate-600 text-right">₹{Number(sale.unit_price).toLocaleString('en-IN')}</td>
                        <td className="px-5 py-3 text-sm font-bold text-emerald-600 text-right">₹{Number(sale.total_price).toLocaleString('en-IN')}</td>
                        <td className="px-5 py-3">
                          <span className={`text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-md ${
                            sale.payment_mode === 'cash' ? 'bg-green-50 text-green-600' :
                            sale.payment_mode === 'upi' ? 'bg-blue-50 text-blue-600' :
                            'bg-purple-50 text-purple-600'
                          }`}>
                            {sale.payment_mode}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          {isTempId(sale.id) ? (
                            stockBusy && <span className="text-[10px] font-bold uppercase text-slate-500">Saving</span>
                          ) : (
                          <button
                            onClick={() => handleDeleteSale(sale)}
                            disabled={stockBusy}
                            className="w-7 h-7 flex items-center justify-center rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-50"
                            title="Delete Sale"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              
              {/* Sales Footer Summary */}
              <div className="flex-none p-5 bg-slate-50/50 border-t border-slate-100 flex items-center justify-between">
                <div className="text-center flex-1 border-r border-slate-200 last:border-0">
                  <p className="text-lg font-bold text-slate-900">{filteredSales.length}</p>
                  <p className="text-xs text-slate-500 font-medium">Total Transactions</p>
                </div>
                <div className="text-center flex-1 border-r border-slate-200 last:border-0">
                  <p className="text-lg font-bold text-slate-900">{totalUnitsSold}</p>
                  <p className="text-xs text-slate-500 font-medium">Total Units Sold</p>
                </div>
                <div className="text-center flex-1 border-r border-slate-200 last:border-0">
                  <p className="text-lg font-bold text-emerald-600">₹{totalSalesRevenue.toLocaleString('en-IN')}</p>
                  <p className="text-xs text-slate-500 font-medium">Total Revenue</p>
                </div>
                <div className="text-center flex-1 border-r border-slate-200 last:border-0">
                  <p className="text-lg font-bold text-slate-900">₹{filteredSales.length > 0 ? Math.round(totalSalesRevenue / filteredSales.length).toLocaleString('en-IN') : 0}</p>
                  <p className="text-xs text-slate-500 font-medium">Average Order Value</p>
                </div>
              </div>
              </>
            )}
          </div>
          
          {/* Recent Activity Card */}
          <div className="card flex flex-col mt-4 flex-none">
            <div className="flex-none px-5 py-4 border-b border-slate-100 bg-surface flex items-center gap-2.5">
              <div className="w-6 h-6 rounded bg-blue-50 flex items-center justify-center text-blue-600">
                <Tag className="w-3.5 h-3.5" />
              </div>
              <h2 className="text-xs font-bold text-slate-800 uppercase tracking-wide">Recent Activity</h2>
            </div>
            <div className="p-5 flex flex-col gap-4 max-h-64 overflow-y-auto">
              {activities.slice(0, 5).map((act, i) => (
                <div key={act.id} className="relative pl-6 pb-2">
                  <div className="absolute left-1.5 top-1.5 w-2 h-2 rounded-full bg-blue-500 z-10"></div>
                  {i !== activities.slice(0, 5).length - 1 && (
                    <div className="absolute left-2.5 top-3 w-px h-full bg-blue-100"></div>
                  )}
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="text-xs font-medium text-slate-500 mb-0.5">{formatIST(act.date, 'dd MMM yyyy, h:mm a')}</p>
                      <p className="text-sm font-medium text-slate-900">{act.title}</p>
                    </div>
                    {act.tag && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-600">
                        {act.tag}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {activities.length > 5 && (
              <div className="p-3 border-t border-slate-100 text-center">
                <button className="text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors">
                  View All Activity ⌄
                </button>
              </div>
            )}
          </div>

        </div>
      </div>

      {/* ============ EDIT MODAL ============ */}
      {showEditModal && (
        <div className="modal-overlay fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm">
          <div className="bg-surface rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-surface z-10">
              <h3 className="font-bold text-slate-900">Edit Product</h3>
              <button onClick={() => setShowEditModal(false)} className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Product Name *</label>
                <input
                  type="text"
                  value={editForm.product_name}
                  onChange={e => setEditForm(f => ({ ...f, product_name: e.target.value }))}
                  className="input-field"
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Brand</label>
                  <input
                    type="text"
                    value={editForm.brand}
                    onChange={e => setEditForm(f => ({ ...f, brand: e.target.value }))}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Category</label>
                  <select
                    value={editForm.category}
                    onChange={e => setEditForm(f => ({ ...f, category: e.target.value }))}
                    className="input-field"
                  >
                    <option value="">Select...</option>
                    <option value="supplements">Supplements</option>
                    <option value="apparel">Apparel</option>
                    <option value="accessories">Accessories</option>
                    <option value="equipment">Equipment</option>
                    <option value="beverages">Beverages</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">SKU</label>
                  <input
                    type="text"
                    value={editForm.sku}
                    onChange={e => setEditForm(f => ({ ...f, sku: e.target.value.toUpperCase() }))}
                    className="input-field font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Variant *</label>
                  <input
                    type="text"
                    value={editForm.variant_name}
                    onChange={e => setEditForm(f => ({ ...f, variant_name: e.target.value }))}
                    className="input-field"
                    required
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Cost Price *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={editForm.cost_price}
                      onChange={e => setEditForm(f => ({ ...f, cost_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Selling Price *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={editForm.selling_price}
                      onChange={e => setEditForm(f => ({ ...f, selling_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Member Price</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={editForm.member_price}
                      onChange={e => setEditForm(f => ({ ...f, member_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Current Stock *</label>
                  <input
                    type="number"
                    value={editForm.initial_stock}
                    onChange={e => setEditForm(f => ({ ...f, initial_stock: e.target.value }))}
                    className="input-field"
                    min="0"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Low Stock Alert</label>
                  <input
                    type="number"
                    value={editForm.low_stock_threshold}
                    onChange={e => setEditForm(f => ({ ...f, low_stock_threshold: e.target.value }))}
                    className="input-field"
                    min="0"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Description</label>
                <textarea
                  value={editForm.description}
                  onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))}
                  className="input-field resize-none h-20"
                />
              </div>
              {editError && <p role="alert" className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{editError}</p>}
            </div>
            <div className="p-5 border-t border-slate-100 flex justify-end gap-2 sticky bottom-0 bg-surface">
              <button onClick={() => setShowEditModal(false)} className="btn-secondary py-2 px-4 text-xs">Cancel</button>
              <button
                onClick={handleEdit}
                disabled={stockBusy || !editForm.product_name || !editForm.variant_name}
                className="btn-primary py-2 px-6 text-xs flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ SELL MODAL ============ */}
      {showSellModal && (
        <div className="modal-overlay fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm">
          <div className="bg-surface rounded-2xl shadow-xl w-full max-w-sm">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-900">Sell Stock</h3>
              <button onClick={() => setShowSellModal(false)} className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                <p className="text-xs font-bold text-slate-400 uppercase">Product</p>
                <p className="text-sm font-bold text-slate-900">{product.product_name} — {product.variant_name}</p>
                <p className="text-xs text-slate-500 mt-1">Available: <span className="font-bold">{product.initial_stock} units</span> • ₹{product.selling_price}/unit</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Quantity</label>
                  <input
                    type="number"
                    value={sellQty}
                    onChange={e => setSellQty(e.target.value)}
                    className="input-field"
                    min="1"
                    max={String(product.initial_stock)}
                    autoFocus
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Unit Price</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={sellUnitPrice}
                      onChange={e => setSellUnitPrice(e.target.value)}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Payment Mode</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['cash', 'upi', 'card'] as const).map(mode => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSellPaymentMode(mode)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold uppercase tracking-wider border transition-all ${
                        sellPaymentMode === mode
                          ? 'bg-brand-500 text-white border-brand-600'
                          : 'bg-surface text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {parseInt(sellQty) > 0 && !isNaN(parseFloat(sellUnitPrice)) && (
                <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-100 flex items-center justify-between">
                  <p className="text-xs font-bold text-emerald-700">Total Amount</p>
                  <p className="text-sm font-black text-emerald-700">
                    ₹{(parseInt(sellQty) * parseFloat(sellUnitPrice)).toLocaleString('en-IN')}
                  </p>
                </div>
              )}
              {sellError && <p role="alert" className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{sellError}</p>}
            </div>
            <div className="p-5 border-t border-slate-100 flex justify-end gap-2">
              <button onClick={() => setShowSellModal(false)} className="btn-secondary py-2 px-4 text-xs">Cancel</button>
              <button
                onClick={handleSell}
                disabled={stockBusy || parseInt(sellQty) < 1 || parseInt(sellQty) > product.initial_stock || isNaN(parseFloat(sellUnitPrice)) || parseFloat(sellUnitPrice) < 0}
                className="btn-primary py-2 px-6 text-xs flex items-center gap-1.5 bg-emerald-500 hover:bg-emerald-700 disabled:opacity-50"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Confirm Sale
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============ DELETE CONFIRM ============ */}
      {showDeleteConfirm && (
        <div className="modal-overlay fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm">
          <div className="bg-surface rounded-2xl shadow-xl w-full max-w-sm">
            <div className="p-6 text-center space-y-4">
              <div className="w-14 h-14 bg-red-50 rounded-full flex items-center justify-center mx-auto">
                <Trash2 className="w-7 h-7 text-red-500" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">Delete Product?</h3>
                <p className="text-sm text-slate-500 mt-1">
                  This will permanently remove <span className="font-bold text-slate-700">{product.product_name}</span> and all its serialized units. Sales records will be preserved.
                </p>
              </div>
              <div className="flex justify-center gap-3 pt-2">
                <button onClick={() => setShowDeleteConfirm(false)} className="btn-secondary py-2 px-5 text-sm">Cancel</button>
                <button
                  onClick={handleDelete}
                  disabled={stockBusy || variantBusy}
                  className="py-2 px-5 text-sm font-bold text-white bg-red-500 hover:bg-red-700 rounded-xl transition-colors flex items-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============ ADD VARIANT MODAL ============ */}
      {showAddVariantModal && (
        <div className="modal-overlay fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-ink-900/60 backdrop-blur-sm">
          <div className="bg-surface rounded-2xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="p-5 border-b border-slate-100 flex items-center justify-between sticky top-0 bg-surface z-10">
              <h3 className="font-bold text-slate-900">Add Variant for {product.product_name}</h3>
              <button onClick={() => setShowAddVariantModal(false)} className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Variant Name *</label>
                  <input
                    type="text"
                    value={addVariantForm.variant_name}
                    onChange={e => setAddVariantForm(f => ({ ...f, variant_name: e.target.value }))}
                    className="input-field"
                    placeholder="e.g. 5kg Vanilla"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">SKU</label>
                  <input
                    type="text"
                    value={addVariantForm.sku}
                    onChange={e => setAddVariantForm(f => ({ ...f, sku: e.target.value.toUpperCase() }))}
                    className="input-field font-mono text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Cost Price *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={addVariantForm.cost_price}
                      onChange={e => setAddVariantForm(f => ({ ...f, cost_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Selling Price *</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={addVariantForm.selling_price}
                      onChange={e => setAddVariantForm(f => ({ ...f, selling_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Member Price</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-semibold">₹</span>
                    <input
                      type="number"
                      value={addVariantForm.member_price}
                      onChange={e => setAddVariantForm(f => ({ ...f, member_price: e.target.value }))}
                      className="input-field pl-8"
                      min="0"
                      step="0.01"
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Current Stock *</label>
                  <input
                    type="number"
                    value={addVariantForm.initial_stock}
                    onChange={e => setAddVariantForm(f => ({ ...f, initial_stock: e.target.value }))}
                    className="input-field"
                    min="0"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 uppercase tracking-wide mb-1.5">Low Stock Alert</label>
                  <input
                    type="number"
                    value={addVariantForm.low_stock_threshold}
                    onChange={e => setAddVariantForm(f => ({ ...f, low_stock_threshold: e.target.value }))}
                    className="input-field"
                    min="0"
                  />
                </div>
              </div>
              {variantError && <p role="alert" className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{variantError}</p>}
            </div>
            <div className="p-5 border-t border-slate-100 flex justify-end gap-2 sticky bottom-0 bg-surface">
              <button onClick={() => setShowAddVariantModal(false)} className="btn-secondary py-2 px-4 text-xs">Cancel</button>
              <button
                onClick={handleAddVariant}
                disabled={variantBusy || !addVariantForm.variant_name || !addVariantForm.cost_price || !addVariantForm.selling_price || !addVariantForm.initial_stock}
                className="btn-primary py-2 px-6 text-xs flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Add Variant
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
