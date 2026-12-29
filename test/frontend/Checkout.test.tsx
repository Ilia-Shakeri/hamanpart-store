import { beforeEach,it,expect,vi } from 'vitest'
import { render,screen,fireEvent,waitFor,within } from '@testing-library/react'
import type { ComponentProps } from 'react'

vi.mock('../../src/dialog-history',()=>({holdHistory:()=>()=>{}}))
vi.mock('../../src/api',async importOriginal=>({...await importOriginal<typeof import('../../src/api')>(),api:vi.fn()}))
// Checkout keeps an unresolved order and a typed draft in module memory, so every test loads its own copy.
let CheckoutDialog:typeof import('../../src/CommerceDialogs').CheckoutDialog
let hasPendingOrder:typeof import('../../src/CommerceDialogs').hasPendingOrder
let ApiError:typeof import('../../src/api').ApiError
const mocked=vi.fn<typeof import('../../src/api').api>()
const items=[{productId:1,quantity:2}]
const quote={subtotal:200,shipping:10,total:210,items:[{productId:1,name:'کالای نمونه',price:100,quantity:2,lineTotal:200}]}
const order={id:'AK-ABCDEF0123456789',customer:{name:'کاربر نمونه',email:'buyer@example.test',phone:'09123456789',address:'نشانی ساختگی برای آزمون، پلاک ۱۲',postalCode:'1234567890'},items:quote.items,subtotal:200,shipping:10,total:210,status:'pending_payment',createdAt:new Date().toISOString()}
beforeEach(async()=>{
  vi.resetModules();mocked.mockReset()
  const network=await import('../../src/api');ApiError=network.ApiError;vi.mocked(network.api).mockImplementation(mocked as never)
  ;({CheckoutDialog,hasPendingOrder}=await import('../../src/CommerceDialogs'))
})
async function fill(){await waitFor(()=>expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(false));for(const [name,value] of [['نام و نام خانوادگی','کاربر نمونه'],['موبایل گیرنده','09123456789'],['ایمیل','buyer@example.test'],['کد پستی','1234567890'],['نشانی کامل','نشانی ساختگی برای آزمون، پلاک ۱۲']])fireEvent.change(screen.getByLabelText(name,{exact:true}),{target:{value}})}
function submit(){fireEvent.submit((screen.getByRole('button',{name:/ثبت سفارش در انتظار پرداخت|دریافت نتیجه سفارش قبلی/}) as HTMLButtonElement).form!)}

