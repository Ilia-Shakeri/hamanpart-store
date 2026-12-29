import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react'
import { api, digits } from './api'
import { ActionButton } from './ActionButton'
import { Select } from './Select'
import { formatPrice } from './ui'
import type { Catalog, Category, Product, Settings } from './types'

export type ProductInput = Omit<Product, 'id'>
export type LaunchSettings = Pick<Settings, 'shippingFee' | 'freeShippingThreshold' | 'shippingMethod' | 'shippingPolicy' | 'returnsPolicy' | 'contactEmail' | 'contactPhone' | 'contactAddress'>
/** The answer to a save. `stock` is the current stock when someone else changed it during the edit. */
export type Result = { ok: boolean; text: string; stock?: number }
/** `asking` is set while the admin decides whether to lose unsaved changes. */
type FormProps = { busy: boolean; result?: Result; dirty: RefObject<boolean>; asking: object | null; onKeep: () => void; onDiscard: () => void }
type NumberRule = { name: string; min: number; max: number; unit: string; optional?: boolean }

const plain = (text: string) => digits(text).replace(/[\s,٬،\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '')
const grouped = (text: string) => /^\d{1,15}$/.test(plain(text)) ? formatPrice(Number(plain(text))) : text
const optionalNumber = (text: string) => plain(text) ? Number(plain(text)) : null
function numberProblem(text: string, { name, min, max, unit, optional = false }: NumberRule) {
  const value = plain(text)
  if (!value) return optional ? '' : `${name} را وارد کنید.`
  if (!/^\d+$/.test(value)) return `${name} را فقط با رقم وارد کنید.`
  return Number(value) < min || Number(value) > max ? `${name} باید از ${formatPrice(min)} تا ${formatPrice(max)} ${unit} باشد.` : ''
}

// On focus, browsers bring only the caret or the input into view; its message could stay behind the dialog's bar of buttons.
const reveal = (field: Element) => (field.closest('.admin-field') ?? field).scrollIntoView({ block: 'nearest' })
function attend(field?: HTMLElement | null) {
  if (!field) return
  field.focus()
  reveal(field)
}

// A number input drops Persian digits without a word and changes its value when the page is scrolled over it.
function NumberField({ label, name, value, onChange, problem = '', note = '', optional = false, placeholder }: { label: string; name: string; value: string; onChange: (value: string) => void; problem?: string; note?: string; optional?: boolean; placeholder?: string }) {
  const id = useId()
  return <div className="admin-field">
    <label>{label}<input name={name} inputMode="numeric" autoComplete="off" maxLength={30} placeholder={placeholder} aria-required={!optional} aria-invalid={problem ? true : undefined} aria-describedby={[note && `${id}-note`, problem && `${id}-problem`].filter(Boolean).join(' ') || undefined} value={value} onChange={event => onChange(event.target.value)} onFocus={event => reveal(event.currentTarget)} onBlur={() => { const shown = grouped(value); if (shown !== value) onChange(shown) }} /></label>
    {note && <small id={`${id}-note`}>{note}</small>}
    {problem && <span id={`${id}-problem`} className="field-error">{problem}</span>}
  </div>
}

function useDirty(dirty: RefObject<boolean>, changed: boolean) {
  useEffect(() => { dirty.current = changed; return () => { dirty.current = false } }, [dirty, changed])
}

/** Validates on submit, then keeps the messages current and moves to the first field that needs attention. */
function useProblems() {
  const [attempt, setAttempt] = useState(0)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => { if (attempt) attend(form.current?.querySelector<HTMLElement>('[aria-invalid=true]')) }, [attempt])
  return { form, attempted: attempt > 0, reject: () => setAttempt(count => count + 1) }
}

// Move focus before the first paint with the error, as the disabled save button lost it.
export function FormError({ result }: { result?: Result }) {
  const node = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => { node.current?.focus() }, [result])
  return result && !result.ok && result.text ? <p ref={node} tabIndex={-1} role="alert" className="admin-form-error">{result.text}</p> : null
}

