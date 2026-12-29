import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type RefObject } from 'react'
import { api, json, ApiError } from './api'
import { Modal } from './Modal'
import { LoadingCar } from './LoadingCar'
import { ActionButton, useActionFeedback } from './ActionButton'
import { formatPrice, Icon } from './ui'
import type { CartItem, Customer, Order, User, Product } from './types'
import { statusLabels } from './types'
import { customerIssue, phoneIssue, plainCustomer, plainText, postalIssue } from './customer-validation'
import { orderDate, receiptText, saveReceipt, shippingText } from './receipts'
import { sanitizeCart } from './storage'
import { Mixed } from './Mixed'
import { ProductImage } from './ProductImage'
import { CartNumber } from './cart-motion'
import { useCheckoutMotion } from './checkout-motion'
import './checkout.css'

type Quote = {subtotal: number; shipping: number; total: number; items: {productId: number; name: string; price: number; quantity: number; lineTotal: number}[]}
type Receipt = {order: Order; receiptToken?: string}
// The body is kept exactly as it was sent, so a retry is the same request. Requests stored by earlier versions have no body.ownerId.
type Submission = {body:{items:CartItem[];customer:Customer;note:string;idempotencyKey:string;expectedTotal:number;ownerId?:number|null};quote:Quote;ownerId:number|null}
const pendingStorageKey='autokala.pending-order.v1'
function restoredSubmission():Submission|null{
  try{
    const stored=sessionStorage.getItem(pendingStorageKey)
    if(!stored)return null
    if(stored.length>100000)throw new Error('Oversized request')
    const value=JSON.parse(stored)
    const body=value?.body,quote=value?.quote,customer=body?.customer
    const text=(entry:unknown,min:number,max:number)=>typeof entry==='string'&&entry.trim().length>=min&&entry.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(entry)
    const money=(entry:unknown)=>Number.isSafeInteger(entry)&&Number(entry)>=0
    if(!body||!quote||!customer||!Array.isArray(body.items)||!body.items.length||body.items.length>50||JSON.stringify(sanitizeCart(body.items))!==JSON.stringify(body.items))throw new Error('Invalid basket')
    if(!text(customer.name,2,120)||!text(customer.email,5,254)||!text(customer.phone,10,30)||phoneIssue(customer.phone)||!text(customer.address,10,1000)||!text(customer.postalCode,10,10)||postalIssue(customer.postalCode))throw new Error('Invalid customer')
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)||!text(body.note,0,500)||!text(body.idempotencyKey,16,128)||!/^[a-zA-Z0-9_-]+$/.test(body.idempotencyKey)||!money(body.expectedTotal)||body.expectedTotal<1)throw new Error('Invalid request')
    if(value.ownerId!==null&&(!Number.isSafeInteger(value.ownerId)||value.ownerId<1))throw new Error('Invalid owner')
    if(!money(quote.subtotal)||!money(quote.shipping)||!money(quote.total)||quote.total!==body.expectedTotal||quote.subtotal+quote.shipping!==quote.total||!Array.isArray(quote.items)||quote.items.length!==body.items.length)throw new Error('Invalid quote')
    if(quote.items.some((item:Quote['items'][number])=>!item||!text(item.name,1,1000)||!money(item.price)||!money(item.lineTotal)||item.lineTotal!==item.price*item.quantity||!body.items.some((entry:CartItem)=>entry.productId===item.productId&&entry.quantity===item.quantity))||new Set(quote.items.map((item:Quote['items'][number])=>item.productId)).size!==quote.items.length||quote.items.reduce((sum:number,item:Quote['items'][number])=>sum+item.lineTotal,0)!==quote.subtotal)throw new Error('Invalid quote items')
    return value as Submission
  }catch{try{sessionStorage.removeItem(pendingStorageKey)}catch{/* This visit can still recover its in-memory request. */}return null}
}
let pendingSubmission:Submission|null=restoredSubmission()
export function hasPendingOrder(){return Boolean(pendingSubmission||restoredSubmission())}
const warnPendingSubmission=(event:BeforeUnloadEvent)=>{if(pendingSubmission){event.preventDefault();event.returnValue=''}}
function rememberSubmission(value:Submission|null){
  pendingSubmission=value
  let saved=false
  try{if(value){sessionStorage.setItem(pendingStorageKey,JSON.stringify(value));saved=true}else sessionStorage.removeItem(pendingStorageKey)}catch{/* A blocked session store falls back to the current visit. */}
  if(value&&!saved)window.addEventListener('beforeunload',warnPendingSubmission)
  else window.removeEventListener('beforeunload',warnPendingSubmission)
  return saved
}
// Details typed into checkout survive closing it, in memory only, and are shown to nobody but the owner who typed them.
type Draft = {ownerId:number|null;customer:Customer;note:string}
let draft:Draft|null=null
const emptyDraft=(user:User|null):Draft=>({ownerId:user?.id??null,customer:{name:user?.name||'',email:user?.email||'',phone:'',address:'',postalCode:''},note:''})