it('keeps submit linked to the form and blocks duplicate submission while the real request is pending',async()=>{
  let finish:(value:unknown)=>void=()=>{}
  mocked.mockImplementation(async path=>{if(path==='/quote')return quote;if(path==='/orders')return new Promise(resolve=>{finish=resolve});return {} as never})
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill()
  const button=screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement
  expect(button.closest('form')).toBeNull();expect(button.form).toBeTruthy()
  const form=button.form!
  fireEvent.submit(form);fireEvent.submit(form)
  expect((screen.getByRole('button',{name:'در حال ثبت…'}) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.queryByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')).toBeNull()
  expect(mocked.mock.calls.filter(([path])=>path==='/orders')).toHaveLength(1)
  finish({order,receiptToken:'b'.repeat(43)})
  await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
})

it('invalidates a stale total after conflict and requires a fresh quote before retry',async()=>{
  let quotes=0,orders=0
  mocked.mockImplementation(async path=>{if(path==='/quote')return ++quotes===1?quote:{...quote,total:230,shipping:30};if(path==='/orders'){orders++;throw new ApiError('قیمت یا هزینه ارسال تغییر کرده',409)}return {} as never})
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill();submit();await screen.findByRole('alert')
  expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(true)
  expect(orders).toBe(1)
  const first=JSON.parse(mocked.mock.calls.find(([path])=>path==='/orders')![1]!.body as string);expect(first.expectedTotal).toBe(210)
  fireEvent.click(screen.getByRole('button',{name:'دریافت دوباره مبلغ'}));await waitFor(()=>expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(false));expect(quotes).toBe(2)
})
it('reuses the idempotency key after a network/server failure and persists a successful receipt once',async()=>{
  let attempts=0
  mocked.mockImplementation(async path=>{if(path==='/quote')return quote;if(path==='/orders'){if(++attempts===1)throw new ApiError('دوباره تلاش کنید',503);return {order,receiptToken:'a'.repeat(43)}}return {} as never})
  const completed=vi.fn();render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={completed}/>);await fill();submit();await screen.findByRole('alert');submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const bodies=mocked.mock.calls.filter(([path])=>path==='/orders').map(([,options])=>JSON.parse(options!.body as string));expect(bodies).toHaveLength(2);expect(bodies[0].idempotencyKey).toBe(bodies[1].idempotencyKey);expect(completed).toHaveBeenCalledOnce();expect(JSON.parse(localStorage.getItem('autokala.receipts.v1')!)[0].id).toBe(order.id)
})
it('disables submit while changed basket items wait for a new quote',async()=>{
  let nextQuote!:(value:unknown)=>void
  let calls=0
  mocked.mockImplementation(async path=>path==='/quote'?(++calls===1?quote:new Promise(resolve=>{nextQuote=resolve})):{} as never)
  const props={user:null,onClose:()=>{},onComplete:()=>{}}
  const {rerender}=render(<CheckoutDialog {...props} items={items}/>);await fill()
  rerender(<CheckoutDialog {...props} items={[{productId:1,quantity:3}]}/>)
  expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(true)
  await waitFor(()=>expect(calls).toBe(2))
  nextQuote({...quote,total:310,subtotal:300})
  await waitFor(()=>expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(false))
})
it('shows field errors before sending malformed phone or postal details',async()=>{
  mocked.mockResolvedValue(quote as never)
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill()
  fireEvent.change(screen.getByLabelText('موبایل گیرنده',{exact:true}),{target:{value:'123'}})
  fireEvent.blur(screen.getByLabelText('موبایل گیرنده',{exact:true}))
  fireEvent.change(screen.getByLabelText('کد پستی',{exact:true}),{target:{value:'۰۰۰۰۰۰۰۰۰۰'}})
  fireEvent.blur(screen.getByLabelText('کد پستی',{exact:true}))
  expect(screen.getByText('شماره موبایل باید ۱۱ رقم باشد و با ۰۹ شروع شود.')).toBeTruthy()
  expect(screen.getByText('این کد پستی معتبر نیست.')).toBeTruthy()
  submit()
  expect(mocked.mock.calls.filter(([path])=>path==='/orders')).toHaveLength(0)
})
it('recovers a lost response using the frozen request even after closing and changing the basket',async()=>{
  let attempts=0
  mocked.mockImplementation(async path=>{if(path==='/quote')return quote;if(path==='/orders'){if(++attempts===1)throw new Error('پاسخ سفارش نرسید');return {order,receiptToken:'c'.repeat(43)}}return {} as never})
  const completed=vi.fn()
  const props={user:null,onClose:()=>{},onComplete:completed}
  const first=render(<CheckoutDialog {...props} items={items}/>);await fill()
  fireEvent.change(screen.getByLabelText('یادداشت سفارش، اختیاری'),{target:{value:'یادداشت اول'}})
  submit();await screen.findByRole('alert')
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).disabled).toBe(true)
  expect((screen.getByLabelText('یادداشت سفارش، اختیاری') as HTMLTextAreaElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('نشانی کامل'),{target:{value:'ویرایش پس از پاسخ نامشخص'}})
  const warning=new Event('beforeunload',{cancelable:true})
  window.dispatchEvent(warning)
  expect(warning.defaultPrevented).toBe(false)
  expect(sessionStorage.getItem('autokala.pending-order.v1')).toBeTruthy()
  first.unmount()
  const closedWarning=new Event('beforeunload',{cancelable:true})
  window.dispatchEvent(closedWarning)
  expect(closedWarning.defaultPrevented).toBe(false)
  render(<CheckoutDialog {...props} items={[{productId:2,quantity:7}]}/>)
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).value).toBe(order.customer.address)
  expect(screen.getByText(/نتیجه درخواست قبلی مشخص نیست/)).toBeTruthy()
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const bodies=mocked.mock.calls.filter(([path])=>path==='/orders').map(([,options])=>JSON.parse(options!.body as string))
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toEqual(bodies[0])
  expect(bodies[1].items).toEqual(items)
  expect(bodies[1].note).toBe('یادداشت اول')
  expect(completed).toHaveBeenCalledWith(items)
  expect(sessionStorage.getItem('autokala.pending-order.v1')).toBeNull()
  const settled=new Event('beforeunload',{cancelable:true})
  window.dispatchEvent(settled)
  expect(settled.defaultPrevented).toBe(false)
})
it('restores a validated pending request from session storage and clears it after recovery',async()=>{
  const body={items,customer:order.customer,note:'خط اول\nخط دوم',idempotencyKey:'pending-order-key-12345678',expectedTotal:quote.total}
  sessionStorage.setItem('autokala.pending-order.v1',JSON.stringify({body,quote,ownerId:null}))
  mocked.mockResolvedValue({order,receiptToken:'e'.repeat(43)} as never)
  render(<CheckoutDialog items={[{productId:2,quantity:4}]} user={null} onClose={()=>{}} onComplete={()=>{}}/>)
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).value).toBe(order.customer.address)
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).disabled).toBe(true)
  expect(mocked.mock.calls.filter(([path])=>path==='/quote')).toHaveLength(0)
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  expect(JSON.parse(mocked.mock.calls[0][1]!.body as string)).toEqual(body)
  expect(sessionStorage.getItem('autokala.pending-order.v1')).toBeNull()
})
it('rejects corrupt pending storage instead of restoring an unsafe basket',async()=>{
  sessionStorage.setItem('autokala.pending-order.v1',JSON.stringify({body:{items:[{productId:1,quantity:100}],customer:order.customer,note:'',idempotencyKey:'pending-order-key-12345678',expectedTotal:quote.total},quote,ownerId:null}))
  mocked.mockResolvedValue(quote as never)
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill()
  expect(sessionStorage.getItem('autokala.pending-order.v1')).toBeNull()
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).disabled).toBe(false)
})
it('warns before reload when session storage is blocked and still recovers within the visit',async()=>{
  const setItem=Storage.prototype.setItem
  vi.spyOn(Storage.prototype,'setItem').mockImplementation(function(this:Storage,key:string,value:string){if(this===sessionStorage)throw new Error('Storage blocked');setItem.call(this,key,value)})
  let attempts=0
  mocked.mockImplementation(async path=>{if(path==='/quote')return quote;if(path==='/orders'){if(++attempts===1)throw new Error('پاسخ نرسید');return {order,receiptToken:'f'.repeat(43)}}return {} as never})
  const props={items,user:null,onClose:()=>{},onComplete:()=>{}}
  const first=render(<CheckoutDialog {...props}/>);await fill();submit();await screen.findByRole('alert')
  expect(screen.getByText(/ذخیره موقت مرورگر در دسترس نیست/)).toBeTruthy()
  first.unmount()
  const warning=new Event('beforeunload',{cancelable:true});window.dispatchEvent(warning)
  expect(warning.defaultPrevented).toBe(true)
  render(<CheckoutDialog {...props}/>);submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const settled=new Event('beforeunload',{cancelable:true});window.dispatchEvent(settled)
  expect(settled.defaultPrevented).toBe(false)
})

