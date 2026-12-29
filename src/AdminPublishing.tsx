import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, json } from './api'
import { Modal } from './Modal'
import { Mixed } from './Mixed'
import { persianDigits } from './ui'
import type { Article } from './types'

type Props = { onExpired: () => void }
type Subscriber = { id: number; phone: string; consentAt: string }
type Page<T> = { rows: T[]; hasMore: boolean }
const date = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Tehran' })

function usePage<K extends string, T>(key: K, size: number, onExpired: () => void) {
  const [offset, setOffset] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [page, setPage] = useState<Page<T> | null>(null)
  const [error, setError] = useState('')
  const refresh = () => { setPage(null); setError(''); setAttempt(current => current + 1) }
  useEffect(() => {
    const request = new AbortController()
    api<{ hasMore: boolean } & Record<K, T[]>>(`/admin/${key}?offset=${offset}`, { signal: request.signal })
      .then(data => { if (!request.signal.aborted) setPage({ rows: data[key], hasMore: data.hasMore }) })
      .catch(cause => {
        if (request.signal.aborted) return
        if (cause instanceof ApiError && cause.status === 401) onExpired()
        else setError('فهرست دریافت نشد. دوباره تلاش کنید.')
      })
    return () => request.abort()
  }, [key, offset, attempt, onExpired])
  const move = (direction: number) => { setPage(null); setError(''); setOffset(current => Math.max(0, current + direction * size)) }
  return { page, error, refresh, offset, move }
}

function PageControls({ offset, hasMore, move }: { offset: number; hasMore: boolean; move: (direction: number) => void }) {
  if (!offset && !hasMore) return null
  return <div className="publishing-actions">
    <button type="button" disabled={!offset} onClick={() => move(-1)}>صفحه پیش</button>
    <button type="button" disabled={!hasMore} onClick={() => move(1)}>صفحه بعد</button>
  </div>
}

export function AdminSubscribers({ onExpired }: Props) {
  const { page, error, refresh, offset, move } = usePage<'subscribers', Subscriber>('subscribers', 50, onExpired)
  return <section className="admin-section admin-publishing">
    <h2>اعضای خبرنامه</h2>
    <p>شماره‌ها پس از ثبت رضایت ذخیره می‌شوند. ارسال پیامک فعال نیست.</p>
    {error ? <p role="alert">{error} <button type="button" onClick={refresh}>تلاش دوباره</button></p> : !page
      ? <p role="status">در حال دریافت شماره‌ها…</p>
      : <>{page.rows.length ? <ul className="publishing-list">{page.rows.map(entry =>
        <li key={entry.id}><bdi dir="ltr">{persianDigits(entry.phone)}</bdi><time dateTime={entry.consentAt}>{date.format(new Date(entry.consentAt))}</time></li>)}</ul>
        : <p>شماره‌ای در این صفحه ثبت نشده است.</p>}
        <PageControls offset={offset} hasMore={page.hasMore} move={move} /></>}
  </section>
}

function ArticleEditor({ article, onClose, onSaved, onExpired }: Props & { article: Article | null; onClose: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(article?.title ?? '')
  const [summary, setSummary] = useState(article?.summary ?? '')
  const [body, setBody] = useState(article?.body ?? '')
  const [published, setPublished] = useState(Boolean(article?.publishedAt))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api(article ? `/admin/articles/${article.id}` : '/admin/articles', {
        method: article ? 'PATCH' : 'POST',
        body: json({ title, summary, body, published })
      })
      onSaved()
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onExpired()
      else setError(cause instanceof Error ? cause.message : 'مطلب ذخیره نشد.')
    } finally { setBusy(false) }
  }
  return <Modal title={article ? 'ویرایش مطلب' : 'نوشتن مطلب'} onClose={onClose} closeDisabled={busy}>
    <form className="admin-form publishing-editor" onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>عنوان<input value={title} onChange={event => setTitle(event.target.value)} required minLength={3} maxLength={140} /></label>
        <label>خلاصه (اختیاری)<textarea value={summary} onChange={event => setSummary(event.target.value)} maxLength={320} rows={2} /></label>
        <label>متن مطلب<textarea value={body} onChange={event => setBody(event.target.value)} required minLength={10} maxLength={10000} rows={7} /></label>
        <label className="admin-price-visibility"><input type="checkbox" checked={published} onChange={event => setPublished(event.target.checked)} />نمایش در سایت</label>
      </fieldset>
      {error && <p role="alert" className="admin-error">{error}</p>}
      <div className="publishing-actions"><button type="submit" disabled={busy}>{busy ? 'در حال ذخیره…' : 'ذخیره مطلب'}</button></div>
    </form>
  </Modal>
}

export function AdminArticles({ onExpired }: Props) {
  const { page, error, refresh, offset, move } = usePage<'articles', Article>('articles', 30, onExpired)
  const [editing, setEditing] = useState<{ article: Article | null } | null>(null)
  return <section className="admin-section admin-publishing">
    <div className="publishing-actions"><h2>اخبار و راهنما</h2><button type="button" onClick={() => setEditing({ article: null })}>نوشتن مطلب</button></div>
    {error ? <p role="alert">{error} <button type="button" onClick={refresh}>تلاش دوباره</button></p> : !page
      ? <p role="status">در حال دریافت مطالب…</p>
      : <>{page.rows.length ? <ul className="publishing-list">{page.rows.map(article =>
        <li key={article.id}><div><strong><Mixed text={article.title} /></strong><small>{article.publishedAt ? 'منتشرشده' : 'پیش‌نویس'}</small></div>
          <button type="button" onClick={() => setEditing({ article })} aria-label={`ویرایش ${article.title}`}>ویرایش</button></li>)}</ul>
        : <p>هنوز مطلبی ثبت نشده است.</p>}
        <PageControls offset={offset} hasMore={page.hasMore} move={move} /></>}
    {editing && <ArticleEditor article={editing.article} onClose={() => setEditing(null)} onExpired={onExpired}
      onSaved={() => { setEditing(null); if (offset && !editing.article) move(-offset / 30); else refresh() }} />}
  </section>
}