function headline(status:string){
  if(status==='pending_payment')return 'سفارش ثبت شد. پرداخت هنوز انجام نشده است.'
  if(status==='cancelled')return 'این سفارش ثبت شده بود، اما لغو شده است.'
  return `سفارش شما ثبت شده است. وضعیت: ${statusLabels[status]||status}.`
}
function OrderReceipt({receipt:{order,receiptToken},owned,demo}:{receipt:Receipt;owned:boolean;demo:boolean}) {
  const codes=useRef<HTMLDListElement>(null)
  const copied=useActionFeedback()
  const [problem,setProblem]=useState('')
  const copy=async()=>{
    copied.clear();setProblem('')
    try{
      await navigator.clipboard.writeText(`شماره سفارش: ${order.id}${receiptToken?`\nکلید پیگیری: ${receiptToken}`:''}`)
      if(codes.current)copied.complete()
    }catch{
      if(!codes.current)return
      window.getSelection()?.selectAllChildren(codes.current)
      setProblem('کپی نشد. متن انتخاب‌شده را خودتان کپی کنید.')
    }
  }
  const save=()=>{
    setProblem('')
    try{
      // Without the mark, some editors read the Persian text in another encoding.
      const url=URL.createObjectURL(new Blob(['\ufeff',receiptText(order,receiptToken,demo)],{type:'text/plain;charset=utf-8'}))
      const link=document.createElement('a');link.href=url;link.download=`receipt-${order.id}.txt`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
    }catch{setProblem('رسید ذخیره نشد. شماره و کلید را یادداشت کنید.')}
  }
  return <div className="checkout-receipt">
    <div className="success-note" role="status" tabIndex={-1}><span className="success-symbol" aria-hidden="true"><Icon name={order.status==='cancelled'?'x':'check'}/></span>{headline(order.status)}</div>
    <section className="receipt-key" aria-label="شماره و کلید سفارش">
      <dl ref={codes}><div><dt>شماره سفارش</dt><dd><code dir="ltr">{order.id}</code></dd></div>{receiptToken&&<div><dt>کلید پیگیری</dt><dd><code dir="ltr">{receiptToken}</code></dd></div>}</dl>
      <p>{owned?'این سفارش در «سفارش‌های من» هم دیده می‌شود.':'برای پیگیری به این شماره و کلید نیاز دارید؛ کلید را به کسی ندهید.'}</p>
      <div className="receipt-actions"><button type="button" onClick={save}>ذخیره رسید</button><ActionButton type="button" done={copied.done} pendingLabel="" doneLabel="کپی شد" onClick={copy}>{receiptToken?'کپی شماره و کلید':'کپی شماره سفارش'}</ActionButton></div>
      {problem&&<p className="form-error" role="alert">{problem}</p>}
    </section>
    <dl className="order-receipt" aria-label="جزئیات سفارش">
      <div><dt>وضعیت</dt><dd>{statusLabels[order.status]||order.status}</dd></div>
      <div><dt>زمان ثبت</dt><dd>{orderDate(order.createdAt)}</dd></div>
      {order.status==='pending_payment'&&order.expiresAt&&<div><dt>مهلت پرداخت</dt><dd>{orderDate(order.expiresAt)}</dd></div>}
      {order.items.map(item=><div key={item.productId}><dt><Mixed text={item.name}/> <small>{formatPrice(item.quantity)} عدد</small></dt><dd>{formatPrice(item.lineTotal)} تومان</dd></div>)}
      <div><dt>هزینه ارسال</dt><dd>{shippingText(order.shipping)}</dd></div>
      <div className="order-receipt-total"><dt>جمع سفارش</dt><dd>{formatPrice(order.total)} تومان</dd></div>
    </dl>
    {demo&&<p className="muted-note">این سفارش آزمایشی است.</p>}
  </div>
}

