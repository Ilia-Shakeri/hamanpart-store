export function InquiryLink({ phone }: { phone: string }) {
  return <a className="inquiry-link" href={`tel:${phone}`}>استعلام قیمت</a>
}