export function FormActions({ asking, onKeep, onDiscard, children }: Pick<FormProps, 'asking' | 'onKeep' | 'onDiscard'> & { children: ReactNode }) {
  return <div className="modal-actions">{asking ? <DiscardQuestion asking={asking} onKeep={onKeep} onDiscard={onDiscard} /> : children}</div>
}

function DiscardQuestion({ asking, onKeep, onDiscard }: Pick<FormProps, 'asking' | 'onKeep' | 'onDiscard'>) {
  const [previous] = useState(() => document.activeElement as HTMLElement | null)
  const keepButton = useRef<HTMLButtonElement>(null)
  useEffect(() => { keepButton.current?.focus() }, [asking])
  const keep = () => {
    onKeep()
    // A control outside the form may be gone or hidden by now, like one in the closed phone menu.
    const home = keepButton.current?.closest<HTMLElement>('[role=dialog],main')
    if (home?.contains(previous)) previous!.focus()
    else home?.focus({ preventScroll: true })
  }
  return <div className="admin-confirm" onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); keep() } }}>
    <p role="alert">تغییرات شما ذخیره نشده‌اند.</p>
    <button type="button" ref={keepButton} onClick={keep}>ادامه ویرایش</button>
    <button type="button" onClick={onDiscard}>خروج بدون ذخیره</button>
  </div>
}

const shippingRules = {
  shippingFee: { name: 'هزینه ارسال', min: 0, max: 10000000, unit: 'تومان' },
  freeShippingThreshold: { name: 'آستانه ارسال رایگان', min: 1, max: 1000000000, unit: 'تومان', optional: true },
} satisfies Record<string, NumberRule>

export function LaunchSettingsForm({ settings, busy, result, dirty, asking, onKeep, onDiscard, onSave }: FormProps & { settings: Settings; onSave: (changes: Partial<LaunchSettings>) => void }) {
  // Only edited fields are kept here, so everything else follows the saved settings.
  const [edits, setEdits] = useState<Partial<Record<keyof LaunchSettings, string>>>({})
  const { form, attempted, reject } = useProblems()
  const numeric = (key: keyof LaunchSettings): key is keyof typeof shippingRules => key in shippingRules
  const saved = (key: keyof LaunchSettings) => settings[key] ?? (numeric(key) ? null : '')
  const shown = (key: keyof LaunchSettings) => edits[key] ?? (numeric(key) ? grouped(String(saved(key) ?? '')) : String(saved(key)))
  const edit = (key: keyof LaunchSettings) => (value: string) => setEdits(current => ({ ...current, [key]: value }))
  const changes: Partial<LaunchSettings> = Object.fromEntries((Object.keys(edits) as (keyof LaunchSettings)[]).map(key => [key, numeric(key) ? optionalNumber(shown(key)) : shown(key).trim()] as const).filter(([key, value]) => value !== saved(key)))
  const problem = (key: keyof typeof shippingRules) => attempted ? numberProblem(shown(key), shippingRules[key]) : ''
  const changed = Object.keys(changes).length > 0
  useDirty(dirty, changed)
  useEffect(() => {
    if (!result?.ok) return
    setEdits({})
    form.current?.querySelector<HTMLElement>('[type=submit]')?.focus()
  }, [result])
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if ((['shippingFee', 'freeShippingThreshold'] as const).some(key => numberProblem(shown(key), shippingRules[key]))) reject()
    else onSave(changes)
  }
  const field = (key: keyof LaunchSettings) => ({ name: key, value: shown(key), onChange: (event: { target: { value: string } }) => edit(key)(event.target.value) })
  return <form ref={form} className="admin-form admin-launch-form" onSubmit={submit}>
    <p className="admin-hint">این مشخصات در فروشگاه دیده می‌شود.</p>
    <fieldset className="admin-form-fields" disabled={busy}>
      <legend>روش و هزینهٔ ارسال</legend>
      <div className="form-grid">
        <label>نام روش ارسال<input maxLength={120} {...field('shippingMethod')} /></label>
        <NumberField label="هزینه ثابت ارسال (تومان)" name="shippingFee" value={shown('shippingFee')} onChange={edit('shippingFee')} problem={problem('shippingFee')} />
        <NumberField label="آستانه ارسال رایگان (تومان)" name="freeShippingThreshold" value={shown('freeShippingThreshold')} onChange={edit('freeShippingThreshold')} problem={problem('freeShippingThreshold')} note="اگر ارسال رایگان ندارید، خالی بگذارید." optional />
      </div>
    </fieldset>
    <fieldset className="admin-form-fields" disabled={busy}>
      <legend>راه‌های تماس</legend>
      <div className="form-grid">
        <label>شماره تماس عمومی<input type="tel" dir="ltr" maxLength={30} {...field('contactPhone')} /></label>
        <label>ایمیل پشتیبانی<input type="email" dir="ltr" maxLength={254} {...field('contactEmail')} /></label>
        <label>نشانی عمومی فروشگاه<input maxLength={500} {...field('contactAddress')} /></label>
      </div>
    </fieldset>
    <fieldset className="admin-form-fields" disabled={busy}>
      <legend>شرایط خرید</legend>
      <label className="description-field">شرایط ارسال<textarea maxLength={2000} placeholder="محدوده، زمان حدودی و استثناهای ارسال" {...field('shippingPolicy')} /></label>
      <label className="description-field">شرایط بازگشت<textarea maxLength={2000} {...field('returnsPolicy')} /></label>
    </fieldset>
    <FormError result={result} />
    <div role="status">{result?.ok && !changed && <p className="admin-notice">{result.text}</p>}</div>
    <FormActions {...{ asking, onKeep, onDiscard }}><ActionButton type="submit" pending={busy} pendingLabel="در حال ذخیره…">ذخیره مشخصات فروشگاه</ActionButton></FormActions>
  </form>
}