type CheckoutProps={products?:Product[];items:CartItem[];user:User|null;onClose:()=>void;onComplete:(items:CartItem[])=>void;onConflict?:()=>void;onCart?:()=>void;onAccount?:()=>void;demo?:boolean;returnFocusRef?:RefObject<HTMLElement|null>}
const fieldOrder:(keyof Customer)[]=['name','phone','email','postalCode','address']
export function CheckoutDialog({items,user,onClose,onComplete,onConflict,onCart,onAccount,products=[],demo=true,returnFocusRef}:CheckoutProps) {
  const ownerId=user?.id??null
  const [pending,setPending]=useState<Submission|null>(()=>pendingSubmission||restoredSubmission())
  const [details,setDetails]=useState<Draft>(()=>draft&&draft.ownerId===ownerId?draft:emptyDraft(user))
  const [storageLimited,setStorageLimited]=useState(false)
  const [latestQuote,setQuote]=useState<Quote|null>(null)
  const [error,setError]=useState<{text:string;inCart:boolean}|null>(null)
  const [joined,setJoined]=useState(false)
  const [busy,setBusy]=useState(false)
  const [receipt,setReceipt]=useState<(Receipt&{owned:boolean})|null>(null)
  const [noteOpen,setNoteOpen]=useState(Boolean(pending?pending.body.note:details.note))
  const [quoteAttempt,setQuoteAttempt]=useState(0)
  const [fieldErrors,setFieldErrors]=useState<Partial<Customer>>({})
  const surface=useRef<HTMLDivElement>(null)
  const errorTarget=useRef<HTMLParagraphElement>(null)
  const sessionNotice=useRef<HTMLDivElement>(null)
  const summary=useRef<HTMLHeadingElement>(null)
  const key=useRef(crypto.randomUUID())
  const completed=useRef(false)
  const submitting=useRef(false)
  const formId=useId()
  const {closing,requestClose}=useCheckoutMotion(surface,Boolean(receipt),busy,onClose)
  const locked=busy||closing
  const uncertain=Boolean(pending)
  // An unresolved order of somebody else shows none of their details.
  const foreign=Boolean(pending&&pending.ownerId!==ownerId)
  const quote=pending?pending.quote:latestQuote
  // The account these details belong to is no longer signed in. The buyer decides whose order this becomes.
  const signedOut=!pending&&!receipt&&ownerId===null&&details.ownerId!==null
  const {customer,note}=pending?pending.body:details
  // Focus the alert in the same render that shows it. A later effect could steal focus on discard.
  useLayoutEffect(()=>{if(error)errorTarget.current?.focus()},[error])
  const restoreAfterDiscard = useRef(false)
  useLayoutEffect(()=>{
    if (pending || !restoreAfterDiscard.current) return
    restoreAfterDiscard.current = false
    surface.current?.focus({preventScroll:true})
  },[pending])
  // The form that held the focus is gone once the order turns out to be somebody else's.
  useEffect(()=>{if(foreign&&!surface.current?.contains(document.activeElement))surface.current?.focus()},[foreign])
  useEffect(()=>{if(pending)setStorageLimited(!rememberSubmission(pending))},[])
  useEffect(()=>{if(!completed.current)draft=details},[details])
  useLayoutEffect(()=>{
    setJoined(false)
    if(ownerId===null||details.ownerId===ownerId)return
    // Signing in, perhaps in another tab, makes a guest's order belong to that account. The buyer is told before submitting.
    if(details.ownerId===null){setDetails({...details,ownerId});setJoined(true);setError(null)}
    else{setDetails(emptyDraft(user));setFieldErrors({})}
  },[ownerId])
  useEffect(()=>{
    if(!signedOut)return
    if(quote)setError(null)
    sessionNotice.current?.focus()
  },[signedOut])
  useEffect(()=>{if(joined)sessionNotice.current?.focus()},[joined])
  // On a short screen the dialog itself scrolls.
  useLayoutEffect(()=>{if(receipt&&surface.current)surface.current.scrollTop=0},[receipt])
  const fail=(failure:unknown,quoting=false)=>{
    const refusal=failure instanceof ApiError?failure:null
    setError({text:(failure as Error).message,inCart:refusal?.code==='stock_conflict'||quoting&&refusal?.status===400})
    if(refusal?.code==='stock_conflict'||refusal?.code==='total_changed')onConflict?.()
  }
  useEffect(()=>{
    if(pending)return
    setQuote(null);setError(null)
    if(!items.length)return
    let active=true
    const controller=new AbortController()
    api<Quote>('/quote',{method:'POST',body:json({items}),signal:controller.signal}).then(value=>{if(active)setQuote(value)}).catch(failure=>{if(active)fail(failure,true)})
    return()=>{active=false;controller.abort()}
  },[items,quoteAttempt])
  const submit=async(event:FormEvent)=>{
    event.preventDefault()
    if(locked||submitting.current||completed.current||foreign||!quote)return
    if(signedOut){sessionNotice.current?.focus();return}
    if(!pending){
      const issues=Object.fromEntries(fieldOrder.map(name=>[name,customerIssue[name](customer[name])])) as Customer
      setFieldErrors(issues)
      const first=fieldOrder.find(name=>issues[name])
      if(first){document.getElementById(`${formId}-${first}`)?.focus();return}
    }
    submitting.current=true
    const attempt=pending||{body:{items:items.map(item=>({...item})),customer:plainCustomer(customer),note:plainText(note),idempotencyKey:key.current,expectedTotal:quote.total,ownerId},quote,ownerId}
    setStorageLimited(!rememberSubmission(attempt))
    setBusy(true);setError(null)
    try{
      const result=await api<Receipt>('/orders',{method:'POST',body:json(attempt.body)})
      completed.current=true;draft=null;rememberSubmission(null);setPending(null);setReceipt({...result,owned:attempt.ownerId!==null})
      // An account already lists its orders; a key left on the device would outlive the session.
      if(attempt.ownerId===null&&result.receiptToken)saveReceipt({id:result.order.id,token:result.receiptToken})
      if(result.order.status!=='cancelled')onComplete(attempt.body.items)
    }catch(failure){
      const {status,code}=failure instanceof ApiError?failure:{status:0,code:undefined}
      // The server looks for an earlier order under this key before it checks stock and price, so these answers mean none exists.
      const conflict=code==='stock_conflict'||code==='total_changed'
      // A closed shop answers before it looks, so after an uncertain attempt that proves nothing.
      const refused=[400,404,413,422].includes(status)||(pending?conflict:code==='checkout_closed'||[401,403,409,429].includes(status))
      if(refused){
        rememberSubmission(null);key.current=crypto.randomUUID()
        if(pending){setPending(null);setDetails({ownerId,customer,note})}
        if(pending||status===409&&code!=='owner_mismatch')setQuote(null)
      }else setPending(attempt)
      if(code==='owner_mismatch')window.dispatchEvent(new Event('haman:session-expired'))
      fail(failure)
    }finally{submitting.current=false;setBusy(false)}
  }
  const discard=()=>{
    rememberSubmission(null);key.current=crypto.randomUUID();setPending(null);setError(null)
    setDetails(foreign?emptyDraft(user):{ownerId,customer,note})
    if(!items.length){requestClose();return}
    // The basket was not compared with other tabs while this request was unresolved; a new catalog does that.
    onConflict?.()
    restoreAfterDiscard.current=true
    setQuoteAttempt(value=>value+1)
  }
  const continueAsGuest=()=>{setDetails(current=>({...current,ownerId:null}));surface.current?.focus()}
  const requote=()=>{summary.current?.focus();setQuoteAttempt(value=>value+1)}
  const field=(name:keyof Customer,label:string)=>({
    id:`${formId}-${name}`,'aria-label':label,required:true,disabled:locked||uncertain,value:customer[name],
    'aria-invalid':!uncertain&&Boolean(fieldErrors[name])||undefined,'aria-describedby':!uncertain&&fieldErrors[name]?`${formId}-${name}-error`:undefined,
    onChange:(event:{target:{value:string}})=>{const value=event.target.value;setDetails(current=>({...current,customer:{...current.customer,[name]:value}}));setFieldErrors(current=>current[name]?{...current,[name]:customerIssue[name](value)}:current)},
    onBlur:()=>{if(customer[name].trim())setFieldErrors(current=>({...current,[name]:customerIssue[name](customer[name])}))},
  })
  const issue=(name:keyof Customer)=>!uncertain&&fieldErrors[name]&&<span className="form-error" id={`${formId}-${name}-error`}>{fieldErrors[name]}</span>
  const abandon=pending&&<details className="checkout-discard"><summary>کنار گذاشتن این درخواست</summary><p>{pending.ownerId===null?'شاید این سفارش ثبت شده باشد و رسید آن به دست شما نرسد. اگر شماره و کلید آن را دارید، ابتدا «پیگیری سفارش» را ببینید.':'شاید این سفارش ثبت شده باشد. ابتدا «سفارش‌های من» را در همان حساب ببینید تا سفارش تکراری ندهید.'}</p><button type="button" disabled={locked} onClick={discard}>کنار گذاشتن درخواست</button></details>
  const alert=error&&<p ref={errorTarget} tabIndex={-1} className="form-error checkout-error" role="alert">{error.text}{!uncertain&&(error.inCart&&onCart||!quote&&items.length>0)&&<span className="checkout-error-actions">{error.inCart&&onCart&&<button type="button" disabled={locked} onClick={onCart}>اصلاح سبد خرید</button>}{!quote&&items.length>0&&<button type="button" disabled={locked} onClick={requote}>دریافت دوباره مبلغ</button>}</span>}</p>
  const choice=signedOut&&<div ref={sessionNotice} tabIndex={-1} className="form-error checkout-error" role="alert">نشست شما پایان یافت. برای ثبت سفارش در حساب خود دوباره وارد شوید یا بدون حساب ادامه دهید.<span className="checkout-error-actions">{onAccount&&<button type="button" disabled={locked} onClick={onAccount}>ورود به حساب</button>}<button type="button" disabled={locked} onClick={continueAsGuest}>ادامه بدون حساب</button></span></div>
  const account=joined&&!pending&&user&&<div ref={sessionNotice} tabIndex={-1} className="demo-note" role="alert">با حساب <bdi>{user.email}</bdi> وارد شده‌اید. این سفارش در همین حساب ثبت می‌شود.</div>
  const back=<button type="button" disabled={locked} onClick={requestClose}>بازگشت</button>
  return <Modal className="checkout-dialog checkout-premium" surfaceRef={surface} returnFocusRef={returnFocusRef} title={receipt?'رسید سفارش':'تکمیل سفارش'} closeDisabled={locked} onClose={requestClose} footer={<div className="checkout-footer">
    {!receipt&&!foreign&&<div className="checkout-footer-total"><span>جمع سفارش</span><strong>{quote?<><CartNumber value={quote.total}/> <small>تومان</small></>:<span>{error||!items.length?'تأیید نشده':'در حال بررسی…'}</span>}</strong></div>}
    <div className="modal-actions">{receipt?<button type="button" onClick={requestClose}>بستن رسید</button>:foreign?<>{back}{onAccount&&<ActionButton type="button" disabled={locked} onClick={onAccount}>{user?'باز کردن حساب':'ورود به حساب'}</ActionButton>}</>:<>{back}<ActionButton form={formId} type="submit" pending={busy} pendingLabel={uncertain?'در حال دریافت…':'در حال ثبت…'} disabled={closing||!quote}>{uncertain?'دریافت نتیجه سفارش قبلی':'ثبت سفارش در انتظار پرداخت'}</ActionButton></>}</div>
  </div>}>
    {receipt?<OrderReceipt receipt={receipt} owned={receipt.owned} demo={demo}/>:foreign?<div className="checkout-form checkout-foreign">
      <p className="demo-note" role="status">{pending!.ownerId===null?'نتیجه سفارشی که بدون حساب داده شده مشخص نیست. برای دریافت آن از حساب خارج شوید.':'نتیجه سفارشی که با حساب دیگری داده شده مشخص نیست. برای دریافت آن با همان حساب وارد شوید.'}</p>
      {abandon}
    </div>:<form id={formId} className="checkout-form" noValidate onSubmit={submit}>
      <ol className="checkout-steps" aria-label="مسیر سفارش"><li className="is-done"><span><Icon name="check" size={14}/></span>سبد خرید</li><li aria-current="step"><span>۲</span>مشخصات و ثبت</li><li><span>۳</span>رسید سفارش</li></ol>
      {demo&&<p className="demo-note">فروشگاه آزمایشی است؛ وجهی دریافت نمی‌شود و قیمت، موجودی و سازگاری کالاها نمونه‌اند.</p>}
      {uncertain&&<div className="checkout-pending"><p role="status">نتیجه درخواست قبلی مشخص نیست. با دریافت نتیجه، همان درخواست بررسی می‌شود و سفارش تکراری ثبت نمی‌شود.{storageLimited&&' ذخیره موقت مرورگر در دسترس نیست؛ تا دریافت نتیجه، صفحه را دوباره بارگذاری نکنید و نبندید.'}</p>{abandon}</div>}
      <div className="checkout-layout"><div className="checkout-details">
      <section className="checkout-section" aria-labelledby={`${formId}-recipient`}>
      <div className="checkout-section-head"><span><Icon name="user"/></span><h3 id={`${formId}-recipient`}>اطلاعات گیرنده</h3></div>
      <div className="form-grid">
        <label>نام و نام خانوادگی<input {...field('name','نام و نام خانوادگی')} autoComplete="name" maxLength={120}/>{issue('name')}</label>
        <label>موبایل گیرنده<input {...field('phone','موبایل گیرنده')} type="tel" dir="ltr" autoComplete="tel" inputMode="tel" maxLength={30} placeholder="۰۹۱۲۳۴۵۶۷۸۹"/>{issue('phone')}</label>
        <label>ایمیل<input {...field('email','ایمیل')} type="email" dir="ltr" autoComplete="email" maxLength={254} placeholder="name@example.com"/>{issue('email')}</label>
        <label>کد پستی<input {...field('postalCode','کد پستی')} dir="ltr" autoComplete="postal-code" inputMode="numeric" maxLength={30} placeholder="۱۲۳۴۵۶۷۸۹۱"/>{issue('postalCode')}</label>
      </div>
      </section><section className="checkout-section" aria-labelledby={`${formId}-delivery`}>
      <div className="checkout-section-head"><span><Icon name="truck"/></span><h3 id={`${formId}-delivery`}>نشانی تحویل</h3></div>
      <label className="description-field">نشانی کامل<textarea {...field('address','نشانی کامل')} autoComplete="street-address" maxLength={1000} placeholder="استان، شهر، خیابان، کوچه، پلاک و واحد"/>{issue('address')}</label>
      <button type="button" className="checkout-note-toggle" aria-expanded={noteOpen} aria-controls={`${formId}-note`} onClick={()=>setNoteOpen(value=>!value)}><Icon name={noteOpen?'minus':'plus'} size={17}/> افزودن یادداشت سفارش <small>اختیاری</small></button>
      <div id={`${formId}-note`} hidden={!noteOpen} className="checkout-note-panel"><label className="description-field">یادداشت سفارش، اختیاری<textarea disabled={locked||uncertain} maxLength={500} value={note} onChange={event=>{const value=event.target.value;setDetails(current=>({...current,note:value}))}} placeholder="زمان مناسب هماهنگی یا نکته لازم درباره تحویل"/></label>
      </div></section></div>
      <aside className="checkout-summary" aria-label="خلاصه سفارش" aria-busy={!quote&&!error&&items.length>0}>
        <div className="checkout-summary-head"><h3 ref={summary} tabIndex={-1}>سفارش شما</h3>{quote&&<span>{formatPrice(quote.items.reduce((sum,item)=>sum+item.quantity,0))} عدد</span>}</div>
        {!quote&&!error&&items.length>0&&<LoadingCar label="در حال دریافت مبلغ سفارش…"/>}
        {!quote&&!items.length?<p className="checkout-summary-wait">سبد خرید خالی است.</p>:!quote&&error&&<p className="checkout-summary-wait">مبلغ سفارش هنوز تأیید نشده است.</p>}
        {quote&&<><ul className="checkout-products">{quote.items.map(item=>{const product=products.find(value=>value.id===item.productId);return <li key={item.productId}><div className="checkout-product-image" aria-hidden="true">{product?<ProductImage product={product}/>:<Icon name="box" size={25}/>}<b>{formatPrice(item.quantity)}</b></div><div><h4><Mixed text={item.name}/></h4><span>{formatPrice(item.quantity)} عدد · هر عدد {formatPrice(item.price)} تومان</span><strong>{formatPrice(item.lineTotal)} <small>تومان</small></strong></div></li>})}</ul>
        <dl className="checkout-totals"><div><dt>جمع کالاها</dt><dd>{formatPrice(quote.subtotal)} <small>تومان</small></dd></div><div><dt>هزینه ارسال</dt><dd>{shippingText(quote.shipping)}</dd></div><div className="checkout-grand-total"><dt>جمع سفارش</dt><dd><CartNumber value={quote.total}/> <small>تومان</small></dd></div></dl></>}
        <p className="checkout-summary-note">مبلغ و موجودی هنگام ثبت دوباره بررسی می‌شوند.</p>
      </aside></div>
      {choice}{account}{alert}
      <p className="muted-note checkout-policy">سفارش پرداخت‌نشده پس از ۲۴ ساعت لغو می‌شود.{!demo&&' در این مرحله وجهی دریافت نمی‌شود.'}</p>
    </form>}
  </Modal>
}
