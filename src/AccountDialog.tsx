import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { api, ApiError, digits, json } from './api'
import { Modal } from './Modal'
import { Select } from './Select'
import { ActionButton } from './ActionButton'
import { LoadingCar } from './LoadingCar'
import { AccountOrderCard } from './AccountOrderCard'
import { useDialogMotion } from './dialog-motion'
import { clearReceipts, loadReceipts } from './receipts'
import type { Order, User } from './types'
import './account.css'

// Copied order numbers and keys bring invisible direction marks, spaces and Persian digits with them.
const typedCode=(value:string)=>digits(value).replace(/[\s\p{Cf}]/gu,'')
const sessionEnded='نشست شما پایان یافت. دوباره وارد شوید.'
type Mode='login'|'register'|'track'|'orders'
type Busy='auth'|'track'|'more'|'logout'|null
type History={orders:Order[];pagination:{hasMore:boolean}}
type Props={user:User|null;canRegister?:boolean;onCheckSession?:()=>Promise<number|null|undefined>;onClose:()=>void;onAuthenticated:(user:User)=>void;onLogout:()=>void|Promise<void>}

export function AccountDialog({user:owner,canRegister=true,onCheckSession,onClose,onAuthenticated,onLogout}:Props) {
  const [expired,setExpired]=useState(false)
  const user=expired?null:owner
  const [mode,setMode]=useState<Mode>(user?'orders':'login')
  const [busy,setBusy]=useState<Busy>(null)
  const [error,setError]=useState('')
  const [orders,setOrders]=useState<Order[]>([])
  const [ordersLoading,setOrdersLoading]=useState(Boolean(user))
  const [hasMore,setHasMore]=useState(false)
  const [ordersError,setOrdersError]=useState('')
  const [ordersAttempt,setOrdersAttempt]=useState(0)
  const [tracked,setTracked]=useState<Order|null>(null)
  const [id,setId]=useState('')
  const [token,setToken]=useState('')
  const [savedReceipt,setSavedReceipt]=useState('')
  const [saved,setSaved]=useState(loadReceipts)
  const [forgotten,setForgotten]=useState(false)
  const [firstNew,setFirstNew]=useState('')
  const [showPassword,setShowPassword]=useState(false)
  const tracking=useRef({version:0,controller:null as AbortController|null})
  const historyVersion=useRef(0)
  const historyOffset=useRef(0)
  const mounted=useRef(true)
  const panel=useRef<HTMLDivElement>(null)
  const errorTarget=useRef<HTMLDivElement>(null)
  const trackedTarget=useRef<HTMLElement>(null)
  const newOrder=useRef<HTMLElement>(null)
  const viewHeading=useRef<HTMLHeadingElement>(null)
  const formId=useId()
  const previousUser=useRef(user?.id)
  const knownUser=useRef(user?.id)
  const {closing,requestClose}=useDialogMotion(panel,Boolean(busy),onClose)
  const locked=Boolean(busy)||closing
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;tracking.current.controller?.abort();historyVersion.current++}},[])
  useLayoutEffect(()=>{if(error)errorTarget.current?.focus()},[error])
  useLayoutEffect(()=>{if(trackedTarget.current){trackedTarget.current.focus({preventScroll:true});trackedTarget.current.scrollIntoView({block:'start',behavior:'instant'})}},[tracked])
  useLayoutEffect(()=>{if(firstNew)newOrder.current?.focus()},[firstNew])
  useLayoutEffect(()=>{
    if(!user){previousUser.current=undefined;return}
    if(mode==='orders'&&previousUser.current!==user.id){viewHeading.current?.focus();previousUser.current=user.id}
  },[mode,user?.id])
  useEffect(()=>{
    // Signing out closes this dialog, so a user who disappears while it is open has lost the session.
    setMode(user?'orders':'login');setBusy(null);setError(knownUser.current!==undefined&&!user?sessionEnded:'');setShowPassword(false);setTracked(null);setToken('');setId('');setSavedReceipt('')
    knownUser.current=user?.id
    tracking.current.version++;tracking.current.controller?.abort()
  },[user?.id])
  useEffect(()=>{
    const version=++historyVersion.current
    const controller=new AbortController()
    historyOffset.current=0;setOrders([]);setFirstNew('');setOrdersError('');setHasMore(false);setOrdersLoading(Boolean(user))
    if(user)void loadOrders('',controller.signal)
      .then(result=>{if(version===historyVersion.current){historyOffset.current=result.orders.length;setOrders(result.orders);setHasMore(result.pagination.hasMore)}})
      .catch(e=>{if(version===historyVersion.current&&!controller.signal.aborted&&!sessionLost(e))setOrdersError(e.message)})
      .finally(()=>{if(version===historyVersion.current)setOrdersLoading(false)})
    return()=>{controller.abort();historyVersion.current++}
  },[user?.id,ordersAttempt])
  // Another tab may have switched accounts; its orders must not appear under this name.
  const loadOrders=async(page:string,signal?:AbortSignal)=>{
    const [result,sessionOwner]=await Promise.all([api<History>(`/orders?limit=50${page}`,{signal}),onCheckSession?.()])
    return sessionOwner===undefined||sessionOwner===user?.id?result:{orders:[],pagination:{hasMore:false}}
  }
  const sessionLost=(failure:unknown)=>{
    if(!(failure instanceof ApiError)||failure.status!==401)return false
    setExpired(true);return true
  }
  const retryOrders=()=>{viewHeading.current?.focus();setOrdersAttempt(value=>value+1)}
  const forgetReceipts=()=>{
    clearReceipts();setSaved([]);setForgotten(true)
    if(savedReceipt){clearTracking();setSavedReceipt('');setId('');setToken('')}
    viewHeading.current?.focus()
  }
  const clearTracking=()=>{
    tracking.current.version++;tracking.current.controller?.abort();setTracked(null);setError('')
    setBusy(current=>current==='track'?null:current)
  }
  const switchMode=(next:Mode)=>{if(locked)return;clearTracking();setShowPassword(false);setForgotten(false);setMode(next)}
  const submit=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(locked)return
    setBusy('auth');setShowPassword(false);setError('')
    const data=new FormData(event.currentTarget)
    try {const result=await api<{user:User}>(`/auth/${mode}`,{method:'POST',body:json(Object.fromEntries(data))});if(mounted.current){setExpired(false);onAuthenticated(result.user)}}
    catch(e){if(mounted.current)setError((e as Error).message)}finally{if(mounted.current)setBusy(null)}
  }
  const track=async(event:FormEvent)=>{
    event.preventDefault();if(locked)return
    const version=++tracking.current.version
    tracking.current.controller?.abort();const controller=new AbortController();tracking.current.controller=controller
    setError('');setTracked(null)
    const receiptToken=typedCode(token)
    const orderNumber=typedCode(id).toUpperCase()
    if(!/^[A-Z0-9-]+$/.test(orderNumber)){setError('شماره سفارش درست نیست. آن را از روی رسید کپی کنید.');return}
    if(/[^!-~]/.test(receiptToken)){setError('کلید پیگیری درست نیست. آن را از روی رسید کپی کنید.');return}
    setBusy('track')
    try {const result=await api<{order:Order}>(`/orders/${orderNumber}`,{headers:{'X-Receipt-Token':receiptToken},signal:controller.signal});if(version===tracking.current.version&&mounted.current)setTracked(result.order)}
    catch(e){if(version===tracking.current.version&&mounted.current&&!controller.signal.aborted)setError(e instanceof ApiError&&e.status===404?'سفارش پیدا نشد. شماره و کلید پیگیری را بررسی کنید.':(e as Error).message)}
    finally{if(version===tracking.current.version&&mounted.current)setBusy(null)}
  }
  const moreOrders=async()=>{
    if(locked)return;setBusy('more');setError('');const version=historyVersion.current
    try {const result=await loadOrders(`&offset=${historyOffset.current}`);if(version===historyVersion.current){historyOffset.current+=result.orders.length;const added=result.orders.filter(next=>!orders.some(old=>old.id===next.id));setOrders([...orders,...added]);setFirstNew(added[0]?.id||'');if(!added.length)viewHeading.current?.focus();setHasMore(result.pagination.hasMore)}}
    catch(e){if(version===historyVersion.current&&!sessionLost(e))setError((e as Error).message)}finally{if(version===historyVersion.current&&mounted.current)setBusy(null)}
  }
  const logout=async()=>{if(locked)return;setBusy('logout');setError('');try{await onLogout()}catch(e){if(mounted.current)setError((e as Error).message)}finally{if(mounted.current)setBusy(null)}}
  const authMode=!user&&(mode==='login'||mode==='register')
  const title=user?'حساب کاربری':'حساب و پیگیری سفارش'
  const tabs:[Mode,string][]=user?[['orders','سفارش‌های من'],['track','پیگیری سفارش']]:[['login','ورود'],...(canRegister?[['register','ساخت حساب']] as [Mode,string][]:[]),['track','پیگیری سفارش']]
  const heading=mode==='login'?'ورود به حساب':mode==='register'?'ساخت حساب':mode==='orders'?'سفارش‌های حساب':'پیگیری سفارش'
  return <Modal className="account-dialog" surfaceRef={panel} title={title} closeDisabled={locked} onClose={requestClose} footer={<div className="account-footer">{user?<ActionButton type="button" pending={busy==='logout'} pendingLabel="در حال خروج…" disabled={locked} onClick={logout}>خروج از حساب</ActionButton>:<button type="button" disabled={locked} onClick={requestClose}>بازگشت به فروشگاه</button>}</div>}>
    <div className="account-body">
      {user&&<p className="account-owner"><strong>{user.name}</strong><bdi className="account-email">{user.email}</bdi></p>}
      <nav className="account-nav" aria-label="بخش‌های حساب">{tabs.map(([value,label])=><button key={value} type="button" aria-pressed={mode===value} disabled={locked} onClick={()=>switchMode(value)}>{label}</button>)}</nav>
      <div className="account-view" key={`${mode}-${user?.id??'guest'}`}>
        <header className="account-view-head"><h3 ref={viewHeading} tabIndex={-1}>{heading}</h3>{authMode&&!canRegister&&<p>ساخت حساب تازه هنوز فعال نیست.</p>}</header>
        {authMode&&<form id={formId} onSubmit={submit}>
          <div className="form-grid">{mode==='register'&&<label>نام و نام خانوادگی<input disabled={locked} required name="name" autoComplete="name" minLength={2} maxLength={120}/></label>}
          <label>ایمیل<input disabled={locked} required name="email" type="email" maxLength={254} dir="ltr" autoComplete="username" placeholder="name@example.com"/></label>
          <label htmlFor={`${formId}-password`}>رمز عبور</label><div className="account-password"><input id={`${formId}-password`} disabled={locked} required name="password" type={showPassword?'text':'password'} dir="ltr" minLength={12} maxLength={128} autoComplete={mode==='register'?'new-password':'current-password'} autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-describedby={mode==='register'?`${formId}-password-hint`:undefined}/><button type="button" disabled={locked} aria-controls={`${formId}-password`} aria-label={showPassword?'پنهان کردن رمز عبور':'نمایش رمز عبور'} onClick={()=>setShowPassword(value=>!value)}>{showPassword?'پنهان':'نمایش'}</button></div>
          {mode==='register'&&<p className="account-hint" id={`${formId}-password-hint`}>حداقل ۱۲ نویسه</p>}
          </div><div className="modal-actions"><ActionButton pending={busy==='auth'} disabled={closing} pendingLabel="در حال بررسی…">{mode==='login'?'ورود به حساب':'ساخت حساب'}</ActionButton></div>
        </form>}
        {mode==='track'&&<>
          {saved.length>0&&<div className="account-saved"><span aria-hidden="true">رسیدهای این دستگاه</span><Select label="رسیدهای این دستگاه" disabled={closing} value={savedReceipt} placeholder="انتخاب رسید ذخیره‌شده" options={saved.map(r=>({value:r.id,label:r.id}))} onValueChange={value=>{clearTracking();setSavedReceipt(value);const receipt=saved.find(r=>r.id===value);if(receipt){setId(receipt.id);setToken(receipt.token||'')}}}/>
            <details><summary>حذف رسیدها از این دستگاه</summary><p>کلید این سفارش‌ها از مرورگر پاک می‌شود؛ اگر لازم است، ابتدا آن‌ها را یادداشت کنید.</p><button type="button" disabled={closing} onClick={forgetReceipts}>حذف رسیدها</button></details>
          </div>}
          {forgotten&&<p className="account-forgotten" role="status">رسیدهای این دستگاه حذف شدند.</p>}
          <form onSubmit={track}><div className="form-grid"><label>شماره سفارش<input disabled={closing} required value={id} maxLength={80} onChange={e=>{clearTracking();setSavedReceipt('');setId(e.target.value)}} dir="ltr" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="AK-…"/></label><label>کلید پیگیری<input disabled={closing} required={!user} value={token} maxLength={256} onChange={e=>{clearTracking();setSavedReceipt('');setToken(e.target.value)}} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={user?`${formId}-token-hint`:undefined}/></label>{user&&<p className="account-hint" id={`${formId}-token-hint`}>برای سفارش‌های همین حساب لازم نیست.</p>}</div>
            <div className="modal-actions"><ActionButton pending={busy==='track'} disabled={closing} done={Boolean(tracked)&&!error} pendingLabel="در حال دریافت…" doneLabel="سفارش پیدا شد">نمایش سفارش</ActionButton>{busy==='track'&&<button type="button" className="account-cancel" onClick={()=>{clearTracking();viewHeading.current?.focus()}}>لغو دریافت</button>}</div>
          </form>
          {tracked&&<div className="account-tracked"><AccountOrderCard ref={trackedTarget} order={tracked} expanded/></div>}
        </>}
        {user&&mode==='orders'&&<section aria-label="سفارش‌های حساب" aria-busy={ordersLoading}>
          {ordersLoading?<LoadingCar label="در حال دریافت سفارش‌ها…"/>:ordersError?<div className="account-error" role="alert"><p>{ordersError}</p><button type="button" onClick={retryOrders}>دریافت دوباره سفارش‌ها</button></div>:orders.length?<div className="account-orders">{orders.map(order=><AccountOrderCard key={order.id} ref={order.id===firstNew?newOrder:undefined} order={order}/>)}</div>:<div className="account-empty"><h4>هنوز سفارشی با این حساب ثبت نشده است.</h4><button type="button" onClick={requestClose}>دیدن کالاهای فروشگاه</button></div>}
          {hasMore&&<div className="modal-actions"><ActionButton type="button" onClick={moreOrders} pending={busy==='more'} disabled={closing} pendingLabel="در حال دریافت…">سفارش‌های بیشتر</ActionButton></div>}
        </section>}
      </div>
      {error&&<div ref={errorTarget} tabIndex={-1} className="account-error" role="alert">{error}</div>}
    </div>
  </Modal>
}
