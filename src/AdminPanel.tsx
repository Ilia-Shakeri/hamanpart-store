import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, ApiError, json, normalize } from './api'
import { CategoryForm, LaunchSettingsForm, ProductForm, type LaunchSettings, type ProductInput, type Result } from './admin-forms'
import { dateLabel, OrderDialog } from './admin-order'
import { holdHistory } from './dialog-history'
import { fadeOut } from './dialog-motion'
import { Mixed } from './Mixed'
import { Modal } from './Modal'
import { LoadingCar } from './LoadingCar'
import { ProductImage } from './ProductImage'
import { AdminDashboard, lowStockLimit } from './AdminDashboard'
import { AdminArticles, AdminSubscribers } from './AdminPublishing'
import { Select } from './Select'
import { formatPrice, Icon, Logo, categoryIcon, type IconName } from './ui'
import { statusLabels, type Order, type Overview, type Product, type User, type Settings } from './types'
import './admin.css'

type Tab = 'dashboard' | 'orders' | 'products' | 'categories' | 'reports' | 'settings' | 'articles' | 'subscribers'
type OrderPage = { orders: Order[]; pagination: { total: number; limit: number; offset: number; hasMore: boolean } }
type AdminOverview = Overview & OrderPage & { demo?: boolean; settings?: Settings; metrics: Overview['metrics'] & { subscribers: number }; reports: { byStatus: { status: string; count: number; total: number }[]; byDay: { date: string; count: number; total: number }[] } }
/** Where the answer to a write is shown: on the page, or inside the form that sent it. */
type Place = 'page' | 'product' | 'category' | 'order' | 'settings'
const tabs: { id: Tab; title: string; icon: IconName }[] = [
  { id: 'dashboard', title: 'داشبورد', icon: 'dashboard' }, { id: 'orders', title: 'سفارش‌ها', icon: 'orders' },
  { id: 'products', title: 'کالاها', icon: 'box' }, { id: 'categories', title: 'دسته‌بندی‌ها', icon: 'filter' },
  { id: 'reports', title: 'گزارش فروش', icon: 'chart' }, { id: 'settings', title: 'راه‌اندازی فروشگاه', icon: 'store' },
  { id: 'articles', title: 'اخبار و راهنما', icon: 'orders' }, { id: 'subscribers', title: 'اعضای خبرنامه', icon: 'user' },
]
/** The section named by the address, or null when the hash belongs to something else. */
const addressTab = () => window.location.hash.length < 2 ? 'dashboard' : tabs.find(({ id }) => `#${id}` === window.location.hash)?.id ?? null
const paidStatuses = new Set(['paid', 'processing', 'shipped', 'completed'])
const signedOut = 'نشست شما پایان یافت. دوباره وارد شوید.'
// The fa-IR full date starts with the year and ends with the weekday, so the parts are put in order here.
const todayParts = new Intl.DateTimeFormat('fa-IR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Tehran' })
const todayLabel = () => { const parts = todayParts.formatToParts(new Date()); return (['weekday', 'day', 'month', 'year'] as const).map(type => parts.find(part => part.type === type)?.value).join(' ') }
const orderPageUrl = (offset: number, query: string, status: string) => `/admin/orders?${new URLSearchParams({ offset: String(offset), limit: '50', query, status })}`
async function fetchOrderPage(offset: number, query: string, status: string): Promise<OrderPage> {
  const page = await api<OrderPage>(orderPageUrl(offset, query, status))
  if (offset > 0 && offset >= page.pagination.total) return api<OrderPage>(orderPageUrl(Math.max(0, Math.floor((page.pagination.total - 1) / 50) * 50), query, status))
  return page
}
const reportDayLabel = (value: string) => new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeZone: 'Asia/Tehran' }).format(new Date(`${value}T12:00:00+03:30`))
const toTop = () => window.scrollTo({ top: 0, behavior: 'instant' })

function SidebarBackdrop({ onClose }: { onClose: () => void }) {
  const node = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const surface = node.current!; return () => fadeOut(surface) }, [])
  return <div ref={node} className="admin-sidebar-backdrop" aria-hidden="true" onClick={onClose} />
}

