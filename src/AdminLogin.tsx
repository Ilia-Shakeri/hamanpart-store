import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, json } from './api'
import type { User } from './types'
import { formatPrice } from './ui'
import { ActionButton } from './ActionButton'
import { BrandLogo } from './BrandLogo'

const problem=(failure:unknown)=>failure instanceof ApiError&&failure.status===429&&failure.retryAfter?`تعداد تلاش‌ها زیاد شد. حدود ${formatPrice(Math.ceil(failure.retryAfter/60))} دقیقه دیگر دوباره تلاش کنید.`:(failure as Error).message

export default function AdminLogin({publicOrigin,onAuthenticated,notice=''}:{publicOrigin:string;onAuthenticated:(user:User)=>void;notice?:string}) {
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const email=useRef<HTMLInputElement>(null)
  const password=useRef<HTMLInputElement>(null)
  useEffect(()=>{document.title='ورود | مدیریت هامان پارت'},[])
  // The panel and its focus are gone when a session ends.
  useEffect(()=>{if(notice)email.current?.focus()},[notice])
  // The disabled form lost the focus while the password was checked.
  useEffect(()=>{if(error)password.current?.focus()},[error])
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(busy)return
    const data=new FormData(event.currentTarget)
    setBusy(true);setError('')
    try {const result=await api<{user:User}>('/auth/login',{method:'POST',body:json(Object.fromEntries(data))});if(result.user.role!=='admin')throw new Error('این حساب دسترسی مدیریت ندارد.');onAuthenticated(result.user)}
    catch(failure){setError(problem(failure))}finally{setBusy(false)}
  }
  return <main className="admin-gate" dir="rtl"><div className="admin-login-card"><BrandLogo light/><h1>مدیریت هامان پارت</h1>{notice?<p role="alert">{notice}</p>:<p>با حساب مدیر وارد شوید.</p>}<form onSubmit={submit}><fieldset disabled={busy}><label>ایمیل مدیر<input ref={email} required type="email" name="email" dir="ltr" autoComplete="username"/></label><label>رمز عبور<input ref={password} required type="password" name="password" dir="ltr" minLength={12} maxLength={128} autoComplete="current-password" aria-describedby={error?'admin-login-error':undefined}/></label><ActionButton className="admin-login-submit" pending={busy} pendingLabel="در حال بررسی…">ورود به مدیریت</ActionButton></fieldset>{error&&<p id="admin-login-error" className="admin-login-error" role="alert">{error}</p>}</form><a href={publicOrigin}>بازگشت به فروشگاه</a></div></main>
}
