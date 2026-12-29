export type User = { id: number; name: string; email: string; role: 'admin' | 'customer' }
export type HostContext = {isAdminHost:boolean;publicOrigin:string}
export type Product = { id: number; name: string; sku: string; brand: string; price: number | null; priceVisible?: boolean; oldPrice?: number | null; category: string; label: string; visual: string; color: string; description: string; stock: number; vehicles: string[] }
export type Article = { id: number; title: string; summary: string; body: string; publishedAt: string | null }
export type Category = { id: number; title: string; icon: string; count: number }
export type Vehicle = { brand: string; model: string; years: number[] }
export type Settings = {
  storeName: string
  shippingFee: number
  freeShippingThreshold: number | null
  paymentMode: 'manual'
  shippingMethod?: string
  shippingPolicy?: string
  returnsPolicy?: string
  contactEmail?: string
  contactPhone?: string
  contactAddress?: string
  demo: boolean
  checkoutOpen?: boolean
  inquiryMode?: boolean
  newsletterOpen?: boolean
}
export type Catalog = { products: Product[]; categories: Category[]; vehicles: Vehicle[]; settings: Settings; articles?: Article[] }
export type CartItem = { productId: number; quantity: number }
export type Customer = { name: string; email: string; phone: string; address: string; postalCode: string }
export type Order = { id: string; customer: Customer; items: {productId: number; name: string; price: number; quantity: number; lineTotal: number}[]; subtotal: number; shipping: number; total: number; status: string; createdAt: string; expiresAt?: string | null; note?: string }
export type Overview = { metrics: {revenue: number; orders: number; lowStock: number; customers: number}; orders: Order[]; products: Product[]; categories: Category[] }
export const statusLabels: Record<string, string> = { pending_payment: 'در انتظار پرداخت', paid: 'پرداخت تأییدشده', processing: 'در حال آماده‌سازی', shipped: 'ارسال‌شده', completed: 'تحویل‌شده', cancelled: 'لغوشده' }