export default function AdminPanel({ onStore, user, onLogout, onCatalogChange }: {onStore: () => void; user: User; onLogout: () => void; onCatalogChange: () => void}) {
  const [active, setActive] = useState<Tab>(() => addressTab() ?? 'dashboard')
  const [overview, setOverview] = useState<AdminOverview | null>(null)
  const [orderPage, setOrderPage] = useState<OrderPage | null>(null)
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [publishingLoading, setPublishingLoading] = useState(false)
  const [listRevision, setListRevision] = useState(0)
  const [ordersError, setOrdersError] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [answer, setAnswer] = useState<(Result & { place: Place }) | null>(null)
  const [busy, setBusy] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width:760px)').matches)
  const [productModal, setProductModal] = useState<{product: Product | null; note?: string} | null>(null)
  const [categoryModal, setCategoryModal] = useState<{first: boolean} | null>(null)
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null)
  const [leaving, setLeaving] = useState<{go: () => void} | null>(null)
  const [orderFilter, setOrderFilter] = useState('all')
  const [orderSearch, setOrderSearch] = useState('')
  const [productSearch, setProductSearch] = useState('')
  const [productCategory, setProductCategory] = useState('all')
  const [productStock, setProductStock] = useState('all')
  const [updated, setUpdated] = useState<Date | null>(null)
  const requestId = useRef(0)
  const orderRequestId = useRef(0)
  const orderOffset = useRef(0)
  const requestedOffset = useRef(0)
  const orderQuery = useRef({ query: '', status: 'all' })
  orderQuery.current = { query: orderSearch, status: orderFilter }
  const writeLock = useRef(false)
  const dialogDirty = useRef(false)
  const settingsDirty = useRef(false)
  const shownTab = useRef(active)
  const sidebarPanel = useRef<HTMLDivElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLElement>(null)
  const ordersPanel = useRef<HTMLElement>(null)
  const answerIn = (place: Place) => answer?.place === place ? answer : undefined

  /** The message for a failed request. Once the session is over, customer details leave the screen at once. */
  const explain = useCallback((cause: unknown, fallback: string) => {
    if (cause instanceof ApiError && cause.status === 401) { setExpired(true); setError(signedOut); setSelectedOrder(null); return signedOut }
    return cause instanceof Error ? cause.message : fallback
  }, [])
  const expirePublishing = useCallback(() => { setExpired(true); setError(signedOut) }, [])

  const refresh = useCallback(async () => {
    const id = ++requestId.current
    const pageId = ++orderRequestId.current
    if (shownTab.current === 'articles' || shownTab.current === 'subscribers') setListRevision(id)
    setLoading(true)
    setOrdersLoading(false)
    setError('')
    try {
      const result = await api<AdminOverview>('/admin/overview?offset=0&limit=50')
      if (id !== requestId.current) return null
      setOverview(result)
      setExpired(false)
      setUpdated(new Date())
      if (pageId !== orderRequestId.current || shownTab.current !== 'orders') return result
      const { query, status } = orderQuery.current
      const offset = orderOffset.current
      if (!offset && !query && status === 'all') {
        setOrderPage(result)
        setOrdersError('')
        return result
      }
      requestedOffset.current = offset
      setOrdersLoading(true)
      setOrdersError('')
      try {
        const page = await fetchOrderPage(offset, query, status)
        if (pageId !== orderRequestId.current) return result
        setOrderPage(page)
        orderOffset.current = page.pagination.offset
      } catch (cause) {
        if (pageId === orderRequestId.current) {
          setOrderPage(null)
          setOrdersError(explain(cause, 'صفحه سفارش‌ها دریافت نشد.'))
        }
      } finally {
        if (pageId === orderRequestId.current) setOrdersLoading(false)
      }
      return result
    } catch (cause) {
      if (id === requestId.current) setError(explain(cause, 'اطلاعات فروشگاه دریافت نشد.'))
      return null
    } finally { if (id === requestId.current) setLoading(false) }
  }, [explain])

  const loadOrders = useCallback(async (offset: number) => {
    const id = ++orderRequestId.current
    requestedOffset.current = offset
    setOrdersLoading(true)
    setOrdersError('')
    try {
      const result = await fetchOrderPage(offset, orderQuery.current.query, orderQuery.current.status)
      if (id !== orderRequestId.current) return
      setOrderPage(result)
      orderOffset.current = result.pagination.offset
    } catch (cause) { if (id === orderRequestId.current) setOrdersError(explain(cause, 'صفحه سفارش‌ها دریافت نشد.')) }
    finally { if (id === orderRequestId.current) setOrdersLoading(false) }
  }, [explain])
  // The pressed button may be disabled on the new page, so focus and scroll start again at the list.
  const turnPage = async (offset: number) => { await loadOrders(offset); if (shownTab.current === 'orders') { ordersPanel.current?.focus({ preventScroll: true }); toTop() } }

  useEffect(() => { void refresh(); return () => { requestId.current++; orderRequestId.current++ } }, [refresh])
  useEffect(() => {
    const media = window.matchMedia('(max-width:760px)')
    const resize = () => { setCompact(media.matches); if (!media.matches) setSidebarOpen(false) }
    resize()
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [])
  useEffect(() => {
    document.title = `${tabs.find(({ id }) => id === active)!.title} | مدیریت هامان پارت`
    if (shownTab.current !== active) toTop()
    shownTab.current = active
  }, [active])
  useEffect(() => {
    const moved = () => {
      const next = addressTab()
      if (!next || next === active) return
      const go = () => { setActive(next); setAnswer(null) }
      if (!settingsDirty.current) return go()
      window.history.pushState(null, '', `#${active}`)
      if (!writeLock.current) setLeaving({ go: () => { window.history.pushState(null, '', `#${next}`); go() } })
    }
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [active])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => { if (dialogDirty.current || settingsDirty.current) event.preventDefault() }
    window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [])
  useEffect(() => {
    if (active !== 'orders') { setOrdersLoading(false); return }
    setOrdersLoading(true)
    setOrderPage(null)
    setOrdersError('')
    orderOffset.current = 0
    requestedOffset.current = 0
    const timer = window.setTimeout(() => void loadOrders(0), orderSearch ? 250 : 0)
    return () => { window.clearTimeout(timer); orderRequestId.current++ }
  }, [active, orderSearch, orderFilter, loadOrders])
  useEffect(() => {
    if (!sidebarOpen || !compact) return
    // Touch browsers can leave focus on the page when the menu button is tapped.
    const opener = menuButton.current
    const oldOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const buttons = () => [...(sidebarPanel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])]
    buttons()[0]?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setSidebarOpen(false) }
      if (event.key !== 'Tab') return
      const list = buttons(), first = list[0], last = list.at(-1)
      if (!sidebarPanel.current?.contains(document.activeElement)) { event.preventDefault(); first?.focus() }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    document.addEventListener('keydown', key)
    const releaseHistory = holdHistory(() => { setSidebarOpen(false); return true })
    return () => { document.removeEventListener('keydown', key); releaseHistory(); document.body.style.overflow = oldOverflow; opener?.focus({ preventScroll: true }) }
  }, [sidebarOpen, compact])

  /** Runs one write at a time. `recover` may correct the screen after a conflict and replace the server's message. */
  const write = async (place: Place, action: () => Promise<void>, recover?: (cause: ApiError) => Promise<Partial<Result> | undefined>) => {
    if (writeLock.current) return
    writeLock.current = true
    setBusy(true)
    setAnswer(null)
    setLeaving(null)
    try { await action() }
    catch (cause) {
      const text = explain(cause, 'تغییر ذخیره نشد. دوباره تلاش کنید.')
      const recovered = cause instanceof ApiError && cause.status === 409 ? await recover?.(cause).catch(() => undefined) : undefined
      setAnswer({ place, ok: false, text, ...recovered })
    }
    finally { setBusy(false); writeLock.current = false }
  }
  const done = (place: Place, text: string) => setAnswer({ place, ok: true, text })

  const orders = (active === 'orders' ? orderPage?.orders : overview?.orders.slice(0, 8)) || []
  const products = overview?.products || []
  const categories = overview?.categories || []
  const pending = overview?.reports.byStatus.find(row => row.status === 'pending_payment')?.count || 0
  const ordersFiltered = active === 'orders' && (orderFilter !== 'all' || Boolean(orderSearch.trim()))
  const productsFiltered = productCategory !== 'all' || productStock !== 'all' || Boolean(productSearch)
  const productInput = useRef<HTMLInputElement>(null)
  const orderInput = useRef<HTMLInputElement>(null)
  // Normalize once for each catalog revision, not once for every keystroke.
  const searchable = useMemo(() => products.map(product => ({
    product, text: normalize(`${product.name} ${product.sku} ${product.brand} ${product.category}`)
  })), [products])
  const filteredProducts = useMemo(() => {
    const query = normalize(productSearch)
    return searchable.filter(({ product, text }) =>
      (productCategory === 'all' || product.category === productCategory) &&
      (productStock === 'all' || product.stock <= (productStock === 'out' ? 0 : lowStockLimit)) &&
      text.includes(query)
    )
  }, [searchable, productSearch, productCategory, productStock])
  const report = useMemo(() => {
    const paid = (overview?.reports.byStatus || []).filter(row => paidStatuses.has(row.status))
    const count = paid.reduce((sum, row) => sum + row.count, 0)
    const revenue = paid.reduce((sum, row) => sum + row.total, 0)
    const peak = Math.max(0, ...(overview?.reports.byDay || []).map(row => row.total))
    return { count, revenue, peak, average: count ? Math.round(revenue / count) : 0 }
  }, [overview])

  // The settings being saved stay on screen, so that the answer is seen.
  const guard = (go: () => void) => { if (!settingsDirty.current) go(); else if (!writeLock.current) setLeaving({ go }) }
  const openTab = (next: Tab, prepare?: () => void) => {
    setSidebarOpen(false)
    if (next !== active) guard(() => {
      prepare?.()
      // The open phone menu holds an entry of its own, which would be left behind and swallow Forward.
      window.history[window.history.state?.hamanDialogs ? 'replaceState' : 'pushState'](null, '', `#${next}`)
      setActive(next)
      setAnswer(null)
    })
  }
  const showProducts = (category: string, stock: string) => openTab('products', () => { setProductSearch(''); setProductCategory(category); setProductStock(stock) })
  const showOrders = (status: string) => openTab('orders', () => { setOrderSearch(''); setOrderFilter(status) })
  const closeDialogs = () => { setProductModal(null); setCategoryModal(null); setSelectedOrder(null); setAnswer(null); setLeaving(null) }
  const requestClose = () => { if (writeLock.current) return; if (dialogDirty.current) setLeaving({ go: closeDialogs }); else closeDialogs() }
  const question = { asking: leaving, onKeep: () => setLeaving(null), onDiscard: () => { setLeaving(null); leaving?.go() } }
  const showOrder = (order: Order) => { closeDialogs(); setSelectedOrder(order) }
  const openCategory = (first = false) => { closeDialogs(); setCategoryModal({ first }) }
  const openProduct = (product: Product | null = null) => { if (!categories.length) return openCategory(true); closeDialogs(); setProductModal({ product }) }

  const changeStatus = (order: Order, status: string) => void write('order', async () => {
    const result = await api<{order: Order}>(`/admin/orders/${encodeURIComponent(order.id)}`, { method: 'PATCH', body: json({ status }) })
    setSelectedOrder(result.order)
    await refresh()
    done('order', `وضعیت سفارش به «${statusLabels[status]}» تغییر کرد.`)
    if (status === 'cancelled') onCatalogChange()
  }, async () => {
    const { order: current } = await api<{order: Order}>(`/orders/${encodeURIComponent(order.id)}`)
    setSelectedOrder(current)
    await refresh()
    return current.status === order.status ? undefined : { text: `تغییر ثبت نشد؛ وضعیت این سفارش اکنون «${statusLabels[current.status] || current.status}» است.` }
  })
  const saveProduct = (value: ProductInput) => {
    const original = productModal?.product
    const changes = original ? Object.fromEntries(Object.entries(value).filter(([key, next]) => JSON.stringify(next) !== JSON.stringify(original[key as keyof ProductInput] ?? null))) : value
    if (original && !Object.keys(changes).length) return closeDialogs()
    const payload = original && 'stock' in changes ? { ...changes, expectedStock: original.stock } : changes
    void write('product', async () => {
      await api(`/admin/products${original ? `/${original.id}` : ''}`, { method: original ? 'PATCH' : 'POST', body: json(payload) })
      setProductModal(null)
      done('page', original ? 'تغییرات کالا ذخیره شد.' : 'کالای تازه در فروشگاه ثبت شد.')
      await refresh()
      onCatalogChange()
    }, async cause => {
      if (cause.code !== 'stale_product' || !original) return
      const stock = (await refresh())?.products.find(product => product.id === original.id)?.stock
      if (stock === undefined) return { text: 'موجودی این کالا تغییر کرده، اما مقدار تازه دریافت نشد. دوباره ذخیره کنید.' }
      // Only the stock is renewed; the other fields must still be compared with what the admin started from.
      setProductModal({ product: { ...original, stock } })
      return { text: '', stock }
    })
  }
  const saveCategory = (title: string, icon: string) => void write('category', async () => {
    await api('/admin/categories', { method: 'POST', body: json({ title, icon }) })
    const first = categoryModal?.first
    if (!first) setCategoryModal(null)
    done('page', 'دسته تازه ساخته شد.')
    const fresh = await refresh()
    if (first) { setCategoryModal(null); if (fresh?.categories.length) setProductModal({ product: null, note: `دسته «${title}» ساخته شد. اکنون کالا را وارد کنید.` }) }
    onCatalogChange()
  })
  const saveSettings = (changes: Partial<LaunchSettings>) => {
    if (!Object.keys(changes).length) return done('settings', 'تغییری برای ذخیره وجود ندارد.')
    void write('settings', async () => {
      const { settings } = await api<{settings?: Settings}>('/admin/settings', { method: 'PATCH', body: json(changes) })
      if (settings) setOverview(current => current && { ...current, settings })
      await refresh()
      done('settings', 'مشخصات فروشگاه ذخیره شد.')
      onCatalogChange()
    })
  }

  const closed = overview?.settings?.checkoutOpen === false
  const syncing = loading || publishingLoading
  const refreshBlocked = syncing || ordersLoading || busy
  const page = orderPage?.pagination
  return <div className="admin" dir="rtl">
    <a className="skip-link" href="#admin-content" onClick={event => { event.preventDefault(); content.current?.focus() }}>رفتن به محتوای مدیریت</a>
    {sidebarOpen && compact && <SidebarBackdrop onClose={() => setSidebarOpen(false)} />}
    <div id="admin-navigation" ref={sidebarPanel} className={sidebarOpen ? 'admin-sidebar open' : 'admin-sidebar'} aria-label="فهرست مدیریت" role={sidebarOpen && compact ? 'dialog' : 'complementary'} aria-modal={sidebarOpen && compact ? true : undefined}>
      <div className="sidebar-logo"><Logo light /><button type="button" className="sidebar-close" aria-label="بستن فهرست مدیریت" onClick={() => setSidebarOpen(false)}><Icon name="x" /></button></div>
      <div className="admin-profile"><span aria-hidden="true">{user.name.slice(0, 2)}</span><p><strong>{user.name}</strong><small dir="ltr">{user.email}</small></p></div>
      <nav aria-label="مدیریت فروشگاه">{tabs.map(({id, title, icon}) => <button className={active === id ? 'active' : ''} aria-current={active === id ? 'page' : undefined} key={id} onClick={() => openTab(id)}><Icon name={icon} />{title}{id === 'orders' && pending > 0 && <>{' '}<b>{formatPrice(pending)}</b></>}</button>)}</nav>
      <div className="admin-sidebar-footer"><button className="go-store" onClick={() => { setSidebarOpen(false); guard(() => { settingsDirty.current = false; onStore() }) }}>مشاهده فروشگاه</button><button className="go-store" onClick={() => { setSidebarOpen(false); guard(onLogout) }}>خروج از حساب</button></div>
    </div>
    <main className="admin-content" id="admin-content" ref={content} tabIndex={-1} inert={sidebarOpen && compact}>
      <header className="admin-header">
        <button ref={menuButton} className="admin-menu" aria-label="باز کردن فهرست مدیریت" aria-controls="admin-navigation" aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(true)}><Icon name="menu" /></button>
        <div><span>{todayLabel()}</span><h1>{tabs.find(({ id }) => id === active)!.title}</h1></div>
        <button className="new-product" aria-label="افزودن کالا" disabled={!overview || expired} onClick={() => openProduct()}><Icon name="plus" /> افزودن<span>کالا</span></button>
      </header>
      <div className="admin-sync">
        <div className="admin-update" aria-live="polite">{syncing ? <LoadingCar inline label="در حال دریافت اطلاعات…"/> : updated ? `آخرین به‌روزرسانی: ${dateLabel(updated)}` : ''}</div>
        <button type="button" className="admin-refresh" aria-disabled={refreshBlocked} onClick={() => { if (!refreshBlocked) void refresh() }}>به‌روزرسانی</button>
      </div>
      {(overview?.demo || closed) && <div className="admin-demo-banner">
        {overview?.demo && <p>فروشگاه آزمایشی است و کالاها، قیمت‌ها، موجودی و سفارش‌ها نمونه‌اند.</p>}
        {closed && <p>ثبت سفارش و تأیید پرداخت تا آغاز فروش بسته است.</p>}
      </div>}
      <div className="admin-page-answer" role="status">{answerIn('page') && <div className="admin-notice"><Icon name="check" size={18} />{answer!.text}<button aria-label="بستن پیام" onClick={() => setAnswer(null)}><Icon name="x" size={16} /></button></div>}</div>
      {error && <div className="admin-error" role="alert"><p>{error}</p><button disabled={loading} onClick={() => void refresh()}>تلاش دوباره</button></div>}
      {!overview && loading && <div className="admin-loading"><LoadingCar label="دریافت کالاها و سفارش‌ها…"/></div>}
      {overview && !expired && <>
        {active === 'dashboard' && <AdminDashboard overview={overview} pending={pending}
          inquiry={closed && Boolean(overview.settings?.inquiryMode)} showOrders={showOrders}
          showStock={stock => showProducts('all', stock)} showCategories={() => openTab('categories')} showReports={() => openTab('reports')} />}

        {(active === 'dashboard' || active === 'orders') && <section className="orders-panel" ref={ordersPanel} tabIndex={-1} aria-label={active === 'orders' ? 'فهرست سفارش‌ها' : 'سفارش‌های اخیر'}>
          <div className="panel-heading">
            <div>
              {active === 'dashboard' && <h2>سفارش‌های اخیر</h2>}
              {(active === 'dashboard' || page) && <span>{formatPrice(active === 'dashboard' ? overview.metrics.orders : page!.total)} سفارش</span>}
            </div>
            {ordersFiltered && <button className="admin-reset" type="button" disabled={busy} onClick={() => {
              setOrderSearch(''); setOrderFilter('all'); orderInput.current?.focus()
            }}>پاک کردن فیلترها</button>}
          </div>
          {active === 'orders' && <div className="admin-toolbar">
            <label className="admin-search">جست‌وجو در همه سفارش‌ها
              <input ref={orderInput} type="search" maxLength={120} disabled={busy} value={orderSearch} onChange={e => setOrderSearch(e.target.value)} placeholder="شماره سفارش، نام مشتری، ایمیل یا موبایل" />
            </label>
            <label>وضعیت سفارش<Select label="وضعیت سفارش" value={orderFilter} disabled={busy} onValueChange={setOrderFilter} options={[{value:'all',label:'همه وضعیت‌ها'},...Object.entries(statusLabels).map(([value,label])=>({value,label}))]} /></label>
          </div>}
          {active === 'orders' && ordersError && <div className="admin-error" role="alert"><p>{ordersError}</p><button disabled={ordersLoading} onClick={() => void loadOrders(requestedOffset.current)}>تلاش دوباره</button></div>}
          {active === 'orders' && ordersLoading && <div className="admin-page-loading"><LoadingCar inline label="دریافت صفحه سفارش‌ها…"/></div>}
          {orders.length > 0 && <div className="order-table"><div role="table" aria-label="سفارش‌های فروشگاه"><div className="table-row table-head" role="row"><span role="columnheader">شماره سفارش</span><span role="columnheader">مشتری</span><span role="columnheader">مبلغ (تومان)</span><span role="columnheader">زمان ثبت</span><span role="columnheader">وضعیت</span><span role="columnheader">جزئیات</span></div>
            {orders.map(order => <div className="table-row" key={order.id} role="row"><strong role="cell" data-label="شماره سفارش" className="admin-order-id" dir="ltr">{order.id}</strong><span role="cell" data-label="مشتری" className="customer"><i aria-hidden="true">{order.customer.name.charAt(0)}</i>{order.customer.name}</span><b role="cell" data-label="مبلغ (تومان)">{formatPrice(order.total)}</b><span role="cell" data-label="زمان ثبت">{dateLabel(order.createdAt)}</span><span role="cell" data-label="وضعیت"><i className={`status status-${order.status}`}>{statusLabels[order.status] || order.status}</i></span><span role="cell" data-label="جزئیات"><button className="confirm-btn" onClick={() => showOrder(order)} aria-label={`جزئیات سفارش ${order.id}`}>جزئیات سفارش</button></span></div>)}</div></div>}
          {!orders.length && !(active === 'orders' && (ordersLoading || ordersError)) && <p className="admin-empty">{ordersFiltered ? 'سفارشی با این مشخصات پیدا نشد.' : 'هنوز سفارشی ثبت نشده است.'}</p>}
          {active === 'dashboard' && overview.metrics.orders > 8 && <button className="admin-all-orders" onClick={() => showOrders('all')}>مشاهده همه سفارش‌ها</button>}
          {active === 'orders' && page && (page.hasMore || page.offset > 0) && <nav className="admin-pagination" aria-label="صفحه‌های سفارش"><span>{`${formatPrice(page.offset + 1)} تا ${formatPrice(page.offset + orders.length)} از ${formatPrice(page.total)} سفارش`}</span><div><button aria-label="صفحه قبلی" disabled={loading || ordersLoading || busy || page.offset === 0} onClick={() => void turnPage(Math.max(0, page.offset - page.limit))}>قبلی</button><button aria-label="صفحه بعدی" disabled={loading || ordersLoading || busy || !page.hasMore} onClick={() => void turnPage(page.offset + page.limit)}>بعدی</button></div></nav>}
        </section>}

        {active === 'products' && <section className="orders-panel products-admin" aria-label="فهرست کالاها">
          <div className="panel-heading">
            <span aria-live="polite">{formatPrice(filteredProducts.length)} کالا</span>
            {productsFiltered && <button className="admin-reset" type="button" onClick={() => {
              setProductSearch(''); setProductCategory('all'); setProductStock('all'); productInput.current?.focus()
            }}>پاک کردن فیلترها</button>}
          </div>
          {products.length > 0 && <div className="admin-toolbar">
            <label className="admin-search">جست‌وجوی کالا
              <input ref={productInput} type="search" value={productSearch} onChange={e => setProductSearch(e.target.value)} placeholder="نام، برند یا کد کالا" />
            </label>
            <label>دسته کالا<Select label="دسته کالا" value={productCategory} onValueChange={setProductCategory} options={[{value:'all',label:'همه دسته‌ها'},...categories.map(category => ({value:category.title,label:category.title}))]} /></label>
            <label>موجودی<Select label="موجودی" value={productStock} onValueChange={setProductStock} options={[{value:'all',label:'همه کالاها'},{value:'low',label:`${formatPrice(lowStockLimit)} عدد یا کمتر`},{value:'out',label:'ناموجود'}]} /></label>
          </div>}
          <div className="admin-product-grid">{filteredProducts.map(({ product }) =>
            <div key={product.id}>
              <div className={`admin-product-image bg-${product.color}`}><ProductImage product={product} /></div>
              <div className="admin-product-info">
                <small><Mixed text={product.brand} /> · <Mixed text={product.category} /></small>
                <strong><Mixed text={product.name} /></strong>
                <bdi className="admin-sku" dir="ltr">{product.sku}</bdi>
              </div>
              <div className="admin-product-summary">
                <b>{product.price === null ? 'بدون قیمت' : `${formatPrice(product.price)} تومان${product.priceVisible === false ? ' (پنهان)' : ''}`}</b>
                {product.stock > 0
                  ? <span>موجودی: {formatPrice(product.stock)}{product.stock <= lowStockLimit && <> <i className="status status-pending_payment">رو به اتمام</i></>}</span>
                  : <i className="status status-cancelled">ناموجود</i>}
              </div>
              <button aria-label={`ویرایش ${product.name}`} onClick={() => openProduct(product)}>ویرایش</button>
            </div>
          )}</div>
          {!filteredProducts.length && <p className="admin-empty">{products.length ? 'کالایی با این مشخصات پیدا نشد.' : 'هنوز کالایی ندارید؛ نخستین کالا را اضافه کنید.'}</p>}
        </section>}

        {active === 'categories' && <section className="orders-panel" aria-label="فهرست دسته‌ها"><div className="panel-heading"><span>{formatPrice(categories.length)} دسته</span><button onClick={() => openCategory()}><Icon name="plus" size={18} /> دسته تازه</button></div>{categories.length > 0 ? <div className="admin-category-grid">{categories.map(category => <article key={category.id}><span className="category-symbol"><Icon name={categoryIcon(category.icon)} size={27} /></span><div><h2><Mixed text={category.title} /></h2><p>{formatPrice(category.count)} کالا</p></div><button onClick={() => showProducts(category.title, 'all')} aria-label={`مشاهده کالاهای ${category.title}`}>مشاهده</button></article>)}</div> : <p className="admin-empty">نخستین دسته کالا را بسازید.</p>}</section>}

        {active === 'reports' && <section className="orders-panel" aria-label="گزارش فروش">
          <div className="admin-report-summary"><div><span>فروش تأییدشده، کل دوره</span><strong>{formatPrice(report.revenue)} تومان</strong></div><div><span>سفارش پرداخت‌شده</span><strong>{formatPrice(report.count)} سفارش</strong></div><div><span>میانگین مبلغ سفارش پرداخت‌شده</span><strong>{formatPrice(report.average)} تومان</strong></div><div><span>کل سفارش‌ها</span><strong>{formatPrice(overview.metrics.orders)} سفارش</strong></div></div>
          <div className="admin-report-status">
            <h2>سفارش‌ها به تفکیک وضعیت</h2>
            {Object.entries(statusLabels).map(([status, label]) => {
              const count = overview.reports.byStatus.find(row => row.status === status)?.count ?? 0
              const quantity = `${formatPrice(count)} سفارش`
              return <div key={status}>
                <span className={`status status-${status}`}>{label}</span>
                <button type="button" aria-label={`${quantity} ${label}`} onClick={() => showOrders(status)}>{quantity}</button>
              </div>
            })}
          </div>
          <div className="admin-daily-report">
            <h2>فروش روزانه، ۳۰ روز اخیر</h2>
            <p className="admin-hint">مبلغ‌ها با هزینه ارسال و فقط برای سفارش‌های پرداخت‌شده حساب شده‌اند.</p>
            {overview.reports.byDay.length ? <table>
              <thead><tr><th scope="col">روز ثبت</th><th scope="col">همه سفارش‌ها</th><th scope="col">مبلغ پرداخت‌شده (تومان)</th></tr></thead>
              <tbody>{[...overview.reports.byDay].reverse().map(row => <tr key={row.date}>
                <th scope="row">{reportDayLabel(row.date)}</th>
                <td>{formatPrice(row.count)}</td>
                <td>{formatPrice(row.total)}
                  {report.peak > 0 && <span className="admin-volume" aria-hidden="true"><i style={{ width: `${100 * row.total / report.peak}%` }} /></span>}
                </td>
              </tr>)}</tbody>
            </table> : <p className="admin-empty">در ۳۰ روز اخیر سفارشی ثبت نشده است.</p>}
          </div>
          <p className="admin-hint admin-report-note">مشترکان خبرنامه: {formatPrice(overview.metrics.subscribers)} نفر</p>
        </section>}

        {active === 'articles' && <AdminArticles onExpired={expirePublishing} revision={listRevision} onLoading={setPublishingLoading} />}
        {active === 'subscribers' && <AdminSubscribers onExpired={expirePublishing} revision={listRevision} onLoading={setPublishingLoading} />}
        {active === 'settings' && <section className="orders-panel" aria-label="مشخصات فروشگاه"><div className="admin-setup"><h2>درگاه پرداخت</h2><p>{closed?'درگاه هنوز متصل نیست؛ پس از اتصال و آزمون آن، فروش باز می‌شود.':'درگاه متصل نیست؛ دریافت وجه هر سفارش را در جزئیات آن تأیید کنید.'}</p></div>{overview.settings&&<LaunchSettingsForm settings={overview.settings} busy={busy} result={answerIn('settings')} dirty={settingsDirty} {...question} asking={productModal||categoryModal?null:leaving} onSave={saveSettings}/>}</section>}
      </>}
    </main>

    {productModal && <Modal closeDisabled={busy} title={productModal.product ? 'ویرایش کالا' : 'افزودن کالای تازه'} onClose={requestClose}><ProductForm {...productModal} categories={categories} busy={busy} result={answerIn('product')} dirty={dialogDirty} {...question} onSave={saveProduct} onClose={requestClose} /></Modal>}
    {categoryModal && <Modal closeDisabled={busy} title="ساخت دسته کالا" onClose={requestClose}><CategoryForm {...categoryModal} busy={busy} result={answerIn('category')} dirty={dialogDirty} {...question} onSave={saveCategory} onClose={requestClose} /></Modal>}
    {selectedOrder && <OrderDialog order={selectedOrder} checkoutOpen={!closed} busy={busy} result={answerIn('order')} returnFocusRef={ordersPanel} onStatus={status => changeStatus(selectedOrder, status)} onClose={requestClose} />}
  </div>
}
