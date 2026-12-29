import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import AdminPanel from '../../src/AdminPanel'
import { api, ApiError } from '../../src/api'
import { statusLabels, type Order, type Product } from '../../src/types'

vi.mock('../../src/api', async () => ({ ...await vi.importActual('../../src/api'), api: vi.fn() }))
vi.mock('../../src/ProductImage', () => ({ ProductImage: () => <span /> }))
const mocked = vi.mocked(api)
const admin = { id: 1, name: 'مدیر', email: 'manager@example.test', role: 'admin' as const }
const product = { id: 1, name: 'روغن اصلی', sku: 'OIL-1', brand: 'برند', price: 100000, oldPrice: null, priceVisible: false, category: 'روغن', label: '', visual: 'oil', color: 'amber', description: 'شرح کامل کالای فروشگاه', stock: 10, vehicles: ['پژو'] } satisfies Product
const order: Order = { id: 'AK-TEST-0001', customer: { name: 'مشتری', email: 'buyer@example.test', phone: '09121234567', address: 'نشانی کامل مشتری', postalCode: '1234567890' }, items: [{ productId: 1, name: product.name, price: product.price, quantity: 1, lineTotal: product.price }], subtotal: product.price, shipping: 0, total: product.price, status: 'pending_payment', createdAt: '2026-11-10T08:00:00Z', expiresAt: '2026-11-11T08:00:00Z' }
const pagination = { total: 1, limit: 50, offset: 0, hasMore: false }
const overview = { products: [product, { ...product, id: 2, sku: 'FLT-1', name: 'فیلتر روغن ویژه', category: 'فیلتر' }], categories: [{ id: 1, title: 'روغن', icon: 'oil', count: 1 }, { id: 2, title: 'فیلتر', icon: 'filter', count: 1 }], orders: [order], pagination, metrics: { revenue: 0, orders: 1, lowStock: 0, customers: 1, subscribers: 0 }, reports: { byStatus: [{ status: 'pending_payment', count: 1, total: order.total }], byDay: [] } }
const onStore = vi.fn(), onLogout = vi.fn()
function show() { return render(<AdminPanel user={admin} onStore={onStore} onLogout={onLogout} onCatalogChange={() => {}} />) }
beforeEach(() => {
  mocked.mockReset(); onStore.mockReset(); onLogout.mockReset()
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  mocked.mockImplementation(async (path, options) => {
    if (path.startsWith('/admin/overview')) return overview as never
    if (path.startsWith('/admin/orders?')) return { orders: [order], pagination } as never
    if (path === '/catalog') return { vehicles: [] } as never
    if (path === `/admin/orders/${order.id}`) return { order: { ...order, ...JSON.parse(String(options?.body)) } } as never
    return {} as never
  })
})

// Closing a dialog removes its history entry in the background; a later navigation must not collide with that.
const historySettled = () => waitFor(() => expect(window.history.state?.hamanDialogs).toBeFalsy())
afterEach(async () => {
  cleanup()
  await historySettled()
  window.history.replaceState(null, '', '/')
})

type Reply = (path: string, options?: RequestInit) => unknown
/** Answers one request path, or returns undefined to leave it to the defaults. */
function reply(answer: Reply) {
  const fallback = mocked.getMockImplementation()!
  mocked.mockImplementation(async (path, options) => { const result = await answer(path, options); return (result === undefined ? fallback(path, options) : result) as never })
}
const ready = () => screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
const tab = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const bodies = (path: string) => mocked.mock.calls.filter(([called, options]) => called === path && options?.body).map(([, options]) => JSON.parse(String(options!.body)))
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value
const save = (label: string) => fireEvent.submit(screen.getByLabelText(label).closest('form')!)
const escape = () => fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
async function editProduct() { show(); await ready(); tab('کالاها'); tab('ویرایش روغن اصلی') }
const settings = { storeName: 'هامان پارت', shippingFee: 85000, freeShippingThreshold: 2000000, paymentMode: 'manual', shippingMethod: 'پست', shippingPolicy: '', returnsPolicy: '', contactEmail: '', contactPhone: '', contactAddress: '', demo: true, checkoutOpen: true }
async function editSettings() {
  let current = settings
  reply((path, options) => {
    if (path.startsWith('/admin/overview')) return { ...overview, settings: current }
    if (path === '/admin/settings') { current = { ...current, ...JSON.parse(String(options!.body)) }; return { settings: current } }
  })
  show(); await ready(); tab('راه‌اندازی فروشگاه')
}

it('opens category goods with an exact category filter and clears the old search', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: 'کالاها' }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'جست‌وجوی کالا' }), { target: { value: 'نام غایب' } })
  fireEvent.click(screen.getByRole('button', { name: 'دسته‌بندی‌ها' }))
  fireEvent.click(screen.getByRole('button', { name: 'مشاهده کالاهای روغن' }))
  expect(screen.getByText('روغن اصلی')).toBeTruthy()
  expect(screen.queryByText('فیلتر روغن ویژه')).toBeNull()
  expect(screen.getByRole('searchbox', { name: 'جست‌وجوی کالا' }).getAttribute('value')).toBe('')
})

it('sends only edited product fields so a name edit cannot restore sold stock', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: 'کالاها' }))
  fireEvent.click(screen.getByRole('button', { name: 'ویرایش روغن اصلی' }))
  const name = screen.getByLabelText('نام کامل کالا')
  fireEvent.change(name, { target: { value: 'روغن با نام تازه' } })
  fireEvent.submit(name.closest('form')!)
  await waitFor(() => expect(mocked.mock.calls.some(([path, options]) => path === '/admin/products/1' && options?.method === 'PATCH')).toBe(true))
  const [, options] = mocked.mock.calls.find(([path]) => path === '/admin/products/1')!
  expect(JSON.parse(String(options?.body))).toEqual({ name: 'روغن با نام تازه' })
})

it('guards an intentional stock edit with the opening stock value', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: 'کالاها' }))
  fireEvent.click(screen.getByRole('button', { name: 'ویرایش روغن اصلی' }))
  const stock = screen.getByLabelText('موجودی قابل فروش')
  fireEvent.change(stock, { target: { value: '20' } })
  fireEvent.submit(stock.closest('form')!)
  await waitFor(() => expect(mocked.mock.calls.some(([path]) => path === '/admin/products/1')).toBe(true))
  const [, options] = mocked.mock.calls.find(([path]) => path === '/admin/products/1')!
  expect(JSON.parse(String(options?.body))).toEqual({ stock: 20, expectedStock: 10 })
})

