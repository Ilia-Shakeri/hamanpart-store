import { Icon } from './ui'

export function InquiryLink({ phone }: { phone: string }) {
  return <a className="inquiry-link" href={`tel:${phone}`}><Icon name="phone" size={17}/>استعلام قیمت</a>
}
