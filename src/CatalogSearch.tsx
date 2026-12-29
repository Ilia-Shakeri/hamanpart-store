import { useId, useMemo, useState } from 'react'
import { normalize } from './api'
import { Mixed } from './Mixed'
import { Icon } from './ui'
import type { Product } from './types'

export const searchText = (value: string) => normalize(value.replace(/[\u0640\u064b-\u065f]/g, ''))
const joined = (value: string) => value.replace(/[^\p{L}\p{N}]+/gu, '')

export function searchable(product: Product) {
  const names = [product.name, product.brand, product.sku, product.category].map(searchText)
  return {
    names,
    text: [...names, searchText([product.description, ...product.vehicles].join(' '))].join(' '),
    codes: names.map(joined).join(' ')
  }
}

export function found({ text, codes }: ReturnType<typeof searchable>, word: string) {
  const plain = joined(word)
  return Boolean(plain && (text.includes(word) || text.includes(plain) || plain.length > 3 && codes.includes(plain)))
}

function oneEdit(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false
  if (a.length > b.length) return oneEdit(b, a)
  const mismatch = [...a].findIndex((letter, index) => letter !== b[index])
  if (mismatch < 0) return true
  return a.slice(mismatch + (a.length === b.length ? 1 : 0)) === b.slice(mismatch + 1)
}

export function catalogSuggestions(products: Product[], index: Map<number, ReturnType<typeof searchable>>, query: string) {
  const normalized = searchText(query).trim()
  const compact = joined(normalized)
  if (!compact) return []
  const words = normalized.split(' ').filter(word => joined(word))
  return products.flatMap(product => {
    const entry = index.get(product.id)!
    const [name, , sku] = entry.names
    let score = 0
    if (compact === joined(sku)) score = 80
    else if (normalized === name) score = 70
    else if (name.startsWith(normalized) || joined(sku).startsWith(compact)) score = 60
    else if (entry.names.some(value => value.includes(normalized))) score = 50
    else if (words.every(word => found(entry, word))) score = 40
    else if (words.every(word => found(entry, word) || word.length >= 4 &&
      entry.names.some(value => value.split(/[\s-]+/).some(token => oneEdit(word, token))))) score = 20
    return score ? [{ product, score }] : []
  }).sort((a, b) => b.score - a.score).slice(0, 5).map(({ product }) => product)
}

export function CatalogSearch({ query, onChange, onChoose, onSubmit, products, index }: {
  query: string; onChange: (value: string) => void; onChoose: (product: Product) => void; onSubmit: () => void;
  products: Product[]; index: Map<number, ReturnType<typeof searchable>>
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const results = useMemo(() => catalogSuggestions(products, index, query), [products, index, query])
  const expanded = open && Boolean(joined(searchText(query)))
  const close = () => { setOpen(false); setActive(-1) }
  const choose = (product: Product) => { close(); onChoose(product) }
  return <form className="header-search" role="search" aria-label="جست‌وجوی فروشگاه"
    onSubmit={event => {
      event.preventDefault()
      if (expanded && results[active]) choose(results[active])
      else { close(); onSubmit() }
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close() }}>
    <Icon name="search" size={20} />
    <input type="search" role="combobox" aria-label="جست‌وجو در فروشگاه" placeholder="نام یا کد کالا" maxLength={120}
      autoComplete="off" aria-autocomplete="list" aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      aria-activedescendant={expanded && results[active] ? `${id}-${results[active].id}` : undefined}
      value={query} onFocus={() => setOpen(true)}
      onChange={event => { onChange(event.target.value); setActive(-1); setOpen(true) }}
      onKeyDown={event => {
        if (event.key === 'Escape' && expanded) { event.preventDefault(); close() }
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && results.length) {
          event.preventDefault()
          setOpen(true)
          setActive(current => event.key === 'ArrowDown' ? (current + 1) % results.length : current <= 0 ? results.length - 1 : current - 1)
        }
      }} />
    <button type="submit">جست‌وجو</button>
    {expanded && <div className="catalog-suggestions">
      <ul id={id} role="listbox" aria-label="پیشنهاد کالا">{results.map((product, index) =>
        <li key={product.id} id={`${id}-${product.id}`} role="option" aria-selected={index === active}
          onPointerDown={event => event.preventDefault()} onClick={() => choose(product)}>
          <strong><Mixed text={product.name} /></strong><small>{product.brand} · <bdi dir="ltr">{product.sku}</bdi></small>
        </li>)}</ul>
      {!results.length && <p role="status">کالای نزدیکی پیدا نشد. نام کوتاه‌تر یا کد کالا را امتحان کنید.</p>}
    </div>}
  </form>
}