const productRules = {
  price: { name: 'قیمت فروش', min: 1, max: 1000000000, unit: 'تومان', optional: true },
  oldPrice: { name: 'قیمت پیش از تخفیف', min: 1, max: 1000000000, unit: 'تومان', optional: true },
  stock: { name: 'موجودی', min: 0, max: 1000000, unit: 'عدد' },
} satisfies Record<string, NumberRule>
type ProductNumber = keyof typeof productRules

export function ProductForm({ product, note, categories, busy, result, dirty, asking, onKeep, onDiscard, onSave, onClose }: FormProps & {
  product: Product | null; note?: string; categories: Category[]; onSave: (value: ProductInput) => void; onClose: () => void;
}) {
  const [models, setModels] = useState<string[] | null>(null)
  const [modelsFailed, setModelsFailed] = useState(false)
  const [initial] = useState(() => ({
    name: product?.name || '', sku: product?.sku || '', brand: product?.brand || '',
    price: product?.price != null ? formatPrice(product.price) : '', oldPrice: product?.oldPrice ? formatPrice(product.oldPrice) : '',
    stock: formatPrice(product?.stock ?? 0), category: product?.category || categories[0]?.title || '',
    label: product?.label || '', visual: product?.visual || 'oil', color: product?.color || 'amber',
    description: product?.description || '',
  }))
  const [form, setForm] = useState(initial)
  const [priceVisible, setPriceVisible] = useState(product?.priceVisible ?? false)
  const [vehicles, setVehicles] = useState(product?.vehicles || [])
  const { form: node, attempted, reject } = useProblems()
  const loadModels = () => { setModelsFailed(false); return api<Catalog>('/catalog').then(catalog => catalog.vehicles.map(vehicle => vehicle.model)) }
  useEffect(() => {
    let current = true
    loadModels().then(list => { if (current) setModels(list) }, () => { if (current) setModelsFailed(true) })
    return () => { current = false }
  }, [])
  useLayoutEffect(() => { if (result?.stock !== undefined) attend(node.current?.querySelector<HTMLElement>('[name=stock]')) }, [result])
  const set = (key: keyof typeof form) => (value: string) => setForm(current => ({ ...current, [key]: value }))
  const problemWith = (key: ProductNumber) => {
    if (key === 'price' && !plain(form.price) && (priceVisible || plain(form.oldPrice))) return 'ابتدا قیمت فروش را وارد کنید.'
    return numberProblem(form[key], productRules[key]) || (key === 'oldPrice' && plain(form.oldPrice) && Number(plain(form.oldPrice)) < Number(plain(form.price)) ? 'قیمت پیش از تخفیف نباید کمتر از قیمت فروش باشد.' : '')
  }
  const problem = (key: ProductNumber) => attempted ? problemWith(key) : ''
  const same = (key: keyof typeof form) => key in productRules ? plain(form[key]) === plain(initial[key]) : form[key] === initial[key]
  const sameVehicles = [...vehicles].sort().join('|') === [...(product?.vehicles || [])].sort().join('|')
  useDirty(dirty, !sameVehicles || priceVisible !== (product?.priceVisible ?? false) || (Object.keys(form) as (keyof typeof form)[]).some(key => !same(key)))
  const options = [...(models || []), ...(product?.vehicles || []).filter(model => !models?.includes(model))]
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if ((['price', 'oldPrice', 'stock'] as const).some(problemWith)) return reject()
    onSave({ ...form, name: form.name.trim(), sku: form.sku.trim(), brand: form.brand.trim(),
      description: form.description.trim(), label: form.label.trim(), price: optionalNumber(form.price), priceVisible,
      oldPrice: optionalNumber(form.oldPrice), stock: Number(plain(form.stock)),
      vehicles: sameVehicles && product ? product.vehicles : vehicles,
    })
  }
  const number = (key: ProductNumber) => ({ name: key, value: form[key], onChange: set(key), problem: problem(key) })
  return <form ref={node} onSubmit={submit} className="admin-form admin-product-form">
    {note && <p role="status" className="admin-notice">{note}</p>}
    <p className="admin-hint">مشخصات و کد فنی را از روی بسته‌بندی کالا وارد کنید.</p>
    <fieldset className="admin-form-fields" disabled={busy}>
      <div className="form-grid">
        <label>نام کامل کالا<input required minLength={3} maxLength={180} value={form.name} onChange={e => set('name')(e.target.value)} placeholder="مثلاً فیلتر هوای سرکان مناسب پژو ۲۰۶" /></label>
        <label>کد کالا (SKU)<input required minLength={2} maxLength={64} value={form.sku} onChange={e => set('sku')(e.target.value)} placeholder="مثلاً FLT-SRK-206-A" dir="ltr" /></label>
        <label>برند<input required minLength={2} maxLength={80} value={form.brand} onChange={e => set('brand')(e.target.value)} placeholder="مثلاً سرکان" /></label>
        <label>دسته‌بندی<Select label="دسته‌بندی کالا" required disabled={busy} value={form.category} onValueChange={set('category')} options={categories.map(category => ({value:category.title,label:category.title}))} /></label>
      </div>
    </fieldset>
    <fieldset className="admin-form-fields" disabled={busy}>
      <legend>قیمت و موجودی</legend>
      <div className="form-grid">
        <NumberField label="قیمت فروش (تومان)" optional placeholder="اختیاری" {...number('price')} />
        <NumberField label="قیمت پیش از تخفیف (تومان، اختیاری)" optional {...number('oldPrice')} />
        <label className="admin-price-visibility"><input type="checkbox" checked={priceVisible} onChange={event => setPriceVisible(event.target.checked)} />نمایش قیمت در فروشگاه</label>
        <NumberField label="موجودی قابل فروش" {...number('stock')} problem={problem('stock') || (result?.stock === undefined ? '' : `موجودی این کالا هنگام ویرایش به ${formatPrice(result.stock)} عدد تغییر کرد؛ مقدار درست را وارد و دوباره ذخیره کنید.`)} />
      </div>
    </fieldset>
    <fieldset className="admin-form-fields" disabled={busy}>
      <legend>نمایش کالا و سازگاری</legend>
      <div className="form-grid">
        <label>برچسب کوتاه (اختیاری)<input maxLength={30} value={form.label} onChange={e => set('label')(e.target.value)} placeholder="مثلاً بسته ۴ عددی" /></label>
        <label>تصویر نمایشی<Select label="تصویر نمایشی" value={form.visual} disabled={busy} onValueChange={set('visual')} options={[{value:'oil',label:'روغن موتور'},{value:'filter',label:'فیلتر'},{value:'brake',label:'لنت و ترمز'},{value:'coolant',label:'ضدیخ'},{value:'spark',label:'شمع'},{value:'wiper',label:'برف‌پاک‌کن'},{value:'spray',label:'پاک‌کننده'}]} /></label>
        <label>رنگ زمینه<Select label="رنگ زمینه" value={form.color} disabled={busy} onValueChange={set('color')} options={[{value:'amber',label:'کهربایی'},{value:'cream',label:'کرم'},{value:'red',label:'خاکستری گرم'},{value:'blue',label:'آبی روشن'}]} /></label>
      </div>
      <div className="description-field" role="group" aria-labelledby="admin-vehicles"><span id="admin-vehicles">خودروهای سازگار</span>
        {options.length > 0 && <div className="admin-vehicle-options">{options.map(model => <button type="button" key={model} aria-pressed={vehicles.includes(model)} onClick={() => setVehicles(current => current.includes(model) ? current.filter(value => value !== model) : [...current, model])}>{model}</button>)}</div>}
        {modelsFailed && <p className="field-error" role="alert">فهرست خودروها دریافت نشد. <button type="button" className="admin-inline-retry" onClick={() => { loadModels().then(setModels, () => setModelsFailed(true)) }}>تلاش دوباره</button></p>}
      </div>
      <label className="description-field">مشخصات و راهنمای تطبیق<textarea onFocus={event => reveal(event.currentTarget)} required minLength={10} maxLength={2000} value={form.description} onChange={e => set('description')(e.target.value)} placeholder="نوع موتور، کد فنی، تعداد در بسته و نکته لازم پیش از نصب را بنویسید." /></label>
    </fieldset>
    <FormError result={result} />
    <FormActions {...{ asking, onKeep, onDiscard }}><button type="button" disabled={busy} onClick={onClose}>انصراف</button><ActionButton type="submit" pending={busy} pendingLabel="در حال ذخیره…">ذخیره کالا</ActionButton></FormActions>
  </form>
}

