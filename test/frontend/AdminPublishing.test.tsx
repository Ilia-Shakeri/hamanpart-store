import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { AdminArticles, AdminSubscribers } from '../../src/AdminPublishing'
import { api } from '../../src/api'

vi.mock('../../src/api', async () => ({ ...await vi.importActual('../../src/api'), api: vi.fn() }))
const request = vi.mocked(api)
const article = { id: 9, title: 'انتخاب روغن', body: 'دفترچه راهنما را بررسی کنید.', summary: '', publishedAt: null }
const page = { articles: [article], hasMore: false }
const button = (name: string) => screen.getByRole('button', { name })
const unload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
beforeEach(() => { request.mockReset().mockResolvedValue(page) })

it('keeps a draft on Back and Escape, then discards it only by explicit choice', async () => {
  render(<AdminArticles onExpired={vi.fn()} />)
  await screen.findByText('پیش‌نویس')
  const open = button('نوشتن مطلب')
  open.focus()
  fireEvent.click(open)
  const title = screen.getByLabelText('عنوان') as HTMLInputElement
  title.focus()
  expect(unload()).toBe(true)
  fireEvent.change(title, { target: { value: article.title } })
  expect(unload()).toBe(false)
  await waitFor(() => expect(history.state?.hamanDialogs).toBe(1))
  await act(async () => {
    const moved = new Promise(resolve => window.addEventListener('popstate', resolve, { once: true }))
    history.back()
    await moved
  })
  expect(document.activeElement).toBe(button('ادامه ویرایش'))
  fireEvent.keyDown(button('ادامه ویرایش'), { key: 'Escape' })
  expect(document.activeElement).toBe(title)
  expect(title.value).toBe(article.title)
  fireEvent.keyDown(title, { key: 'Escape' })
  fireEvent.click(button('خروج بدون ذخیره'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(open)
  expect(unload()).toBe(true)
  expect(request).toHaveBeenCalledTimes(1)
})

it('protects publication-only changes, keeps failed edits and refreshes after retry', async () => {
  render(<AdminArticles onExpired={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'ویرایش انتخاب روغن' }))
  const publish = screen.getByRole('checkbox') as HTMLInputElement
  fireEvent.click(publish)
  fireEvent.click(button('بستن'))
  fireEvent.click(button('ادامه ویرایش'))
  request.mockRejectedValueOnce(new Error('ذخیره نشد'))
  fireEvent.click(button('ذخیره مطلب'))
  const error = await screen.findByRole('alert')
  expect(document.activeElement).toBe(error)
  expect(publish.checked).toBe(true)
  request.mockResolvedValueOnce({ ok: true })
  fireEvent.click(button('ذخیره مطلب'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(request).toHaveBeenCalledWith('/admin/articles/9', {
    method: 'PATCH',
    body: JSON.stringify({ title: article.title, summary: '', body: article.body, published: true })
  })
  expect(request).toHaveBeenLastCalledWith('/admin/articles?offset=0', expect.anything())
  expect(document.activeElement).toBe(screen.getByRole('region'))
})

it('moves focus to the subscriber list and retries the same page on connection failure', async () => {
  request.mockResolvedValueOnce({ subscribers: [], hasMore: true }).mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ subscribers: [{ id: 2, phone: '09120000000', consentAt: '2026-01-03T12:00:00Z' }], hasMore: false })
  render(<AdminSubscribers onExpired={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: 'صفحه بعد' }))
  fireEvent.click(await screen.findByRole('button', { name: 'تلاش دوباره' }))
  expect((await screen.findByText('۰۹۱۲۰۰۰۰۰۰۰')).dir).toBe('ltr')
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/admin/subscribers?offset=0', '/admin/subscribers?offset=50', '/admin/subscribers?offset=50'])
  expect(document.activeElement).toBe(screen.getByRole('region'))
  expect((button('صفحه بعد') as HTMLButtonElement).disabled).toBe(true)
})
