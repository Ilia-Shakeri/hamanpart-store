import { forwardRef } from 'react'
import type { Order } from './types'
import { statusLabels } from './types'
import { Mixed } from './Mixed'
import { formatPrice, Icon } from './ui'
import { orderDate, shippingText } from './receipts'

export const AccountOrderCard = forwardRef<HTMLElement, {order:Order; expanded?:boolean}>(function AccountOrderCard({order,expanded=false}, ref) {
  return <article className="account-order" ref={ref} tabIndex={-1} aria-label={`سفارش ${order.id}`}>
    <header><h4>سفارش <bdi>{order.id}</bdi></h4><span className={`account-order-status status-${order.status}`}>{statusLabels[order.status] || order.status}</span></header>
    <p className="account-order-date">ثبت در <time dateTime={order.createdAt}>{orderDate(order.createdAt)}</time></p>
    <details open={expanded}><summary><span>جزئیات کالاها <small>({formatPrice(order.items.reduce((sum,item)=>sum+item.quantity,0))} عدد)</small></span><Icon name="chevron" size={16}/></summary>
      <ul className="account-order-lines">{order.items.map(item=><li key={item.productId}><div><h5><Mixed text={item.name}/></h5><span>{formatPrice(item.quantity)} عدد · هر عدد {formatPrice(item.price)} تومان</span></div><strong>{formatPrice(item.lineTotal)} <small>تومان</small></strong></li>)}</ul>
    </details>
    <dl><div><dt>هزینه ارسال</dt><dd>{shippingText(order.shipping)}</dd></div><div><dt>جمع سفارش</dt><dd><strong>{formatPrice(order.total)}</strong> تومان</dd></div></dl>
    {order.status==='pending_payment'&&<p className="account-order-note">پرداخت هنوز انجام نشده است.{order.expiresAt&&<> مهلت پرداخت: <time dateTime={order.expiresAt}>{orderDate(order.expiresAt)}</time></>}</p>}
  </article>
})
