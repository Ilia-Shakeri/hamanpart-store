import { digits } from './api'
import type { Customer } from './types'

// Pasted contact details arrive with spaces, dashes, half-spaces and invisible direction marks.
const compact = (value: string) => digits(value).replace(/[\s\p{Cf}‐-―−-]/gu, '')
const visible = (value: string) => value.replace(/\p{Cf}/gu, '').trim()
// The server refuses control and direction-override characters.
export const plainText = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, '').trim()
export const plainPhone = (value: string) => compact(value).replace(/[().]/g, '').replace(/^(?:\+98|0098|98)?0?(?=9\d{9}$)/, '0')
export const plainPostal = compact
export const plainEmail = visible

export function phoneIssue(value: string): string {
  return /^09\d{9}$/.test(plainPhone(value)) ? '' : 'شماره موبایل باید ۱۱ رقم باشد و با ۰۹ شروع شود.'
}

export function postalIssue(value: string): string {
  const postal = plainPostal(value)
  return !/^\d{10}$/.test(postal) ? 'کد پستی باید ۱۰ رقم باشد.' : /^(\d)\1{9}$/.test(postal) ? 'این کد پستی معتبر نیست.' : ''
}

export function emailIssue(value: string): string {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(plainEmail(value)) ? '' : 'ایمیل را کامل وارد کنید؛ مانند name@example.com'
}

export function nameIssue(value: string): string {
  return visible(value).length >= 2 ? '' : 'نام و نام خانوادگی را وارد کنید.'
}

export function addressIssue(value: string): string {
  return visible(value).length >= 10 ? '' : 'نشانی را کامل بنویسید؛ دست‌کم ۱۰ نویسه.'
}

export const customerIssue: Record<keyof Customer, (value: string) => string> = {name: nameIssue, phone: phoneIssue, email: emailIssue, postalCode: postalIssue, address: addressIssue}
export const plainCustomer = (customer: Customer): Customer => ({name: plainText(customer.name), email: plainEmail(customer.email), phone: plainPhone(customer.phone), address: plainText(customer.address), postalCode: plainPostal(customer.postalCode)})