it('shows authoritative quote lines and totals and keeps optional notes across collapse',async()=>{
  mocked.mockResolvedValue(quote as never)
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill()
  const summary=screen.getByRole('complementary',{name:'خلاصه سفارش'})
  expect(within(summary).getByRole('heading',{name:'کالای نمونه'})).toBeTruthy()
  expect(within(summary).getByText('جمع کالاها').nextElementSibling?.textContent).toContain('۲۰۰')
  const toggle=screen.getByRole('button',{name:'افزودن یادداشت سفارش اختیاری'})
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  fireEvent.change(screen.getByLabelText('یادداشت سفارش، اختیاری'),{target:{value:'یادداشت ساختگی'}})
  fireEvent.click(toggle);fireEvent.click(toggle)
  expect((screen.getByLabelText('یادداشت سفارش، اختیاری') as HTMLTextAreaElement).value).toBe('یادداشت ساختگی')
})
it('brings a failed request into focus and focuses the receipt after recovery',async()=>{
  let attempts=0
  mocked.mockImplementation(async path=>{if(path==='/quote')return quote;if(path==='/orders'){if(++attempts===1)throw new Error('خطای ساختگی');return {order}}return {} as never})
  render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>);await fill();submit()
  const alert=await screen.findByRole('alert');expect(document.activeElement).toBe(alert)
  submit();const success=await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  expect(document.activeElement).toBe(success)
})

