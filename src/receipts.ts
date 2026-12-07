import type { Order } from './types'
import { statusLabels } from './types'
import { formatPrice } from './ui'

const RECEIPTS_KEY = 'autokala.receipts.v1'
export type SavedReceipt = {id: string; token?: string}
export function loadReceipts(): SavedReceipt[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(RECEIPTS_KEY) || '[]')
    if (!Array.isArray(value)) return []
    const seen = new Set<string>()
    return value.filter((receipt): receipt is SavedReceipt => {
      if (!receipt || typeof receipt !== 'object' || typeof receipt.id !== 'string' || !receipt.id.trim() || receipt.id.length > 80 || seen.has(receipt.id)) return false
      if (receipt.token !== undefined && (typeof receipt.token !== 'string' || receipt.token.length > 256)) return false
      seen.add(receipt.id)
      return true
    }).slice(0, 20)
  } catch { return [] }
}
export function saveReceipt(receipt: SavedReceipt) {
  try { localStorage.setItem(RECEIPTS_KEY, JSON.stringify([receipt, ...loadReceipts().filter(saved => saved.id !== receipt.id)].slice(0, 20))) } catch { /* Receipt remains visible when storage is unavailable. */ }
}
export function clearReceipts() {
  try { localStorage.removeItem(RECEIPTS_KEY) } catch { /* Storage that cannot be reached holds nothing the shop can read. */ }
}

export const orderDate = (value: string) => new Date(value).toLocaleString('fa-IR', {timeZone: 'Asia/Tehran', dateStyle: 'medium', timeStyle: 'short'})
export const shippingText = (amount: number) => amount ? `${formatPrice(amount)} تومان` : 'بدون هزینه'

/** A receipt the buyer can keep and open anywhere: no contact details, and no more than tracking needs. */
export function receiptText(order: Order, token?: string, demo = false) {
  return [
    'رسید سفارش هامان پارت',
    ...(demo ? ['سفارش آزمایشی است و وجهی دریافت نمی‌شود.'] : []),
    '',
    `شماره سفارش: ${order.id}`,
    ...(token ? [`کلید پیگیری: ${token}`] : []),
    `وضعیت: ${statusLabels[order.status] || order.status}`,
    `زمان ثبت: ${orderDate(order.createdAt)}`,
    ...(order.status === 'pending_payment' && order.expiresAt ? [`مهلت پرداخت: ${orderDate(order.expiresAt)}`] : []),
    '',
    ...order.items.map(item => `${item.name}، ${formatPrice(item.quantity)} عدد: ${formatPrice(item.lineTotal)} تومان`),
    `هزینه ارسال: ${shippingText(order.shipping)}`,
    `جمع سفارش: ${formatPrice(order.total)} تومان`,
    '',
    token ? 'برای پیگیری، در سایت بخش «پیگیری سفارش» را باز کنید و شماره و کلید را وارد کنید. کلید را به کسی ندهید.' : 'برای پیگیری، در سایت وارد حساب شوید و «سفارش‌های من» را ببینید.',
    '',
  ].join('\r\n')
}
