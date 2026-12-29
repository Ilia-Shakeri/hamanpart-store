import { memo } from 'react'
import type { Overview } from './types'
import { formatPrice, Icon, type IconName } from './ui'

export const lowStockLimit = 5

/** The drilled disc is decorative. Keep it static and out of the shop bundle. */
const BrakeDisc = memo(function BrakeDisc() {
  return <svg className="dashboard-disc" viewBox="-115 -115 230 230" fill="none" stroke="currentColor" aria-hidden="true">
    <path d="M-115 0h230M0-115v230" strokeDasharray="8 3 2 3" opacity=".6" />
    <circle r="108" strokeDasharray="1 5.28" />
    <circle r="99" strokeWidth="2" />
    <circle r="94" />
    <circle r="60" />
    <circle r="55" strokeWidth="2" />
    <circle r="47" />
    <circle r="25" />
    <circle r="20" strokeWidth="3" />
    {Array.from({length: 5}, (_, i) => <g key={i} transform={`rotate(${i * 72 + 14})`}>
      <circle cy="-36" r="6" />
      <circle cy="-36" r="3.5" />
      {[0, 24, 48].map(angle => <g key={angle} transform={`rotate(${angle})`}>
        <path d="M0 -65Q10 -76 11 -90" strokeWidth="2" />
        <circle cx="-16" cy="-86" r="2" /><circle cx="-17" cy="-76" r="2" /><circle cx="-20" cy="-65" r="2" />
      </g>)}
    </g>)}
    <g transform="rotate(-32)" strokeWidth="1.8" strokeLinejoin="round">
      <path d="M-47-93Q0-117 47-93L55-76 49-58 28-44Q0-55-28-44L-49-58-55-76Z" fill="#214e39"/>
      <path d="M-43-87Q0-107 43-87L47-71 30-58Q0-70-30-58L-47-71Z" />
      <path d="M-22-72l8-14h10l-8 14zm16 0 8-14h10L4-72zm16 0 8-14h10l-8 14z" fill="var(--acid)" stroke="none" />
    </g>
  </svg>
})

function Metric({ icon, label, value, unit, onClick }: {
  icon: IconName; label: string; value: number; unit: string; onClick?: () => void
}) {
  const content = <>
    <span className="metric-icon"><Icon name={icon} size={18} /></span>
    <small>{label}</small>
    <strong>{formatPrice(value)} <em>{unit}</em></strong>
  </>
  return onClick ? <button type="button" onClick={onClick}>{content}</button> : <div>{content}</div>
}

type Props = {
  overview: Overview
  pending: number
  inquiry: boolean
  showOrders: (status: string) => void
  showStock: (filter: string) => void
  showCategories: () => void
  showReports: () => void
}

export function AdminDashboard({ overview, pending, inquiry, showOrders, showStock, showCategories, showReports }: Props) {
  const { metrics, categories, products } = overview
  const catalogOnly = inquiry && !metrics.orders && !pending
  const low = <Metric icon="box" label={`موجودی ${formatPrice(lowStockLimit)} عدد یا کمتر`} value={metrics.lowStock} unit="کالا" onClick={() => showStock('low')} />
  return <>
    <section className="welcome-card" aria-labelledby="admin-overview-title">
      <BrakeDisc />
      <div>
        <h2 id="admin-overview-title">{catalogOnly ? 'فروش با استعلام تلفنی' :
          pending ? `${formatPrice(pending)} سفارش در انتظار بررسی پرداخت` : 'سفارشی در انتظار بررسی پرداخت نیست'}</h2>
        {catalogOnly
          ? <button type="button" onClick={() => showStock('all')}><Icon name="box" size={18} />مدیریت کالاها</button>
          : <button type="button" onClick={() => showOrders(pending ? 'pending_payment' : 'all')}>
            <Icon name="orders" size={18} />{pending ? 'بررسی سفارش‌ها' : 'دیدن سفارش‌ها'}
          </button>}
      </div>
    </section>
    <section className="metric-grid" aria-label="آمار فروشگاه">
      {catalogOnly ? <>
        <Metric icon="store" label="کل کالاها" value={products.length} unit="کالا" onClick={() => showStock('all')} />
        <Metric icon="filter" label="دسته‌های کالا" value={categories.length} unit="دسته" onClick={showCategories} />
        {low}
        <Metric icon="bag" label="ناموجود" value={products.filter(p => !p.stock).length} unit="کالا" onClick={() => showStock('out')} />
      </> : <>
        <Metric icon="chart" label="فروش تأییدشده، کل دوره" value={metrics.revenue} unit="تومان" onClick={showReports} />
        <Metric icon="orders" label="کل سفارش‌ها" value={metrics.orders} unit="سفارش" onClick={() => showOrders('all')} />
        {low}
        <Metric icon="user" label="مشتریان ثبت‌شده" value={metrics.customers} unit="نفر" />
      </>}
    </section>
  </>
}
