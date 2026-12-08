import { useEffect, useRef, useState, type MouseEvent, type RefObject } from 'react'
import { ActionButton } from './ActionButton'
import { Mixed } from './Mixed'
import { Modal } from './Modal'
import type { Result } from './admin-forms'
import { statusLabels, type Order } from './types'
import { formatPrice } from './ui'

const nextStatus: Record<string, string> = { pending_payment: 'paid', paid: 'processing', processing: 'shipped', shipped: 'completed' }
const actionLabels: Record<string, string> = { paid: 'تأیید دریافت وجه', processing: 'شروع آماده‌سازی', shipped: 'ثبت ارسال سفارش', completed: 'ثبت تحویل سفارش' }
const dateFormatter = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' })
export const dateLabel = (value: string | Date) => dateFormatter.format(new Date(value))

export function OrderDialog({ order, checkoutOpen, busy, result, returnFocusRef, onStatus, onClose }: { order: Order; checkoutOpen: boolean; busy: boolean; result?: Result; returnFocusRef: RefObject<HTMLElement | null>; onStatus: (status: string) => void; onClose: () => void }) {
  const [step, setStep] = useState({ status: order.status, paid: false, cancel: false })
  // A confirmation only counts for the status it was given for.
  if (step.status !== order.status) setStep({ status: order.status, paid: false, cancel: false })
  const feedback = useRef<HTMLDivElement>(null)
  // The pressed button is disabled during the write and may not exist afterwards.
  useEffect(() => { if (result) feedback.current?.focus() }, [result])
  // Each step puts the next action in the same place, where the second click of a double-click would land. Keyboard clicks have no detail.
  const changed = useRef(0)
  useEffect(() => { changed.current = performance.now() }, [busy, order.status, step.cancel])
  const press = (status: string) => (event: MouseEvent) => { if (!event.detail || performance.now() - changed.current > 600) onStatus(status) }
  const { customer } = order
  const pending = order.status === 'pending_payment'
  const next = nextStatus[order.status]
  const note = order.note?.trim()
  return <Modal closeDisabled={busy} title="جزئیات سفارش" onClose={onClose} returnFocusRef={returnFocusRef}>
    <div className="admin-order-detail"><div className="admin-order-heading"><strong dir="ltr">{order.id}</strong><span className={`status status-${order.status}`}>{statusLabels[order.status] || order.status}</span></div><p className="admin-hint">ثبت‌شده در {dateLabel(order.createdAt)}</p>
      <dl className="admin-customer"><div><dt>نام مشتری</dt><dd>{customer.name}</dd></div><div><dt>شماره موبایل</dt><dd dir="ltr">{customer.phone}</dd></div><div><dt>ایمیل</dt><dd dir="ltr">{customer.email || 'ثبت نشده'}</dd></div><div><dt>کد پستی</dt><dd dir="ltr">{customer.postalCode}</dd></div><div className="admin-address"><dt>نشانی تحویل</dt><dd>{customer.address}</dd></div>{note && <div className="admin-address admin-order-note"><dt>یادداشت مشتری</dt><dd>{note}</dd></div>}</dl>
      <ul className="admin-order-items">{order.items.map(item => <li key={item.productId}><div><strong><Mixed text={item.name} /></strong><span>{formatPrice(item.quantity)} عدد × {formatPrice(item.price)} تومان</span></div><b>{formatPrice(item.lineTotal)} تومان</b></li>)}</ul>
      <dl className="admin-order-totals"><div><dt>جمع کالاها</dt><dd>{formatPrice(order.subtotal)} تومان</dd></div><div><dt>هزینه ارسال</dt><dd>{formatPrice(order.shipping)} تومان</dd></div><div><dt>مبلغ سفارش</dt><dd><strong>{formatPrice(order.total)} تومان</strong></dd></div></dl>
      {pending && order.expiresAt && <p className="admin-hint">پایان رزرو موجودی: {dateLabel(order.expiresAt)}</p>}
      {pending && checkoutOpen && !step.cancel && <label className="admin-payment-check"><input type="checkbox" checked={step.paid} onChange={event => setStep({ ...step, paid: event.target.checked })} disabled={busy} /><span>دریافت وجه این سفارش را بررسی کرده‌ام. این تأیید دستی است و تراکنش درگاه ایجاد نمی‌کند.</span></label>}
      {step.cancel && <p role="alert" className="admin-form-error">این سفارش لغو و موجودی آن آزاد می‌شود. بازگرداندن سفارش لغوشده ممکن نیست. لغو شود؟</p>}
      <div ref={feedback} tabIndex={-1} className="admin-order-feedback">
        <div role="status">{result?.ok && <p className="admin-notice">{result.text}</p>}</div>
        {result && !result.ok && <p className="admin-form-error" role="alert">{result.text}</p>}
      </div>
      {(pending || next) && <div className="modal-actions admin-order-actions">{step.cancel ? <><button type="button" disabled={busy} onClick={() => setStep({ ...step, cancel: false })}>نگه‌داشتن سفارش</button><ActionButton type="button" className="admin-cancel" pending={busy} onClick={press('cancelled')}>تأیید لغو سفارش</ActionButton></> : <>{pending && <button type="button" className="admin-cancel" disabled={busy} onClick={() => setStep({ ...step, cancel: true })}>لغو سفارش و بازگرداندن موجودی</button>}{next && (!pending || checkoutOpen) && <ActionButton type="button" pending={busy} disabled={pending && !step.paid} onClick={press(next)}>{actionLabels[next]}</ActionButton>}</>}</div>}
    </div>
  </Modal>
}
