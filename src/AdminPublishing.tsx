import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, json } from './api'
import { ActionButton } from './ActionButton'
import { FormActions, FormError, type Result } from './admin-forms'
import { Modal } from './Modal'
import { Mixed } from './Mixed'
import { Icon, formatPrice, persianDigits } from './ui'
import type { Article } from './types'
import './admin-publishing.css'

type Props = { onExpired: () => void }
type ListProps = Props & { revision?: number; onLoading?: (loading: boolean) => void }
type Subscriber = { id: number; phone: string; consentAt: string }
type Page<T> = { rows: T[]; hasMore: boolean }
const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' })

function usePage<K extends string, T>(key: K, size: number, { onExpired, revision, onLoading }: ListProps) {
  const panel = useRef<HTMLElement>(null)
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState<Page<T> | null>(null)
  const [error, setError] = useState('')
  // Wait for the dialog to release the page before restoring focus after a save.
  useEffect(() => {
    if (!attempt) return
    panel.current?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'start' })
  }, [attempt])
  const refresh = (next = offset) => {
    setPage(null)
    setError('')
    setOffset(next)
    setAttempt(current => current + 1)
  }
  useEffect(() => {
    const request = new AbortController()
    onLoading?.(true)
    setError('')
    setPage(null)
    api<{ hasMore: boolean } & Record<K, T[]>>(`/admin/${key}?offset=${offset}`, { signal: request.signal })
      .then(data => { if (!request.signal.aborted) setPage({ rows: data[key], hasMore: data.hasMore }) })
      .catch(cause => {
        if (request.signal.aborted) return
        if (cause instanceof ApiError && cause.status === 401) onExpired()
        else setError('فهرست دریافت نشد. دوباره تلاش کنید.')
      })
      .finally(() => { if (!request.signal.aborted) onLoading?.(false) })
    return () => { request.abort(); onLoading?.(false) }
  }, [key, offset, attempt, revision, onExpired, onLoading])
  const move = (direction: number) => refresh(Math.max(0, offset + direction * size))
  return { page, error, refresh, panel, pagination: { number: offset / size + 1, move } }
}

function PageControls({ number, hasMore, move }: { number: number; hasMore: boolean; move: (direction: number) => void }) {
  if (number === 1 && !hasMore) return null
  return <nav className="admin-pagination" aria-label="صفحه‌بندی">
    <span>صفحه {formatPrice(number)}</span>
    <div>
      <button type="button" disabled={number === 1} onClick={() => move(-1)}>صفحه پیش</button>
      <button type="button" disabled={!hasMore} onClick={() => move(1)}>صفحه بعد</button>
    </div>
  </nav>
}

export function AdminSubscribers(props: ListProps) {
  const { page, error, refresh, panel, pagination } = usePage<'subscribers', Subscriber>('subscribers', 50, props)
  return <section className="orders-panel admin-publishing" aria-label="شماره‌ها و زمان ثبت رضایت" ref={panel} tabIndex={-1}>
    <div className="panel-heading"><p>شماره‌ها پس از ثبت رضایت ذخیره می‌شوند. ارسال پیامک فعال نیست.</p></div>
    {error ? <p role="alert" className="admin-error">{error} <button type="button" onClick={() => refresh()}>تلاش دوباره</button></p> : !page
      ? <p role="status" className="admin-empty">در حال دریافت شماره‌ها…</p>
      : <>{page.rows.length ? <ul className="publishing-list">{page.rows.map(entry =>
        <li key={entry.id}><bdi dir="ltr">{persianDigits(entry.phone)}</bdi><time dateTime={entry.consentAt}>{date.format(new Date(entry.consentAt))}</time></li>)}</ul>
        : <p className="admin-empty">شماره‌ای در این صفحه ثبت نشده است.</p>}
        <PageControls {...pagination} hasMore={page.hasMore} /></>}
  </section>
}