it('keeps an unchanged product save local and closes the form', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: 'کالاها' }))
  fireEvent.click(screen.getByRole('button', { name: 'ویرایش روغن اصلی' }))
  fireEvent.submit(screen.getByLabelText('نام کامل کالا').closest('form')!)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(mocked.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false)
})

it('requires a separate confirmation before cancellation and lets the manager keep the order', async () => {
  show()
  fireEvent.click(await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` }))
  expect(screen.getByText(/پایان رزرو موجودی/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'لغو سفارش و بازگرداندن موجودی' }))
  expect(mocked.mock.calls.some(([, options]) => options?.method === 'PATCH')).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'نگه‌داشتن سفارش' }))
  expect(screen.queryByRole('button', { name: 'تأیید لغو سفارش' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'لغو سفارش و بازگرداندن موجودی' }))
  fireEvent.click(screen.getByRole('button', { name: 'تأیید لغو سفارش' }))
  await waitFor(() => expect(mocked.mock.calls.some(([path, options]) => path === `/admin/orders/${order.id}` && JSON.parse(String(options?.body)).status === 'cancelled')).toBe(true))
})

it('makes the phone background inert and releases the menu on desktop resize', async () => {
  let listener = () => {}
  const media = { matches: true, media: '(max-width:760px)', onchange: null, addListener() {}, removeListener() {}, addEventListener: (_: string, fn: () => void) => { listener = fn }, removeEventListener() {}, dispatchEvent: () => false }
  vi.spyOn(window, 'matchMedia').mockReturnValue(media as unknown as MediaQueryList)
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  const menu = screen.getByRole('button', { name: 'باز کردن فهرست مدیریت' })
  menu.focus()
  fireEvent.click(menu)
  expect(document.querySelector('.admin-content')?.hasAttribute('inert')).toBe(true)
  expect(document.body.style.overflow).toBe('hidden')
  expect(screen.getByRole('dialog', { name: 'فهرست مدیریت' })).toBeTruthy()
  act(() => { media.matches = false; listener() })
  expect(document.querySelector('.admin-content')?.hasAttribute('inert')).toBe(false)
  expect(document.body.style.overflow).toBe('')
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('never presents old order matches after a new search fails and retries the current search', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: /^سفارش‌ها/ }))
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  mocked.mockImplementation(async path => {
    if (path.startsWith('/admin/orders?')) throw new Error('جست‌وجو دریافت نشد')
    return overview as never
  })
  fireEvent.change(screen.getByRole('searchbox', { name: 'جست‌وجو در همه سفارش‌ها' }), { target: { value: 'نام تازه' } })
  expect(screen.queryByRole('button', { name: `جزئیات سفارش ${order.id}` })).toBeNull()
  await screen.findByText('جست‌وجو دریافت نشد')
  expect(screen.queryByText('سفارشی با این مشخصات پیدا نشد.')).toBeNull()
  mocked.mockResolvedValue({ orders: [], pagination: { ...pagination, total: 0 } } as never)
  fireEvent.click(screen.getByRole('button', { name: 'تلاش دوباره' }))
  await screen.findByText('سفارشی با این مشخصات پیدا نشد.')
  expect(mocked.mock.calls.at(-1)?.[0]).toContain(new URLSearchParams({ query: 'نام تازه' }).toString())
})

it('keeps the newest order search when an older one answers last', async () => {
  show()
  await ready()
  fireEvent.click(screen.getByRole('button', { name: /^سفارش‌ها/ }))
  await ready()
  const answers: ((value: unknown) => void)[] = []
  reply(path => path.startsWith('/admin/orders?') ? new Promise(resolve => answers.push(resolve)) : undefined)
  const search = screen.getByRole('searchbox', { name: 'جست‌وجو در همه سفارش‌ها' })
  for (const [index, query] of ['قدیم', 'تازه'].entries()) {
    fireEvent.change(search, { target: { value: query } })
    await waitFor(() => expect(answers).toHaveLength(index + 1))
  }
  await act(async () => answers[1]({ orders: [{ ...order, id: 'AK-TEST-NEW1' }], pagination }))
  await act(async () => answers[0]({ orders: [order], pagination }))
  expect(screen.getByRole('button', { name: 'جزئیات سفارش AK-TEST-NEW1' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: `جزئیات سفارش ${order.id}` })).toBeNull()
})

it('updates the dashboard even when a filtered order refresh fails', async () => {
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: /^سفارش‌ها/ }))
  fireEvent.change(screen.getByRole('searchbox', { name: 'جست‌وجو در همه سفارش‌ها' }), { target: { value: 'مشتری' } })
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  mocked.mockImplementation(async path => {
    if (path.startsWith('/admin/orders?')) throw new Error('صفحه سفارش در دسترس نیست')
    return { ...overview, metrics: { ...overview.metrics, customers: 27 } } as never
  })
  fireEvent.click(screen.getByRole('button', { name: 'به‌روزرسانی' }))
  await screen.findByText('صفحه سفارش در دسترس نیست')
  fireEvent.click(screen.getByRole('button', { name: 'داشبورد' }))
  expect(within(screen.getByRole('region', { name: 'آمار فروشگاه' })).getByText('۲۷', { exact: false })).toBeTruthy()
})

it('refreshes the current newsletter page without repeating a previous order search', async () => {
  let resolvePage!: (data: unknown) => void
  let refresh = false
  reply(path => {
    if (path === '/admin/subscribers?offset=0') return { subscribers: [], hasMore: true }
    if (path === '/admin/subscribers?offset=50') return refresh
      ? new Promise(resolve => { resolvePage = resolve })
      : { subscribers: [{ id: 1, phone: '09120000001', consentAt: '2026-01-01T12:00:00Z' }], hasMore: false }
  })
  show(); await ready()
  fireEvent.click(screen.getByRole('button', { name: /^سفارش‌ها/ }))
  type('جست‌وجو در همه سفارش‌ها', 'مشتری')
  await ready()
  tab('اعضای خبرنامه')
  fireEvent.click(await screen.findByRole('button', { name: 'صفحه بعد' }))
  await screen.findByText('۰۹۱۲۰۰۰۰۰۰۱')
  refresh = true
  mocked.mockClear()
  const button = screen.getByRole('button', { name: 'به‌روزرسانی' })
  button.focus()
  fireEvent.click(button)
  await waitFor(() => expect(resolvePage).toBeTypeOf('function'))
  expect(button.getAttribute('aria-disabled')).toBe('true')
  fireEvent.click(button)
  await act(async () => resolvePage({ subscribers: [{ id: 2, phone: '09120000002', consentAt: '2026-01-02T12:00:00Z' }], hasMore: false }))
  expect(await screen.findByText('۰۹۱۲۰۰۰۰۰۰۲')).toBeTruthy()
  expect(button.getAttribute('aria-disabled')).toBe('false')
  expect(document.activeElement).toBe(button)
  expect(mocked.mock.calls.map(([url]) => url).sort()).toEqual(['/admin/overview?offset=0&limit=50', '/admin/subscribers?offset=50'])
})

it('uses the header refresh to recover from a failed article list', async () => {
  let online = false
  reply(path => {
    if (path !== '/admin/articles?offset=0') return
    if (!online) throw new Error()
    return { articles: [{ id: 7, title: 'مطلب تازه', publishedAt: null }], hasMore: false }
  })
  show(); await ready(); tab('اخبار و راهنما')
  await screen.findByRole('alert')
  online = true
  tab('به‌روزرسانی')
  expect(await screen.findByText('مطلب تازه')).toBeTruthy()
  expect(screen.queryByRole('alert')).toBeNull()
})

it('keeps a failed category draft, blocks duplicate writes, and allows a successful retry', async () => {
  let rejectWrite!: (cause: Error) => void
  show()
  await screen.findByRole('button', { name: `جزئیات سفارش ${order.id}` })
  fireEvent.click(screen.getByRole('button', { name: 'دسته‌بندی‌ها' }))
  fireEvent.click(screen.getByRole('button', { name: 'دسته تازه' }))
  const title = screen.getByLabelText('نام دسته')
  fireEvent.change(title, { target: { value: 'جلوبندی' } })
  mocked.mockImplementation(async (path, options) => {
    if (path === '/admin/categories' && options?.method === 'POST') return new Promise((_, reject) => { rejectWrite = reject })
    return overview as never
  })
  fireEvent.submit(title.closest('form')!)
  fireEvent.submit(title.closest('form')!)
  expect(mocked.mock.calls.filter(([path]) => path === '/admin/categories')).toHaveLength(1)
  expect((title as HTMLInputElement).closest('fieldset')?.disabled).toBe(true)
  await act(async () => rejectWrite(new Error('دسته ذخیره نشد')))
  expect(screen.getByRole('alert').textContent).toBe('دسته ذخیره نشد')
  expect((title as HTMLInputElement).value).toBe('جلوبندی')
  mocked.mockImplementation(async path => path.startsWith('/admin/overview') ? overview as never : {} as never)
  fireEvent.submit(title.closest('form')!)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(screen.getByRole('status').textContent).toContain('دسته تازه ساخته شد')
})

describe('orders', () => {
  it('shows the customer note and leaves no empty row without one', async () => {
    reply(path => path.startsWith('/admin/overview') ? { ...overview, orders: [{ ...order, note: 'لطفاً عصر تماس بگیرید' }, { ...order, id: 'AK-TEST-0002', note: '' }] } : undefined)
    show()
    fireEvent.click(await ready())
    expect(screen.getByText('لطفاً عصر تماس بگیرید')).toBeTruthy()
    escape()
    fireEvent.click(screen.getByRole('button', { name: 'جزئیات سفارش AK-TEST-0002' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.queryByText('یادداشت مشتری')).toBeNull()
  })

  it('confirms a payment only after the admin ticks that it was checked', async () => {
    show()
    fireEvent.click(await ready())
    const confirm = screen.getByRole('button', { name: 'تأیید دریافت وجه' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    expect(confirm.disabled).toBe(false)
  })

  it('announces a status change inside the dialog and keeps focus there', async () => {
    show()
    fireEvent.click(await ready())
    fireEvent.click(screen.getByRole('checkbox'))
    tab('تأیید دریافت وجه')
    const dialog = screen.getByRole('dialog')
    await waitFor(() => expect(within(dialog).getAllByRole('status').map(node => node.textContent).join()).toContain(statusLabels.paid))
    expect(bodies(`/admin/orders/${order.id}`)).toEqual([{ status: 'paid' }])
    expect(dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement?.textContent).toContain(statusLabels.paid)
    expect(within(dialog).getByRole('button', { name: 'شروع آماده‌سازی' })).toBeTruthy()
    tab('شروع آماده‌سازی')
    await waitFor(() => expect(bodies(`/admin/orders/${order.id}`)).toEqual([{ status: 'paid' }, { status: 'processing' }]))
  })

  it('takes the second click of a double-click for an accident, but not a later click or a key', async () => {
    let now = 10_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    reply((path, options) => { if (options?.method === 'PATCH') now += 300 })
    const press = (name: string, detail: number) => fireEvent.click(screen.getByRole('button', { name }), { detail })
    const sent = () => bodies(`/admin/orders/${order.id}`).map(body => body.status)
    show()
    fireEvent.click(await ready())
    fireEvent.click(screen.getByRole('checkbox'))
    press('تأیید دریافت وجه', 1)
    expect(sent()).toEqual([])
    now += 1000
    press('تأیید دریافت وجه', 1)
    await screen.findByRole('button', { name: 'شروع آماده‌سازی' })
    await waitFor(() => expect(document.activeElement?.textContent).toContain(statusLabels.paid))
    now += 300
    press('شروع آماده‌سازی', 2)
    expect(sent()).toEqual(['paid'])
    now += 1000
    press('شروع آماده‌سازی', 1)
    await waitFor(() => expect(document.activeElement?.textContent).toContain(statusLabels.processing))
    press('ثبت ارسال سفارش', 0)
    expect(sent()).toEqual(['paid', 'processing', 'shipped'])
    await waitFor(() => expect(document.activeElement?.textContent).toContain(statusLabels.shipped))
  })

  it('does not cancel an order with a double-click', async () => {
    let now = 10_000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    show()
    fireEvent.click(await ready())
    now += 1000
    fireEvent.click(screen.getByRole('button', { name: 'لغو سفارش و بازگرداندن موجودی' }), { detail: 1 })
    now += 200
    fireEvent.click(screen.getByRole('button', { name: 'تأیید لغو سفارش' }), { detail: 2 })
    expect(bodies(`/admin/orders/${order.id}`)).toEqual([])
    now += 1000
    fireEvent.click(screen.getByRole('button', { name: 'تأیید لغو سفارش' }), { detail: 1 })
    await waitFor(() => expect(bodies(`/admin/orders/${order.id}`)).toEqual([{ status: 'cancelled' }]))
    await waitFor(() => expect(document.activeElement?.textContent).toContain(statusLabels.cancelled))
  })

  it('keeps a Latin code in a product name whole', async () => {
    const name = 'روغن 10W-40 چهار لیتری'
    reply(path => path.startsWith('/admin/overview') ? { ...overview, products: [{ ...product, name }], orders: [{ ...order, items: [{ ...order.items[0], name }] }] } : undefined)
    show()
    fireEvent.click(await ready())
    expect(within(screen.getByRole('dialog')).getByText('10W-40').outerHTML).toBe('<bdi dir="ltr" class="code">10W-40</bdi>')
    escape(); tab('کالاها')
    expect(screen.getByText('10W-40').parentElement!.textContent).toBe(name)
    expect(screen.getByRole('button', { name: `ویرایش ${name}` })).toBeTruthy()
  })

  it('returns focus to the list when the order has left it', async () => {
    let orders = [order]
    reply((path, options) => {
      if (path.startsWith('/admin/overview')) return { ...overview, orders }
      if (options?.method === 'PATCH') orders = []
    })
    show()
    const row = await ready()
    row.focus(); fireEvent.click(row)
    tab('لغو سفارش و بازگرداندن موجودی'); tab('تأیید لغو سفارش')
    await waitFor(() => expect(document.activeElement?.textContent).toContain(statusLabels.cancelled))
    escape()
    expect(document.activeElement).toBe(screen.getByRole('region', { name: 'سفارش‌های اخیر' }))
  })

  it('shows the real status after a rejected change', async () => {
    reply((path, options) => {
      if (options?.method === 'PATCH') throw new ApiError('این تغییر وضعیت مجاز نیست.', 409, 'status_conflict')
      if (path === `/orders/${order.id}`) return { order: { ...order, status: 'cancelled' } }
    })
    show()
    fireEvent.click(await ready())
    fireEvent.click(screen.getByRole('checkbox'))
    tab('تأیید دریافت وجه')
    expect((await screen.findByRole('alert')).textContent).toContain(`«${statusLabels.cancelled}»`)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(statusLabels.cancelled).className).toContain('status')
    expect(within(dialog).getAllByRole('button').map(node => node.getAttribute('aria-label'))).toEqual(['بستن'])
    expect(mocked.mock.calls.filter(([path]) => path.startsWith('/admin/overview'))).toHaveLength(2)
  })

  it('keeps the server reason when a rejected change left the status alone', async () => {
    reply((path, options) => {
      if (options?.method === 'PATCH') throw new ApiError('تأیید پرداخت در حالت پیش از فروش فعال نیست.', 409, 'status_conflict')
      if (path === `/orders/${order.id}`) return { order }
    })
    show()
    fireEvent.click(await ready())
    fireEvent.click(screen.getByRole('checkbox'))
    tab('تأیید دریافت وجه')
    expect((await screen.findByRole('alert')).textContent).toBe('تأیید پرداخت در حالت پیش از فروش فعال نیست.')
  })

  it('hides customer details as soon as the session is over', async () => {
    show()
    fireEvent.click(await ready())
    expect(screen.getByText(order.customer.address)).toBeTruthy()
    reply(() => { throw new ApiError('ابتدا وارد شوید.', 401, 'session_required') })
    fireEvent.click(screen.getByRole('checkbox'))
    tab('تأیید دریافت وجه')
    await screen.findByText('نشست شما پایان یافت. دوباره وارد شوید.')
    expect(document.body.textContent).not.toContain(order.customer.name)
    expect(document.body.textContent).not.toContain(order.customer.phone)
    expect(document.body.textContent).not.toContain(order.id)
  })

  it('turns pages with words and puts focus back on the list', async () => {
    reply(path => path.startsWith('/admin/orders?') ? { orders: [order], pagination: path.includes('offset=50') ? { total: 51, limit: 50, offset: 50, hasMore: false } : { total: 51, limit: 50, offset: 0, hasMore: true } } : undefined)
    show(); await ready(); tab('سفارش‌ها ۱')
    const next = await screen.findByRole('button', { name: 'صفحه بعدی' })
    expect(next.textContent).toBe('بعدی')
    fireEvent.click(next)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('region', { name: 'فهرست سفارش‌ها' })))
    expect((screen.getByRole('button', { name: 'صفحه بعدی' }) as HTMLButtonElement).disabled).toBe(true)
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' })
  })
})

describe('product numbers', () => {
  it.each([['Persian', '۲۴۵۰۰۰'], ['Arabic', '٢٤٥٠٠٠'], ['Latin', '245000'], ['grouped', '۲۴۵٬۰۰۰'], ['comma', ' 245,000 ']])('accepts %s digits', async (_, typed) => {
    await editProduct()
    type('قیمت فروش (تومان)', typed)
    save('قیمت فروش (تومان)')
    await waitFor(() => expect(bodies('/admin/products/1')).toEqual([{ price: 245000 }]))
  })

  it('shows grouped Persian digits once a number is entered', async () => {
    await editProduct()
    expect(value('قیمت فروش (تومان)')).toBe('۱۰۰٬۰۰۰')
    type('قیمت فروش (تومان)', '245000')
    fireEvent.blur(screen.getByLabelText('قیمت فروش (تومان)'))
    expect(value('قیمت فروش (تومان)')).toBe('۲۴۵٬۰۰۰')
  })

  it.each([
    ['قیمت فروش (تومان)', 'رایگان', 'قیمت فروش را فقط با رقم وارد کنید.'],
    ['قیمت فروش (تومان)', '۰', 'قیمت فروش باید از ۱ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد.'],
    ['قیمت پیش از تخفیف (تومان، اختیاری)', '۹۹٬۹۹۹', 'قیمت پیش از تخفیف نباید کمتر از قیمت فروش باشد.'],
    ['موجودی قابل فروش', '-۳', 'موجودی را فقط با رقم وارد کنید.'],
    ['موجودی قابل فروش', '۱٫۵', 'موجودی را فقط با رقم وارد کنید.'],
    ['موجودی قابل فروش', '1000001', 'موجودی باید از ۰ تا ۱٬۰۰۰٬۰۰۰ عدد باشد.'],
  ])('explains beside %s why "%s" is not saved', async (label, typed, message) => {
    await editProduct()
    type(label, typed)
    save(label)
    const field = screen.getByLabelText(label)
    const note = document.getElementById(field.getAttribute('aria-describedby')!)
    expect(note?.textContent).toBe(message)
    expect(document.activeElement).toBe(field)
    expect(bodies('/admin/products/1')).toEqual([])
    type(label, '۵۰۰٬۰۰۰')
    expect(screen.queryByText(message)).toBeNull()
  })

  it('uses fields that scrolling cannot change', async () => {
    await editProduct()
    expect(document.querySelector('input[type=number]')).toBeNull()
  })

  it('lets the manager clear a hidden price and requires a price before publication', async () => {
    await editProduct()
    type('قیمت فروش (تومان)', '')
    fireEvent.click(screen.getByLabelText('نمایش قیمت در فروشگاه'))
    save('قیمت فروش (تومان)')
    expect(await screen.findByText('ابتدا قیمت فروش را وارد کنید.')).toBeTruthy()
    expect(bodies('/admin/products/1')).toEqual([])
    fireEvent.click(screen.getByLabelText('نمایش قیمت در فروشگاه'))
    save('قیمت فروش (تومان)')
    await waitFor(() => expect(bodies('/admin/products/1')).toEqual([{price: null}]))
  })
})

describe('product form', () => {
  it('reloads a changed stock, keeps the other edits and waits for the admin', async () => {
    let stock = 10
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    reply((path, options) => {
      if (path.startsWith('/admin/overview')) return { ...overview, products: [{ ...product, stock }] }
      if (path === '/admin/products/1' && JSON.parse(String(options!.body)).expectedStock !== stock) throw new ApiError('موجودی تغییر کرده؛ کالا را تازه کنید و دوباره ویرایش کنید.', 409, 'stale_product')
    })
    await editProduct()
    stock = 7
    type('موجودی قابل فروش', '۲۰'); type('نام کامل کالا', 'روغن با نام تازه')
    save('موجودی قابل فروش')
    expect(await screen.findByText(/به ۷ عدد تغییر کرد/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(bodies('/admin/products/1')).toEqual([{ name: 'روغن با نام تازه', stock: 20, expectedStock: 10 }])
    expect([value('موجودی قابل فروش'), value('نام کامل کالا')]).toEqual(['۲۰', 'روغن با نام تازه'])
    expect(document.activeElement).toBe(screen.getByLabelText('موجودی قابل فروش'))
    expect((scrolled.mock.contexts.at(-1) as Element).textContent).toContain('به ۷ عدد تغییر کرد')
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' })
    save('موجودی قابل فروش')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(bodies('/admin/products/1').at(-1)).toEqual({ name: 'روغن با نام تازه', stock: 20, expectedStock: 7 })
  })

  it('brings the whole field and its message above the buttons', async () => {
    await editProduct()
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView')
    screen.getByLabelText('مشخصات و راهنمای تطبیق').focus()
    expect(scrolled.mock.contexts).toEqual([document.activeElement])
    type('موجودی قابل فروش', ''); save('موجودی قابل فروش')
    screen.getByLabelText('نام کامل کالا').focus()
    scrolled.mockClear()
    screen.getByLabelText('موجودی قابل فروش').focus()
    expect(scrolled.mock.contexts).toEqual([screen.getByText('موجودی را وارد کنید.').parentElement])
    // A second refusal leaves the focus where it already is.
    scrolled.mockClear()
    save('موجودی قابل فروش')
    expect(scrolled.mock.contexts).toEqual([screen.getByText('موجودی را وارد کنید.').parentElement])
  })

  it('moves focus to the reason when a save fails', async () => {
    reply((_, options) => { if (options?.method === 'PATCH') throw new ApiError('کد کالا تکراری است.', 409) })
    await editProduct()
    type('کد کالا (SKU)', 'FLT-1'); save('کد کالا (SKU)')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('کد کالا تکراری است.')
    expect(document.activeElement).toBe(alert)
  })

  it('asks before Escape loses typed work, and closes a clean form at once', async () => {
    await editProduct()
    type('نام کامل کالا', 'نام ناتمام')
    screen.getByLabelText('نام کامل کالا').focus()
    escape()
    expect(screen.getByText('تغییرات شما ذخیره نشده‌اند.')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'ادامه ویرایش' }))
    tab('ادامه ویرایش')
    expect(document.activeElement).toBe(screen.getByLabelText('نام کامل کالا'))
    expect(value('نام کامل کالا')).toBe('نام ناتمام')
    tab('انصراف'); tab('خروج بدون ذخیره')
    expect(screen.queryByRole('dialog')).toBeNull()
    tab('ویرایش روغن اصلی')
    expect(value('نام کامل کالا')).toBe('روغن اصلی')
    escape()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('asks before the scrim or browser Back loses typed work', async () => {
    await editProduct()
    type('قیمت فروش (تومان)', '۲')
    const backdrop = screen.getByRole('dialog').parentElement!
    fireEvent.pointerDown(backdrop); fireEvent.click(backdrop)
    tab('ادامه ویرایش')
    await waitFor(() => expect(window.history.state?.hamanDialogs).toBe(1))
    window.history.back()
    fireEvent.click(await screen.findByRole('button', { name: 'خروج بدون ذخیره' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('does not count a reformatted number as a change', async () => {
    await editProduct()
    type('قیمت فروش (تومان)', '100000')
    escape()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('offers the catalog models and keeps one that is only stored', async () => {
    reply(path => path === '/catalog' ? { vehicles: [{ model: 'پراید' }, { model: 'تیبا' }] } : undefined)
    await editProduct()
    const group = screen.getByRole('group', { name: 'خودروهای سازگار' })
    await within(group).findByRole('button', { name: 'تیبا' })
    expect(within(group).getByRole('button', { name: 'پژو' }).getAttribute('aria-pressed')).toBe('true')
    expect(within(group).queryByRole('textbox')).toBeNull()
    tab('تیبا'); save('نام کامل کالا')
    await waitFor(() => expect(bodies('/admin/products/1')).toEqual([{ vehicles: ['پژو', 'تیبا'] }]))
  })

  it('keeps stored vehicles and offers a retry when the models cannot be loaded', async () => {
    let online = false
    reply(path => { if (path === '/catalog') { if (!online) throw new Error('قطع'); return { vehicles: [{ model: 'تیبا' }] } } })
    await editProduct()
    const alert = await screen.findByText(/فهرست خودروها دریافت نشد/)
    expect(screen.getByRole('button', { name: 'پژو' }).getAttribute('aria-pressed')).toBe('true')
    online = true
    fireEvent.click(within(alert).getByRole('button', { name: 'تلاش دوباره' }))
    expect(await screen.findByRole('button', { name: 'تیبا' })).toBeTruthy()
    expect(screen.queryByText(/فهرست خودروها دریافت نشد/)).toBeNull()
  })

  it('leads an empty shop to its first category and then to the product', async () => {
    let categories: unknown[] = []
    reply((path, options) => {
      if (path.startsWith('/admin/overview')) return { ...overview, orders: [], products: [], categories }
      if (path === '/admin/categories') categories = [{ id: 1, ...JSON.parse(String(options!.body)), count: 0 }]
    })
    show()
    await screen.findByText('هنوز سفارشی ثبت نشده است.')
    tab('افزودن کالا')
    expect(screen.getByText(/ابتدا نخستین دسته را بسازید/)).toBeTruthy()
    type('نام دسته', 'فیلترها'); save('نام دسته')
    expect(await screen.findByLabelText('نام کامل کالا')).toBeTruthy()
    expect(within(screen.getByRole('dialog')).getByText(/دسته «فیلترها» ساخته شد/)).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'دسته‌بندی کالا' }).textContent).toBe('فیلترها')
  })
})

describe('store settings', () => {
  it('sends only the edited field and confirms beside the button', async () => {
    await editSettings()
    type('نشانی عمومی فروشگاه', 'تهران')
    save('نشانی عمومی فروشگاه')
    const form = screen.getByLabelText('نشانی عمومی فروشگاه').closest('form')!
    await within(form).findByText('مشخصات فروشگاه ذخیره شد.')
    expect(bodies('/admin/settings')).toEqual([{ contactAddress: 'تهران' }])
    expect(document.activeElement).toBe(within(form).getByRole('button', { name: 'ذخیره مشخصات فروشگاه' }))
    type('نام روش ارسال', 'پیک')
    expect(within(form).queryByText('مشخصات فروشگاه ذخیره شد.')).toBeNull()
  })

  it.each([
    ['هزینه ثابت ارسال (تومان)', '۹۵۰۰۰', { shippingFee: 95000 }],
    ['هزینه ثابت ارسال (تومان)', '0', { shippingFee: 0 }],
    ['آستانه ارسال رایگان (تومان)', '۳۰۰۰۰۰۰', { freeShippingThreshold: 3000000 }],
    ['آستانه ارسال رایگان (تومان)', '', { freeShippingThreshold: null }],
  ])('saves %s as "%s"', async (label, typed, body) => {
    await editSettings()
    type(label, typed); save(label)
    await waitFor(() => expect(bodies('/admin/settings')).toEqual([body]))
  })

  it.each([
    ['هزینه ثابت ارسال (تومان)', '', 'هزینه ارسال را وارد کنید.'],
    ['هزینه ثابت ارسال (تومان)', '10000001', 'هزینه ارسال باید از ۰ تا ۱۰٬۰۰۰٬۰۰۰ تومان باشد.'],
    ['آستانه ارسال رایگان (تومان)', '۲ میلیون', 'آستانه ارسال رایگان را فقط با رقم وارد کنید.'],
    ['آستانه ارسال رایگان (تومان)', '۰', 'آستانه ارسال رایگان باید از ۱ تا ۱٬۰۰۰٬۰۰۰٬۰۰۰ تومان باشد.'],
  ])('refuses %s "%s" without saving', async (label, typed, message) => {
    await editSettings()
    type(label, typed); save(label)
    expect(screen.getByText(message)).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByLabelText(label))
    expect(bodies('/admin/settings')).toEqual([])
  })

  it('sends nothing when a field was changed back', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک'); type('نام روش ارسال', 'پست'); type('هزینه ثابت ارسال (تومان)', '85000')
    save('نام روش ارسال')
    expect(screen.getByText('تغییری برای ذخیره وجود ندارد.')).toBeTruthy()
    expect(bodies('/admin/settings')).toEqual([])
    tab('کالاها')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('کالاها')
  })

  it('asks before another section discards an edit', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    tab('کالاها')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('راه‌اندازی فروشگاه')
    tab('ادامه ویرایش')
    expect(value('نام روش ارسال')).toBe('پیک')
    tab('کالاها'); tab('خروج بدون ذخیره')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('کالاها')
    tab('راه‌اندازی فروشگاه')
    expect(value('نام روش ارسال')).toBe('پست')
  })

  it('asks before browser Back discards an edit', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    window.history.back()
    await screen.findByText('تغییرات شما ذخیره نشده‌اند.')
    expect(window.location.hash).toBe('#settings')
    expect(value('نام روش ارسال')).toBe('پیک')
    tab('خروج بدون ذخیره')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('داشبورد')
  })

  it('stays on the settings until a pending save is answered', async () => {
    await editSettings()
    let fail!: (cause: Error) => void, waiting = false
    reply(path => { if (path === '/admin/settings' && !waiting) { waiting = true; return new Promise((_, reject) => { fail = reject }) } })
    const heading = () => screen.getByRole('heading', { level: 1 }).textContent
    type('نام روش ارسال', 'پیک'); save('نام روش ارسال')
    tab('کالاها'); tab('مشاهده فروشگاه'); tab('خروج از حساب')
    const moved = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))
    window.history.back()
    await moved
    expect(window.location.hash).toBe('#settings')
    expect([heading(), onStore.mock.calls.length, onLogout.mock.calls.length]).toEqual(['راه‌اندازی فروشگاه', 0, 0])
    expect(screen.queryByText('تغییرات شما ذخیره نشده‌اند.')).toBeNull()
    await act(async () => fail(new Error('ارتباط قطع شد')))
    expect(screen.getByRole('alert').textContent).toBe('ارتباط قطع شد')
    expect(value('نام روش ارسال')).toBe('پیک')
    save('نام روش ارسال')
    await screen.findByText('مشخصات فروشگاه ذخیره شد.')
    expect(screen.queryByText('تغییرات شما ذخیره نشده‌اند.')).toBeNull()
    tab('کالاها')
    expect(heading()).toBe('کالاها')
  })

  it('still protects an edit when leaving the account failed', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    tab('خروج از حساب')
    expect(onLogout).not.toHaveBeenCalled()
    tab('خروج بدون ذخیره')
    expect(onLogout).toHaveBeenCalledTimes(1)
    tab('کالاها')
    expect(screen.getByText('تغییرات شما ذخیره نشده‌اند.')).toBeTruthy()
  })

  it('asks only once before leaving for the shop', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    const unload = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
    expect(unload()).toBe(true)
    tab('مشاهده فروشگاه'); tab('خروج بدون ذخیره')
    expect(onStore).toHaveBeenCalledTimes(1)
    expect(unload()).toBe(false)
  })

  it('returns to the page when the control that asked to leave was in the menu', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    screen.getByRole('button', { name: 'کالاها' }).focus()
    tab('کالاها')
    escape()
    expect(document.activeElement).toBe(screen.getByRole('main'))
    expect(value('نام روش ارسال')).toBe('پیک')
  })

  it('puts no mark of approval beside the missing payment gateway', async () => {
    await editSettings()
    const note = screen.getByText(/درگاه متصل نیست/)
    expect(note.closest('.admin-setup')!.querySelector('svg')).toBeNull()
  })

  it('still protects an edit after a product form over it was discarded', async () => {
    await editSettings()
    type('نام روش ارسال', 'پیک')
    tab('افزودن کالا'); type('نام کامل کالا', 'ناتمام')
    escape(); tab('خروج بدون ذخیره')
    tab('کالاها')
    expect(screen.getByText('تغییرات شما ذخیره نشده‌اند.')).toBeTruthy()
  })

  it('shows a product error only in the product form', async () => {
    await editSettings()
    reply((_, options) => { if (options?.method === 'POST') throw new ApiError('کد کالا تکراری است.', 409) })
    tab('افزودن کالا')
    type('قیمت فروش (تومان)', '۱۰۰۰'); save('قیمت فروش (تومان)')
    await screen.findByText('کد کالا تکراری است.')
    expect(screen.getAllByText('کد کالا تکراری است.')).toHaveLength(1)
    expect(screen.getByRole('dialog').textContent).toContain('کد کالا تکراری است.')
  })

  it('keeps the edits after a failed save', async () => {
    await editSettings()
    reply((_, options) => { if (options?.method === 'PATCH') throw new Error('ارتباط قطع شد') })
    type('نام روش ارسال', 'پیک'); save('نام روش ارسال')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toBe('ارتباط قطع شد')
    expect(document.activeElement).toBe(alert)
    expect(value('نام روش ارسال')).toBe('پیک')
  })
})

describe('sections', () => {
  const heading = () => screen.getByRole('heading', { level: 1 }).textContent

  it('keeps the section in the address for reload and Back', async () => {
    window.history.replaceState(null, '', '/#categories')
    show()
    await screen.findByText('دسته تازه')
    expect(heading()).toBe('دسته‌بندی‌ها')
    expect(document.title).toBe('دسته‌بندی‌ها | مدیریت هامان پارت')
    tab('گزارش فروش')
    expect([window.location.hash, document.title]).toEqual(['#reports', 'گزارش فروش | مدیریت هامان پارت'])
    expect(window.scrollTo).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' })
    window.history.back()
    await waitFor(() => expect(heading()).toBe('دسته‌بندی‌ها'))
  })

  it('names what each search looks in', async () => {
    show(); await ready(); tab('کالاها')
    expect(screen.getByPlaceholderText('نام، برند یا کد کالا')).toBeTruthy()
    tab('سفارش‌ها ۱')
    expect(screen.getByPlaceholderText('شماره سفارش، نام مشتری، ایمیل یا موبایل')).toBeTruthy()
  })

  it('uses inventory shortcuts for the empty inquiry store and resets all product filters together', async () => {
    reply(path => path.startsWith('/admin/overview') ? {
      ...overview, settings: { ...settings, checkoutOpen: false, inquiryMode: true },
      orders: [], metrics: { ...overview.metrics, orders: 0, lowStock: 1 }, reports: { byStatus: [], byDay: [] },
      products: [{ ...product, stock: 0 }, overview.products[1]]
    } : undefined)
    show()
    await screen.findByText('فروش با استعلام تلفنی')
    fireEvent.click(screen.getByRole('button', { name: /ناموجود.*۱ کالا/ }))
    expect(screen.getByRole('button', { name: 'ویرایش روغن اصلی' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'ویرایش فیلتر روغن ویژه' })).toBeNull()
    type('جست‌وجوی کالا', 'غایب')
    expect(screen.getByText('کالایی با این مشخصات پیدا نشد.')).toBeTruthy()
    tab('پاک کردن فیلترها')
    expect(screen.getAllByRole('button', { name: /^ویرایش/ })).toHaveLength(2)
    expect(value('جست‌وجوی کالا')).toBe('')
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
  })

  it('opens report counts as filtered orders, clearing the last search and supporting a reset', async () => {
    show(); await ready()
    tab('سفارش‌ها ۱')
    type('جست‌وجو در همه سفارش‌ها', 'قبلی')
    tab('گزارش فروش')
    tab('۱ سفارش در انتظار پرداخت')
    await ready()
    const filters = () => new URLSearchParams(mocked.mock.calls.filter(([path]) => path.startsWith('/admin/orders?')).at(-1)![0].split('?')[1])
    expect(filters().get('status')).toBe('pending_payment')
    expect(filters().get('query')).toBe('')
    tab('پاک کردن فیلترها')
    await ready()
    expect(filters().get('status')).toBe('all')
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
  })

  it('ignores a hash that is not a section', async () => {
    show(); await ready(); tab('کالاها')
    fireEvent.click(screen.getByRole('link', { name: 'رفتن به محتوای مدیریت' }))
    expect(document.activeElement).toBe(screen.getByRole('main'))
    expect(window.location.hash).toBe('#products')
    window.history.pushState(null, '', '#admin-content')
    act(() => { window.dispatchEvent(new PopStateEvent('popstate')) })
    expect(heading()).toBe('کالاها')
  })

  it('links the low stock count to exactly those products', async () => {
    const stocks = [0, 5, 6]
    reply(path => path.startsWith('/admin/overview') ? { ...overview, metrics: { ...overview.metrics, lowStock: 2 }, products: stocks.map((stock, id) => ({ ...product, id, name: `کالای ${stock}`, stock })) } : undefined)
    show(); await ready(); tab('کالاها')
    type('جست‌وجوی کالا', 'هیچ'); tab('داشبورد')
    fireEvent.click(screen.getByRole('button', { name: /موجودی ۵ عدد یا کمتر.*۲ کالا/ }))
    const list = screen.getByRole('region', { name: 'فهرست کالاها' })
    expect(within(list).getAllByRole('button', { name: /^ویرایش/ }).map(node => node.getAttribute('aria-label'))).toEqual(['ویرایش کالای 0', 'ویرایش کالای 5'])
    expect(within(list).getAllByText('ناموجود')).toHaveLength(1)
    expect(within(list).getAllByText('رو به اتمام')).toHaveLength(1)
  })

  it('drops an old success message with the section', async () => {
    await editProduct()
    type('نام کامل کالا', 'روغن تازه'); save('نام کامل کالا')
    await screen.findByText('تغییرات کالا ذخیره شد.')
    await historySettled()
    tab('داشبورد')
    expect(screen.queryByText('تغییرات کالا ذخیره شد.')).toBeNull()
  })

  it('writes the date in Persian order', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-07T08:00:00Z') })
    try {
      show(); await ready()
      expect(screen.getByText('دوشنبه ۱۶ آذر ۱۴۰۵')).toBeTruthy()
    } finally { vi.useRealTimers() }
  })

  it('speaks of a first run only without a filter', async () => {
    reply(path => {
      if (path.startsWith('/admin/overview')) return { ...overview, orders: [], products: [], categories: [], reports: { byStatus: [], byDay: [] } }
      if (path.startsWith('/admin/orders?')) return { orders: [], pagination: { ...pagination, total: 0 } }
    })
    show()
    expect(await screen.findByText('هنوز سفارشی ثبت نشده است.')).toBeTruthy()
    tab('کالاها')
    expect(screen.getByText(/نخستین کالا را اضافه کنید/)).toBeTruthy()
    tab('سفارش‌ها')
    await screen.findByText('هنوز سفارشی ثبت نشده است.')
    type('جست‌وجو در همه سفارش‌ها', 'کسی')
    expect(await screen.findByText('سفارشی با این مشخصات پیدا نشد.')).toBeTruthy()
  })

  it.each(['dashboard', 'orders', 'products', 'categories', 'reports', 'settings'])('has one main heading, named buttons and no arrows in %s', async id => {
    reply(path => path.startsWith('/admin/overview') ? { ...overview, settings, metrics: { ...overview.metrics, orders: 12 } } : undefined)
    window.history.replaceState(null, '', `/#${id}`)
    show()
    await waitFor(() => expect((screen.getByRole('button', { name: 'افزودن کالا' }) as HTMLButtonElement).disabled).toBe(false))
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    expect(document.querySelectorAll(':is(button:not([role=combobox]),a) :is([data-icon=arrow],[data-icon=chevron],[data-icon=refresh],[data-icon=download],[data-icon=logout])')).toHaveLength(0)
    expect(screen.getAllByRole('button').filter(node => !(node.getAttribute('aria-label') || node.textContent?.trim()))).toEqual([])
  })

  it('gives each section one history entry when it is chosen in the phone menu', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('760'), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }))
    show(); await ready()
    const choose = async (name: RegExp) => {
      tab('باز کردن فهرست مدیریت')
      await waitFor(() => expect(window.history.state?.hamanDialogs).toBe(1))
      fireEvent.click(screen.getByRole('button', { name }))
      await historySettled()
    }
    await choose(/^سفارش‌ها/)
    const entries = window.history.length
    await choose(/^کالاها/)
    expect([window.history.length, window.location.hash]).toEqual([entries + 1, '#products'])
    window.history.back()
    await waitFor(() => expect(heading()).toBe('سفارش‌ها'))
    window.history.forward()
    await waitFor(() => expect(heading()).toBe('کالاها'))
  })

  it('closes the phone menu with browser Back and with Escape', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(query => ({ matches: query.includes('760'), media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }))
    show(); await ready()
    const menu = screen.getByRole('button', { name: 'باز کردن فهرست مدیریت' })
    // A touch tap does not necessarily move focus to the trigger.
    fireEvent.click(menu)
    await waitFor(() => expect(window.history.state?.hamanDialogs).toBe(1))
    window.history.back()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(document.activeElement).toBe(menu)
    fireEvent.click(menu)
    expect(screen.getByRole('dialog', { name: 'فهرست مدیریت' })).toBeTruthy()
    escape()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(menu)
  })
})

describe('styles', () => {
  const css = readFileSync('src/admin.css', 'utf8')

  it('never fades the focus ring of a button that keeps focus while it is unavailable', () => {
    expect(css.match(/\[aria-disabled=true\][^{}]*\{[^}]*opacity/g)).toBeNull()
  })

  it('leaves room above the sticky buttons for a focused field', () => {
    expect(css).toMatch(/\.product-modal:has\(\.admin-form\) \{ scroll-padding-block: 1rem 6\.5rem; \}/)
  })

  it('shows orders as cards until the table fits, whatever the text size, and keeps an amount on one line', () => {
    const limits = [...css.matchAll(/@container \(max-width: ([\d.]+)(\w+)\)/g)].map(([, size, unit]) => [Number(size) >= 54, unit])
    expect(limits).toEqual([[true, 'rem']])
    expect(css).toMatch(/\.table-row > \[role=cell\]:nth-child\(3\) \{ white-space: nowrap; \}/)
  })
})
