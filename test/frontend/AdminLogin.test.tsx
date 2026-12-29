import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import AdminLogin from '../../src/AdminLogin'
import { api, ApiError } from '../../src/api'

vi.mock('../../src/api', async () => ({ ...await vi.importActual('../../src/api'), api: vi.fn() }))
const mocked = vi.mocked(api)
const signedIn = vi.fn()
beforeEach(() => { mocked.mockReset(); signedIn.mockReset() })
const show = (notice?: string) => render(<AdminLogin publicOrigin="http://127.0.0.1:3001" notice={notice} onAuthenticated={signedIn} />)
function signIn() {
  fireEvent.change(screen.getByLabelText('ایمیل مدیر'), { target: { value: 'manager@example.test' } })
  fireEvent.change(screen.getByLabelText('رمز عبور'), { target: { value: 'a-long-password' } })
  fireEvent.submit(screen.getByLabelText('رمز عبور').closest('form')!)
}

it('signs an admin in', async () => {
  const user = { id: 1, name: 'مدیر', email: 'manager@example.test', role: 'admin' }
  mocked.mockResolvedValue({ user } as never)
  show(); signIn()
  await waitFor(() => expect(signedIn).toHaveBeenCalledWith(user))
  expect(JSON.parse(String(mocked.mock.calls[0][1]?.body))).toEqual({ email: 'manager@example.test', password: 'a-long-password' })
})

it('explains an ended session and starts at the first field', () => {
  show('نشست شما پایان یافت.')
  expect(screen.getByRole('alert').textContent).toBe('نشست شما پایان یافت.')
  expect(document.activeElement).toBe(screen.getByLabelText('ایمیل مدیر'))
})

it('shows no notice or stolen focus on a normal visit', () => {
  show()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.activeElement).toBe(document.body)
  expect(document.title).toBe('ورود | مدیریت هامان پارت')
})

it('reveals the existing password without submitting, then masks it again on submit', async () => {
  mocked.mockRejectedValue(new ApiError('ایمیل یا رمز درست نیست.', 401))
  show()
  const field = screen.getByLabelText<HTMLInputElement>('رمز عبور')
  const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'نمایش رمز عبور' })
  expect(screen.getByLabelText('ایمیل مدیر').getAttribute('autocomplete')).toBe('username')
  expect(field.autocomplete).toBe('current-password')
  expect(field.type).toBe('password')
  fireEvent.change(field, { target: { value: 'a-long-password' } })
  fireEvent.click(toggle)
  expect(field.type).toBe('text')
  expect(field.value).toBe('a-long-password')
  expect(mocked).not.toHaveBeenCalled()
  signIn()
  await screen.findByRole('alert')
  expect(toggle.checked).toBe(false)
  expect(field.type).toBe('password')
  expect(field.value).toBe('a-long-password')
  expect(JSON.parse(String(mocked.mock.calls[0][1]?.body))).toEqual({ email: 'manager@example.test', password: 'a-long-password' })
})

it('returns focus to the password after every failed attempt', async () => {
  mocked.mockRejectedValue(new ApiError('ایمیل یا رمز درست نیست.', 401))
  show()
  for (let attempt = 0; attempt < 2; attempt++) {
    screen.getByRole('button', { name: 'ورود به مدیریت' }).focus()
    signIn()
    await waitFor(() => expect(mocked).toHaveBeenCalledTimes(attempt + 1))
    expect((await screen.findByRole('alert')).textContent).toBe('ایمیل یا رمز درست نیست.')
    expect(document.activeElement).toBe(screen.getByLabelText('رمز عبور'))
  }
})

it.each([[840, '۱۴'], [841, '۱۵'], [20, '۱']])('says how long a lockout of %i seconds lasts', async (seconds, minutes) => {
  mocked.mockRejectedValue(new ApiError('درخواست زیاد است. کمی بعد تلاش کنید.', 429, undefined, seconds))
  show(); signIn()
  expect((await screen.findByRole('alert')).textContent).toContain(`${minutes} دقیقه`)
})

it('refuses a customer account', async () => {
  mocked.mockResolvedValue({ user: { id: 2, name: 'مشتری', email: 'c@example.test', role: 'customer' } } as never)
  show(); signIn()
  expect((await screen.findByRole('alert')).textContent).toBe('این حساب دسترسی مدیریت ندارد.')
  expect(signedIn).not.toHaveBeenCalled()
})

it('shows the brand as a picture, not as a button', () => {
  show()
  expect(screen.getByRole('img', { name: 'هامان پارت' })).toBeTruthy()
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: 'ورود به مدیریت' })])
})

it('uses words instead of arrows', () => {
  show()
  expect(document.querySelectorAll(':is(button,a) :is([data-icon=arrow],[data-icon=chevron])')).toHaveLength(0)
  expect(screen.getByRole('link', { name: 'بازگشت به فروشگاه' }).getAttribute('href')).toBe('http://127.0.0.1:3001')
})