function ArticleEditor({ article, onClose, onSaved, onExpired }: Props & { article: Article | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(article?.title ?? '')
  const [summary, setSummary] = useState(article?.summary ?? '')
  const [body, setBody] = useState(article?.body ?? '')
  const [published, setPublished] = useState(Boolean(article?.publishedAt))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Result>()
  const [asking, setAsking] = useState<object | null>(null)
  const dirty = title !== (article?.title ?? '') || summary !== (article?.summary ?? '') ||
    body !== (article?.body ?? '') || published !== Boolean(article?.publishedAt)
  const requestClose = () => {
    if (busy) return
    if (dirty) setAsking({})
    else onClose()
  }
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || asking) return
    setBusy(true)
    setError(undefined)
    try {
      await api(article ? `/admin/articles/${article.id}` : '/admin/articles', {
        method: article ? 'PATCH' : 'POST',
        body: json({ title, summary, body, published })
      })
      onSaved()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired()
      else setError({ ok: false, text: cause instanceof Error ? cause.message : 'مطلب ذخیره نشد.' })
    } finally { setBusy(false) }
  }
  return <Modal title={article ? 'ویرایش مطلب' : 'نوشتن مطلب'} onClose={requestClose} closeDisabled={busy}>
    <form className="admin-form publishing-editor" onSubmit={submit} onChange={() => { setAsking(null); setError(undefined) }}>
      <fieldset className="admin-form-fields" disabled={busy}>
        <label className="description-field">عنوان<input value={title} onChange={event => setTitle(event.target.value)} required minLength={3} maxLength={140} /></label>
        <label className="description-field">خلاصه (اختیاری)<textarea value={summary} onChange={event => setSummary(event.target.value)} maxLength={320} rows={2} /></label>
        <label className="description-field">متن مطلب<textarea value={body} onChange={event => setBody(event.target.value)} required minLength={10} maxLength={10000} rows={6} /></label>
        <label className="publishing-visibility"><input type="checkbox" checked={published} onChange={event => setPublished(event.target.checked)} />نمایش در سایت</label>
      </fieldset>
      <FormError result={error} />
      <FormActions asking={asking} onKeep={() => setAsking(null)} onDiscard={onClose}>
        <button type="button" disabled={busy} onClick={requestClose}>انصراف</button>
        <ActionButton type="submit" pending={busy} pendingLabel="در حال ذخیره…">ذخیره مطلب</ActionButton>
      </FormActions>
    </form>
  </Modal>
}

export function AdminArticles(props: ListProps) {
  const { onExpired } = props
  const { page, error, refresh, panel, pagination } = usePage<'articles', Article>('articles', 30, props)
  const [editing, setEditing] = useState<{ article: Article | null } | null>(null)
  return <section className="orders-panel admin-publishing" aria-label="فهرست مطالب" ref={panel} tabIndex={-1}>
    <div className="panel-heading">
      <p>{page && `${formatPrice(page.rows.length)} مطلب در این صفحه`}</p>
      <button type="button" onClick={() => setEditing({ article: null })}><Icon name="plus" size={18} />نوشتن مطلب</button>
    </div>
    {error ? <p role="alert" className="admin-error">{error} <button type="button" onClick={() => refresh()}>تلاش دوباره</button></p> : !page
      ? <p role="status" className="admin-empty">در حال دریافت مطالب…</p>
      : <>{page.rows.length ? <ul className="publishing-list">{page.rows.map(article =>
        <li key={article.id}><div className="publishing-title"><strong><Mixed text={article.title} /></strong>
          <div>{article.publishedAt
            ? <><small>منتشرشده</small><time dateTime={article.publishedAt}>{date.format(new Date(article.publishedAt))}</time></>
            : <small className="publishing-draft">پیش‌نویس</small>}</div></div>
          <button type="button" className="confirm-btn" onClick={() => setEditing({ article })} aria-label={`ویرایش ${article.title}`}>ویرایش</button></li>)}</ul>
        : <p className="admin-empty">هنوز مطلبی ثبت نشده است.</p>}
        <PageControls {...pagination} hasMore={page.hasMore} /></>}
    {editing && <ArticleEditor article={editing.article} onClose={() => setEditing(null)} onExpired={onExpired}
      onSaved={() => { setEditing(null); refresh(editing.article ? undefined : 0) }} />}
  </section>
}