export function CategoryForm({ first, busy, result, dirty, asking, onKeep, onDiscard, onSave, onClose }: FormProps & { first: boolean; onSave: (title: string, icon: string) => void; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [icon, setIcon] = useState('oil')
  useDirty(dirty, Boolean(title.trim()) || icon !== 'oil')
  return <form className="admin-form" onSubmit={event => { event.preventDefault(); if (!busy) onSave(title.trim(), icon) }}>
    {first && <p className="admin-hint">هر کالا در یک دسته قرار می‌گیرد؛ ابتدا نخستین دسته را بسازید.</p>}
    <fieldset className="admin-form-fields" disabled={busy}>
    <div className="form-grid"><label>نام دسته<input required minLength={2} maxLength={80} value={title} onChange={e => setTitle(e.target.value)} placeholder="مثلاً قطعات جلوبندی" /></label>
      <label>نماد دسته<Select label="نماد دسته" value={icon} disabled={busy} onValueChange={setIcon} options={[{value:'oil',label:'روغن و سیالات'},{value:'filter',label:'فیلتر'},{value:'brake',label:'ترمز'},{value:'spark',label:'برق'},{value:'wiper',label:'برف‌پاک‌کن'},{value:'spray',label:'نظافت'}]} /></label></div>
    </fieldset>
    <FormError result={result} />
    <FormActions {...{ asking, onKeep, onDiscard }}><button type="button" disabled={busy} onClick={onClose}>انصراف</button><ActionButton type="submit" pending={busy}>ساخت دسته</ActionButton></FormActions>
  </form>
}