const pendingKey='autokala.pending-order.v1'
const owner={id:5,name:'مشتری پنجم',email:'five@example.test',role:'customer' as const}
const details=order.customer
const token='a'.repeat(43)
function store(ownerId:number|null){sessionStorage.setItem(pendingKey,JSON.stringify({body:{items,customer:details,note:'یادداشت خصوصی',idempotencyKey:'pending-order-key-12345678',expectedTotal:quote.total},quote,ownerId}))}
function show(props:Partial<ComponentProps<typeof CheckoutDialog>>={}){return render(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}} {...props}/>)}
/** Answers /orders with each entry in turn: an error is thrown, anything else is returned. */
function answers(...list:unknown[]){mocked.mockImplementation(async path=>{if(path==='/quote')return quote as never;const next=list.shift();if(next instanceof Error)throw next;return next as never})}
const sent=()=>mocked.mock.calls.filter(([path])=>path==='/orders').map(([,options])=>JSON.parse(options!.body as string))
const button=(name:string)=>screen.getByRole('button',{name}) as HTMLButtonElement
const value=(name:string)=>(screen.getByLabelText(name) as HTMLInputElement).value
const submitForm=()=>fireEvent.submit(document.querySelector('form')!)

it.each([[409,'stock_conflict'],[409,'total_changed'],[400,undefined],[404,undefined],[413,undefined],[422,undefined]] as const)('ends recovery when the retry is refused for good: %s %s',async(status,code)=>{
  answers(new ApiError('خطای سرور',500),new ApiError('پذیرفته نشد',status,code),{order,receiptToken:token})
  const onConflict=vi.fn();show({onConflict});await fill();submit();await screen.findByText(/نتیجه درخواست قبلی مشخص نیست/)
  submit();await screen.findByText('پذیرفته نشد')
  expect(sessionStorage.getItem(pendingKey)).toBeNull();expect(hasPendingOrder()).toBe(false)
  expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).disabled).toBe(false);expect(value('نشانی کامل')).toBe(details.address)
  expect(onConflict).toHaveBeenCalledTimes(status===409?1:0)
  fireEvent.click(button('دریافت دوباره مبلغ'));await waitFor(()=>expect(button('ثبت سفارش در انتظار پرداخت').disabled).toBe(false))
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const bodies=sent();expect(bodies[1].idempotencyKey).toBe(bodies[0].idempotencyKey);expect(bodies[2].idempotencyKey).not.toBe(bodies[0].idempotencyKey)
})
it.each([[500,undefined],[401,undefined],[403,undefined],[429,undefined],[409,undefined],[409,'idempotency_mismatch'],[409,'owner_mismatch'],[503,'checkout_closed']] as const)('keeps the request when the retry proves nothing: %s %s',async(status,code)=>{
  answers(new Error('پاسخ نرسید'),new ApiError('هنوز مشخص نیست',status,code))
  show();await fill();submit();await screen.findByText('پاسخ نرسید');submit();await screen.findByText('هنوز مشخص نیست')
  expect(sessionStorage.getItem(pendingKey)).toBeTruthy();expect(button('دریافت نتیجه سفارش قبلی')).toBeTruthy()
  expect(screen.getByText('کنار گذاشتن این درخواست')).toBeTruthy()
})
it('treats a closed shop as a final answer to a first attempt but another 503 as an unknown result',async()=>{
  answers(new ApiError('ثبت سفارش فعال نیست',503,'checkout_closed'),new ApiError('شلوغ',503))
  show();await fill();submit();await screen.findByText('ثبت سفارش فعال نیست')
  expect(sessionStorage.getItem(pendingKey)).toBeNull();expect(screen.queryByText(/نتیجه درخواست قبلی مشخص نیست/)).toBeNull()
  submit();await screen.findByText(/نتیجه درخواست قبلی مشخص نیست/);expect(sessionStorage.getItem(pendingKey)).toBeTruthy()
})
it('discards an unresolved order only after explaining the risk and keeps the typed details',async()=>{
  answers(new Error('پاسخ نرسید'),{order,receiptToken:token});const onConflict=vi.fn();show({onConflict});await fill();submit();await screen.findByText(/نتیجه درخواست قبلی مشخص نیست/)
  const discard=button('کنار گذاشتن درخواست'),disclosure=discard.closest('details')!
  expect(disclosure.open).toBe(false);expect(disclosure.textContent).toContain('شاید این سفارش ثبت شده باشد');expect(disclosure.textContent).toContain('پیگیری سفارش')
  fireEvent.click(disclosure.querySelector('summary')!)
  expect(disclosure.open).toBe(true)
  discard.focus()
  fireEvent.click(discard);expect(onConflict).toHaveBeenCalledOnce()
  expect(document.activeElement).toBe(screen.getByRole('dialog'))
  await waitFor(()=>expect(button('ثبت سفارش در انتظار پرداخت').disabled).toBe(false))
  expect(sessionStorage.getItem(pendingKey)).toBeNull();expect(value('نشانی کامل')).toBe(details.address);expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');const bodies=sent();expect(bodies[1].idempotencyKey).not.toBe(bodies[0].idempotencyKey)
})
it('closes after discarding when the basket is empty',()=>{
  store(null);const onClose=vi.fn();show({items:[],onClose});fireEvent.click(button('کنار گذاشتن درخواست'))
  expect(onClose).toHaveBeenCalledOnce();expect(hasPendingOrder()).toBe(false);expect(mocked).not.toHaveBeenCalled()
})
it.each([[5,null,'با همان حساب وارد شوید','ورود به حساب'],[null,owner,'از حساب خارج شوید','باز کردن حساب']] as const)('shows nothing of an unresolved order that belongs to %s',async(ownerId,user,advice,action)=>{
  store(ownerId);mocked.mockResolvedValue(quote as never);const onAccount=vi.fn();show({user,onAccount})
  const everything=()=>document.body.textContent+[...document.querySelectorAll<HTMLInputElement>('input,textarea')].map(input=>input.value).join(' ')
  for(const secret of [details.name,details.phone,details.email,details.address,details.postalCode,'یادداشت خصوصی',quote.items[0].name,'۲۱۰'])expect(everything()).not.toContain(secret)
  expect(screen.getByText(new RegExp(advice))).toBeTruthy()
  fireEvent.click(button(action));expect(onAccount).toHaveBeenCalledOnce()
  fireEvent.click(button('کنار گذاشتن درخواست'));await screen.findByRole('button',{name:'ثبت سفارش در انتظار پرداخت'})
  expect(everything()).not.toContain(details.address);expect(value('نام و نام خانوادگی')).toBe(user?.name??'')
})
it('shows the unresolved order again once its own account signs in',()=>{
  store(5);const view=show();expect(screen.queryByLabelText('نشانی کامل')).toBeNull()
  view.rerender(<CheckoutDialog items={items} user={owner} onClose={()=>{}} onComplete={()=>{}}/>)
  expect(value('نشانی کامل')).toBe(details.address);expect(button('دریافت نتیجه سفارش قبلی').disabled).toBe(false)
})
it('sends the owner it believes in and re-reads the session when the server disagrees',async()=>{
  answers(new ApiError('حساب کاربری تغییر کرده است.',409,'owner_mismatch'),{order});const expired=vi.fn();window.addEventListener('haman:session-expired',expired)
  const view=show({user:owner});await fill();submit();await screen.findByText('حساب کاربری تغییر کرده است.')
  window.removeEventListener('haman:session-expired',expired)
  expect(expired).toHaveBeenCalledOnce();expect(sessionStorage.getItem(pendingKey)).toBeNull();expect(sent()[0].ownerId).toBe(5)
  view.rerender(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>)
  expect(value('نشانی کامل')).toBe(details.address);expect(screen.getByRole('alert').textContent).toMatch(/^نشست شما پایان یافت/)
  fireEvent.click(button('ادامه بدون حساب'))
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');expect(sent()[1].ownerId).toBeNull()
})
it('asks whose order it is when the session ends during checkout, and sends nothing until then',async()=>{
  answers({order,receiptToken:token});const onAccount=vi.fn(),props={items,onClose:()=>{},onComplete:()=>{},onAccount}
  const view=render(<CheckoutDialog {...props} user={owner}/>);await fill()
  view.rerender(<CheckoutDialog {...props} user={null}/>)
  const alert=screen.getByRole('alert');expect(document.activeElement).toBe(alert)
  screen.getByLabelText('نشانی کامل').focus();submit();expect(document.activeElement).toBe(alert);expect(sent()).toEqual([])
  fireEvent.click(within(alert).getByRole('button',{name:'ورود به حساب'}));expect(onAccount).toHaveBeenCalledOnce()
  view.rerender(<CheckoutDialog {...props} user={owner}/>);expect(screen.queryByRole('alert')).toBeNull()
  view.rerender(<CheckoutDialog {...props} user={null}/>)
  fireEvent.click(button('ادامه بدون حساب'));expect(screen.queryByRole('alert')).toBeNull();expect(screen.getByRole('dialog').contains(document.activeElement)).toBe(true)
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');expect(sent().map(body=>body.ownerId)).toEqual([null])
})
it('asks the same of a guest who signed in during checkout and then lost that session',async()=>{
  answers();const view=show();await fill()
  for(const user of [owner,null])view.rerender(<CheckoutDialog items={items} user={user} onClose={()=>{}} onComplete={()=>{}}/>)
  expect(value('نشانی کامل')).toBe(details.address);submit();expect(sent()).toEqual([]);expect(button('ادامه بدون حساب')).toBeTruthy()
})
it('tells a guest whose browser signed in elsewhere which account gets the order',async()=>{
  answers(new ApiError('حساب کاربری تغییر کرده است.',409,'owner_mismatch'),{order})
  const view=show();await fill();submit();await screen.findByText('حساب کاربری تغییر کرده است.')
  view.rerender(<CheckoutDialog items={items} user={owner} onClose={()=>{}} onComplete={()=>{}}/>)
  const notice=screen.getByRole('alert');expect(notice.textContent).toContain(owner.email);expect(document.activeElement).toBe(notice);expect(value('نشانی کامل')).toBe(details.address)
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');expect(sent().map(body=>body.ownerId)).toEqual([null,owner.id])
})
it('cannot submit once the basket is emptied',async()=>{
  answers();const view=show();await fill()
  view.rerender(<CheckoutDialog items={[]} user={null} onClose={()=>{}} onComplete={()=>{}}/>)
  expect(button('ثبت سفارش در انتظار پرداخت').disabled).toBe(true);expect(screen.getByText('سبد خرید خالی است.')).toBeTruthy();submitForm();expect(sent()).toEqual([])
})
it('says that it fetches a result, not that it places an order, while recovering',()=>{
  store(null);mocked.mockReturnValue(new Promise(()=>{}) as never);show();submit();expect(button('در حال دریافت…').disabled).toBe(true)
})
it('keeps a part code whole in the summary and the receipt',async()=>{
  const named={...quote,items:[{...quote.items[0],name:'روغن موتور 10W-40 چهار لیتری'}]}
  mocked.mockImplementation(async path=>(path==='/quote'?named:{order:{...order,items:named.items}}) as never)
  show();await fill();expect(screen.getByText('10W-40').closest('h4')!.textContent).toBe(named.items[0].name)
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');expect(screen.getByText('10W-40').className).toBe('code');expect(screen.getByText('10W-40').closest('dl')!.getAttribute('aria-label')).toBe('جزئیات سفارش')
})
it('replaces the details when another account takes over an open checkout',async()=>{
  answers();const view=show({user:owner});await fill()
  view.rerender(<CheckoutDialog items={items} user={{...owner,id:6,name:'مشتری ششم',email:'six@example.test'}} onClose={()=>{}} onComplete={()=>{}}/>)
  expect(value('نشانی کامل')).toBe('');expect(value('ایمیل')).toBe('six@example.test')
})
it('keeps typed details across closing, but not for another user or after an order',async()=>{
  answers({order,receiptToken:token})
  const first=show();await fill();fireEvent.change(screen.getByLabelText('یادداشت سفارش، اختیاری'),{target:{value:'عصر تماس بگیرید'}});first.unmount()
  const second=show();expect(value('نشانی کامل')).toBe(details.address);expect(value('یادداشت سفارش، اختیاری')).toBe('عصر تماس بگیرید');second.unmount()
  const other=show({user:owner});expect(value('نشانی کامل')).toBe('');expect(value('نام و نام خانوادگی')).toBe(owner.name);other.unmount()
  const guest=show();expect(value('نشانی کامل')).toBe('');await fill();submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');guest.unmount()
  show();expect(value('نشانی کامل')).toBe('')
})
it.each([['cancelled',/لغو شده است/,0],['paid',/پرداخت تأییدشده/,1]] as const)('states what became of a recovered order: %s',async(status,text,completions)=>{
  store(null);mocked.mockResolvedValue({order:{...order,status},receiptToken:token} as never);const onComplete=vi.fn();show({onComplete});submit()
  const note=await screen.findByText((_,element)=>Boolean(element?.matches('.success-note')&&text.test(element.textContent!)))
  expect(note.textContent).not.toContain('پرداخت هنوز انجام نشده است');expect(onComplete).toHaveBeenCalledTimes(completions)
})
it('offers the cart after a stock conflict, refreshes the catalog and says the total is not confirmed',async()=>{
  mocked.mockRejectedValue(new ApiError('موجودی کافی نیست',409,'stock_conflict'));const onConflict=vi.fn(),onCart=vi.fn();show({onConflict,onCart})
  const alert=await screen.findByRole('alert');expect(onConflict).toHaveBeenCalledOnce()
  expect(document.querySelector('.checkout-footer')!.textContent).toContain('تأیید نشده');expect(document.querySelector('.checkout-footer')!.textContent).not.toContain('در حال بررسی')
  fireEvent.click(within(alert).getByRole('button',{name:'اصلاح سبد خرید'}));expect(onCart).toHaveBeenCalledOnce()
})
it('keeps focus in the dialog after fetching the amount again',async()=>{
  mocked.mockRejectedValueOnce(new Error('قطع شد')).mockResolvedValue(quote as never);show();await screen.findByRole('alert')
  const again=button('دریافت دوباره مبلغ');again.focus();fireEvent.click(again)
  await waitFor(()=>expect(button('ثبت سفارش در انتظار پرداخت').disabled).toBe(false));expect(document.activeElement).toBe(screen.getByRole('heading',{name:'سفارش شما'}))
})
it.each([['ایمیل','a@bcd'],['نشانی کامل',' '.repeat(10)],['نام و نام خانوادگی',' \u200f ']])('checks %s before sending and focuses it',async(name,wrong)=>{
  answers();show();await fill();const input=screen.getByLabelText(name) as HTMLInputElement
  fireEvent.change(input,{target:{value:wrong}});submitForm()
  expect(sent()).toHaveLength(0);expect(input.getAttribute('aria-invalid')).toBe('true');expect(document.activeElement).toBe(input)
  expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBeTruthy()
})
it('sends pasted contact details in their plain form',async()=>{
  answers({order,receiptToken:token});show();await fill()
  for(const [name,pasted] of [['موبایل گیرنده','\u202a+۹۸ ۹۱۲.345-6789\u202c'],['کد پستی',' 12345-۶۷۸۹۱'],['ایمیل','\u200fbuyer@example.test'],['نشانی کامل','\u202bتهران، خیابان آزمون، پلاک ۲\u202c']])fireEvent.change(screen.getByLabelText(name),{target:{value:pasted}})
  submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  expect(sent()[0].customer).toEqual({name:details.name,phone:'09123456789',postalCode:'1234567891',email:'buyer@example.test',address:'تهران، خیابان آزمون، پلاک ۲'})
})
it('keeps no receipt key on the device for an order placed while signed in',async()=>{
  answers({order,receiptToken:token});show({user:owner});await fill();submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  expect(localStorage.getItem('autokala.receipts.v1')).toBeNull()
})
it('puts the order number and key first and copies both, or selects them when copying is refused',async()=>{
  answers({order,receiptToken:token});const writeText=vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));vi.stubGlobal('navigator',{clipboard:{writeText}})
  show();await fill();submit();const note=await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const codes=note.nextElementSibling!;expect(codes.textContent).toContain(order.id);expect(codes.textContent).toContain(token)
  fireEvent.click(button('کپی شماره و کلید'));await screen.findByRole('button',{name:'کپی شد'});expect(writeText).toHaveBeenCalledWith(`شماره سفارش: ${order.id}\nکلید پیگیری: ${token}`)
  fireEvent.click(button('کپی شد'));expect((await screen.findByRole('alert')).textContent).toContain('کپی نشد');expect(getSelection()!.toString()).toContain(token)
})
it('ignores a clipboard refusal after the receipt closes',async()=>{
  let deny!:(reason:Error)=>void
  const request=new Promise<void>((_,reject)=>{deny=reject})
  vi.stubGlobal('navigator',{clipboard:{writeText:()=>request}})
  const select=vi.spyOn(window.getSelection()!,'selectAllChildren')
  answers({order,receiptToken:token})
  const view=show();await fill();submit()
  fireEvent.click(await screen.findByRole('button',{name:'کپی شماره و کلید'}))
  view.unmount();deny(new Error('denied'))
  await request.catch(()=>{})
  expect(select).not.toHaveBeenCalled()
})
it('saves a readable receipt without contact details',async()=>{
  const expiresAt=new Date(Date.parse(order.createdAt)+86400000).toISOString();answers({order:{...order,expiresAt},receiptToken:token})
  let blob!:Blob,name='';URL.createObjectURL=vi.fn(value=>{blob=value as Blob;return 'blob:receipt'});URL.revokeObjectURL=vi.fn();vi.spyOn(HTMLAnchorElement.prototype,'click').mockImplementation(function(this:HTMLAnchorElement){name=this.download})
  show();await fill();submit();await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.');fireEvent.click(button('ذخیره رسید'))
  expect(name).toBe(`receipt-${order.id}.txt`)
  const text=await new Promise<string>(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as string);reader.readAsText(blob)})
  for(const part of [order.id,token,'کالای نمونه','۲۱۰ تومان','در انتظار پرداخت','مهلت پرداخت','پیگیری سفارش'])expect(text).toContain(part)
  for(const secret of [details.name,details.phone,details.email,details.address,details.postalCode,'{'])expect(text).not.toContain(secret)
  expect(screen.getByText('زمان ثبت').nextElementSibling!.textContent).toMatch(/^[۰-۹]+ \p{L}+ [۰-۹]{4}، [۰-۹]+:[۰-۹]{2}$/u)
})
it('keeps the unit beside the total and names the sample data once',async()=>{
  answers();show();await fill()
  for(const total of document.querySelectorAll('.checkout-footer-total strong,.checkout-grand-total dd'))expect(total.textContent).toMatch(/۲۱۰ تومان$/)
  expect(document.body.textContent!.match(/نمونه‌اند|آزمایشی/g)).toHaveLength(2)
  expect(document.querySelector('button:not([role=combobox]) :is([data-icon=arrow],[data-icon=chevron],[data-icon=refresh],[data-icon=download])')).toBeNull()
})
it.each(['refused','discarded'])('keeps the details of an order resumed after a reload when it is %s',async how=>{
  store(null);answers(new ApiError('موجودی کافی نیست',409,'stock_conflict'));show()
  if(how==='refused'){submit();await screen.findByText('موجودی کافی نیست')}else fireEvent.click(button('کنار گذاشتن درخواست'))
  await waitFor(()=>expect((screen.getByLabelText('نشانی کامل') as HTMLTextAreaElement).disabled).toBe(false))
  expect(value('نشانی کامل')).toBe(details.address);expect(value('یادداشت سفارش، اختیاری')).toBe('یادداشت خصوصی')
})
it('shows a guest nothing of the account that signed out before discarding a foreign order',async()=>{
  store(9);answers();const view=show({user:owner});view.rerender(<CheckoutDialog items={items} user={null} onClose={()=>{}} onComplete={()=>{}}/>)
  fireEvent.click(button('کنار گذاشتن درخواست'));await screen.findByLabelText('نشانی کامل');expect(value('نام و نام خانوادگی')).toBe('')
})
