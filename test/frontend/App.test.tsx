import { afterEach,beforeEach,it,expect,vi } from 'vitest'
import { render,screen,waitFor,fireEvent,act } from '@testing-library/react'
import App from '../../src/App'
import { ProductVisual } from '../../src/ui'
import { retryable } from '../../src/screen'
import FaultBoundary from '../../src/FaultBoundary'
import { api } from '../../src/api'

const chunks=vi.hoisted(()=>({panelFails:false,realAccount:false}))
vi.mock('../../src/api',async original=>({...await original<object>(),api:vi.fn()}))
vi.mock('../../src/Storefront',async()=>{
const {AccountDialog:real}=await import('../../src/AccountDialog')
return {get AccountDialog(){return chunks.realAccount?real:SampleAccount},default:({catalog,onRefresh,onAccount}:{onAccount:()=>void;catalog:{products:{name:string}[]};onRefresh:()=>void})=> <main><span>فروشگاه عمومی</span><span data-testid="catalog-revision">{catalog.products[0]?.name}</span><button onClick={onRefresh}>دریافت کاتالوگ</button><button onClick={onAccount}>باز کردن حساب</button><section id="products"><h2 tabIndex={-1}>کالاهای فروشگاه</h2></section></main>}
function SampleAccount({user,onAuthenticated}:{user:{name:string}|null;onAuthenticated:(user:unknown)=>void}){return <div>حساب مشتری {user?.name}<button onClick={()=>onAuthenticated({id:1,name:'مشتری واردشده',email:'buyer@example.test',role:'customer'})}>ورود نمونه</button></div>}
})
vi.mock('../../src/AdminPanel',()=>({get default(){if(chunks.panelFails)throw new Error('chunk');return ({onLogout}:{onLogout:()=>void})=> <main>پنل خصوصی<button onClick={onLogout}>خروج مدیر</button></main>}}))
const mocked=vi.mocked(api)
beforeEach(()=>{mocked.mockReset();Object.assign(chunks,{panelFails:false,realAccount:false})})
afterEach(()=>vi.useRealTimers())
const customer={id:1,name:'مشتری',email:'buyer@example.test',role:'customer'}
const admin={id:2,name:'مدیر',email:'manager@example.test',role:'admin'}
function bootstrap(isAdminHost:boolean,user:unknown){mocked.mockImplementation(async path=>path==='/context'?{isAdminHost,publicOrigin:'http://127.0.0.1:3001'}:path==='/session'?{user}:path==='/catalog'?{products:[],categories:[],vehicles:[],settings:{}}:{} as never)}

it('shows an accessible car while bootstrap is pending and removes it when ready',async()=>{
  let finish!:(value:unknown)=>void
  const context=new Promise(resolve=>{finish=resolve})
  mocked.mockImplementation(async path=>path==='/context'?context:path==='/session'?{user:null}:path==='/catalog'?{products:[],categories:[],vehicles:[],settings:{}}:{} as never)
  render(<App/>);expect(screen.getByRole('status').textContent).toContain('در حال دریافت فروشگاه')
  expect(document.querySelector('.car-loading-scene')).toBeTruthy()
  await act(async()=>finish({isAdminHost:false,publicOrigin:'http://127.0.0.1:3001'}))
  await screen.findByText('فروشگاه عمومی');expect(screen.queryByRole('status')).toBeNull()
})

it('never mounts management on the public host even if stale session data names an admin',async()=>{bootstrap(false,admin);render(<App/>);await screen.findByText('فروشگاه عمومی');expect(screen.queryByText('پنل خصوصی')).toBeNull();expect(screen.queryByText('مدیریت هامان پارت')).toBeNull()})
it('loads the private panel only with an admin session on the admin host',async()=>{bootstrap(true,admin);render(<App/>);await screen.findByText('پنل خصوصی');expect(screen.queryByText('فروشگاه عمومی')).toBeNull();expect(mocked.mock.calls.some(([path])=>path==='/catalog')).toBe(false)})
it('requires admin login for customers and has no public registration on that host',async()=>{bootstrap(true,customer);render(<App/>);await screen.findByRole('heading',{name:'مدیریت هامان پارت'});expect(screen.queryByText('پنل خصوصی')).toBeNull();expect(screen.queryByRole('button',{name:'ساخت حساب'})).toBeNull();expect(screen.getByRole('link',{name:'بازگشت به فروشگاه'}).getAttribute('href')).toBe('http://127.0.0.1:3001')})
it('retries a failed bootstrap instead of leaving a blank application',async()=>{mocked.mockRejectedValue(new Error('اتصال قطع است'));render(<App/>);await screen.findByRole('alert');bootstrap(false,null);fireEvent.click(screen.getByRole('button',{name:'تلاش دوباره'}));await waitFor(()=>expect(screen.getByText('فروشگاه عمومی')).toBeTruthy())})

it('keeps the newest catalog when an older refresh finishes last',async()=>{
  let older!:(value:unknown)=>void,newer!:(value:unknown)=>void
  let catalogCalls=0
  const catalog=(name:string)=>({products:[{name}],categories:[],vehicles:[],settings:{}})
  mocked.mockImplementation(async path=>{
    if(path==='/context')return {isAdminHost:false,publicOrigin:'http://127.0.0.1:3001'} as never
    if(path==='/session')return {user:null} as never
    if(path==='/catalog'){
      catalogCalls++
      if(catalogCalls===1)return catalog('کالای نخست') as never
      return new Promise(resolve=>{if(catalogCalls===2)older=resolve;else newer=resolve}) as never
    }
    return {} as never
  })
  render(<App/>)
  await screen.findByText('کالای نخست')
  fireEvent.click(screen.getByRole('button',{name:'دریافت کاتالوگ'}))
  fireEvent.click(screen.getByRole('button',{name:'دریافت کاتالوگ'}))
  await act(async()=>newer(catalog('کالای تازه')))
  expect(screen.getByTestId('catalog-revision').textContent).toBe('کالای تازه')
  await act(async()=>older(catalog('کالای کهنه')))
  expect(screen.getByTestId('catalog-revision').textContent).toBe('کالای تازه')
})

it('keeps the customer dialog open after successful authentication to show the account',async()=>{
  bootstrap(false,null);render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}))
  fireEvent.click(await screen.findByRole('button',{name:'ورود نمونه'}))
  expect(screen.getByText('حساب مشتری مشتری واردشده')).toBeTruthy()
})

it('opens the public shop signed out when only the session check fails, but not the admin host',async()=>{
  const failing=(isAdminHost:boolean)=>{bootstrap(isAdminHost,null);const answer=mocked.getMockImplementation()!;mocked.mockImplementation(async(path,options)=>{if(path==='/session')throw new Error('خطای سرور');return answer(path,options)})}
  failing(false);const view=render(<App/>);await screen.findByText('فروشگاه عمومی');expect(screen.queryByRole('alert')).toBeNull();view.unmount()
  failing(true);render(<App/>);expect((await screen.findByRole('alert')).textContent).toBe('خطای سرور')
})
it('opens the account at once, with nothing left to download',async()=>{
  bootstrap(false,customer);render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));expect(screen.getByText('حساب مشتری مشتری')).toBeTruthy()
})
it.each([[undefined,true],[false,false]])('offers registration unless the shop is not open yet (checkoutOpen %s)',async(checkoutOpen,offered)=>{
  bootstrap(false,null);chunks.realAccount=true;const answer=mocked.getMockImplementation()!
  mocked.mockImplementation(async(path,options)=>path==='/catalog'?{products:[],categories:[],vehicles:[],settings:{checkoutOpen}} as never:answer(path,options))
  render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));await act(async()=>{})
  expect(screen.getByRole('heading',{name:'ورود به حساب'})).toBeTruthy();expect(Boolean(screen.queryByRole('button',{name:'ساخت حساب'}))).toBe(offered)
})
it.each([[customer,'حساب کاربری'],[null,'حساب و پیگیری سفارش']])('shows the account another tab switched to: from %o',async(before,title)=>{
  const other={...customer,id:9,name:'مشتری نهم',email:'nine@example.test'},order={id:'AK-NINE',status:'paid',createdAt:new Date().toISOString(),items:[],shipping:0,total:100}
  bootstrap(false,before);chunks.realAccount=true;render(<App/>);await screen.findByText('فروشگاه عمومی')
  let session!:(value:unknown)=>void
  mocked.mockImplementation(path=>(path==='/session'?new Promise(resolve=>{session=resolve}):Promise.resolve({orders:[order],pagination:{hasMore:false}})) as never)
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));await act(async()=>{})
  expect(screen.getByRole('dialog',{name:title})).toBeTruthy();expect(screen.queryByRole('article')).toBeNull()
  await act(async()=>{session({user:other});mocked.mockImplementation(async path=>(path==='/session'?{user:other}:{orders:[order],pagination:{hasMore:false}}) as never)})
  expect(await screen.findByRole('article',{name:'سفارش AK-NINE'})).toBeTruthy();expect(screen.getByText('nine@example.test')).toBeTruthy()
})
it('moves focus to the catalog when its retried connection notice goes away',async()=>{
  bootstrap(false,null);const answer=mocked.getMockImplementation()!;render(<App/>);await screen.findByText('فروشگاه عمومی')
  mocked.mockRejectedValue(new Error('اتصال قطع است'));fireEvent.click(screen.getByRole('button',{name:'دریافت کاتالوگ'}))
  const retry=await screen.findByRole('button',{name:'تلاش دوباره'});mocked.mockImplementation(answer)
  retry.focus();fireEvent.click(retry);await waitFor(()=>expect(screen.queryByRole('alert')).toBeNull())
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای فروشگاه'}))
})
it('retries a management panel that failed to load',async()=>{
  bootstrap(true,admin);chunks.panelFails=true;render(<App/>);await screen.findByRole('alert')
  chunks.panelFails=false;fireEvent.click(screen.getByRole('button',{name:'تلاش دوباره'}));expect(await screen.findByText('پنل خصوصی')).toBeTruthy()
})
it('requests a failed stylesheet again before retrying its screen',async()=>{
  const link=document.createElement('link');link.rel='stylesheet';document.head.append(link)
  const load=vi.fn().mockRejectedValueOnce(new Error('css')).mockResolvedValue('صفحه'),open=retryable(load)
  await expect(open()).rejects.toThrow('css')
  const retried=open(),again=document.head.querySelector('link[rel=stylesheet]')!
  expect(again).not.toBe(link);expect(load).toHaveBeenCalledOnce()
  again.dispatchEvent(new Event('load'));await expect(retried).resolves.toBe('صفحه');again.remove()
})
it('reloads the page after a second failure, but only once the server answers',async()=>{
  const reload=vi.fn();vi.stubGlobal('location',{reload})
  const open=retryable(()=>Promise.reject(new Error('chunk')))
  await expect(open()).rejects.toThrow('chunk');expect(mocked).not.toHaveBeenCalled()
  mocked.mockRejectedValueOnce(new Error('اتصال قطع است'));await expect(open()).rejects.toThrow();expect(reload).not.toHaveBeenCalled()
  mocked.mockResolvedValue({} as never);await expect(open()).rejects.toThrow('chunk');expect(reload).toHaveBeenCalledOnce();expect(mocked).toHaveBeenCalledWith('/context')
})
it('replaces a screen that crashes with a reload page and hides the crash details',()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{})
  const Broken=():never=>{throw new Error('buyer@example.test')}
  render(<FaultBoundary><Broken/></FaultBoundary>)
  expect(screen.getByRole('button',{name:'بارگذاری دوباره'})).toBeTruthy();expect(document.body.textContent).not.toContain('buyer@example.test')
})
it('remounts management instead of reusing the previous manager’s forms after another tab switches users',async()=>{
  bootstrap(true,admin)
  render(<App/>)
  const previous=await screen.findByText('پنل خصوصی')
  bootstrap(true,{...admin,id:3,name:'مدیر دوم'})
  await act(async()=>{window.dispatchEvent(new StorageEvent('storage',{key:'autokala.session-change.v1'}))})
  expect(previous.isConnected).toBe(false)
  expect(screen.getByText('پنل خصوصی')).toBeTruthy()
  expect(screen.getByRole('status').textContent).toContain('حساب مدیریت این مرورگر تغییر کرد')
})
it('returns an admin whose session ended to sign-in with an explanation',async()=>{
  bootstrap(true,admin);render(<App/>);await screen.findByText('پنل خصوصی')
  window.dispatchEvent(new Event('haman:session-expired'));await act(async()=>{});expect(screen.getByText('پنل خصوصی')).toBeTruthy()
  bootstrap(true,null);await act(async()=>{window.dispatchEvent(new Event('haman:session-expired'))})
  expect(await screen.findByRole('heading',{name:'مدیریت هامان پارت'})).toBeTruthy();expect(screen.queryByText('پنل خصوصی')).toBeNull()
})
it('signs a customer out on screen when the session ended and says so',async()=>{
  bootstrap(false,customer);render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));await screen.findByText('حساب مشتری مشتری')
  bootstrap(false,null);await act(async()=>{window.dispatchEvent(new Event('haman:session-expired'))})
  expect(screen.getByText('حساب مشتری',{exact:false}).firstChild?.textContent).toBe('حساب مشتری ')
  expect(screen.getByRole('status').textContent).toContain('نشست شما پایان یافت')
})
it('follows a sign-out in another tab and announces its own',async()=>{
  localStorage.clear();bootstrap(false,customer);render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));await screen.findByText('حساب مشتری مشتری')
  bootstrap(false,null);await act(async()=>{window.dispatchEvent(new StorageEvent('storage',{key:'autokala.session-change.v1'}))})
  expect(screen.queryByText('حساب مشتری مشتری')).toBeNull();expect(localStorage.getItem('autokala.session-change.v1')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'ورود نمونه'}));expect(localStorage.getItem('autokala.session-change.v1')).toMatch(/^\d+$/)
})
it('ignores a session answer that was requested before the customer signed in',async()=>{
  bootstrap(false,null);render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));await screen.findByRole('button',{name:'ورود نمونه'})
  let answer!:(value:unknown)=>void;mocked.mockImplementation(()=>new Promise(resolve=>{answer=resolve}) as never)
  window.dispatchEvent(new Event('haman:session-expired'))
  fireEvent.click(screen.getByRole('button',{name:'ورود نمونه'}))
  await act(async()=>answer({user:null}))
  expect(screen.getByText('حساب مشتری مشتری واردشده')).toBeTruthy()
})
it('re-reads the session and catalog when the tab returns after more than a minute',async()=>{
  bootstrap(false,customer);render(<App/>);await screen.findByText('فروشگاه عمومی')
  vi.useFakeTimers({toFake:['Date']});mocked.mockClear()
  const show=(state:DocumentVisibilityState)=>act(async()=>{vi.spyOn(document,'visibilityState','get').mockReturnValue(state);document.dispatchEvent(new Event('visibilitychange'))})
  await show('hidden');vi.setSystemTime(Date.now()+59000);await show('visible');expect(mocked).not.toHaveBeenCalled()
  await show('hidden');vi.setSystemTime(Date.now()+61000)
  mocked.mockImplementation(async path=>{if(path==='/catalog')throw new Error('قطع');return {user:customer} as never})
  await show('visible');expect(mocked.mock.calls.map(([path])=>path).sort()).toEqual(['/catalog','/session'])
  expect(screen.queryByRole('alert')).toBeNull();expect(screen.queryByRole('status')).toBeNull()
})
it('shows a failed customer logout inside the account dialog and keeps the session',async()=>{
  bootstrap(false,customer);chunks.realAccount=true;const answer=mocked.getMockImplementation()!
  mocked.mockImplementation(async(path,options)=>{if(path==='/auth/logout')throw new Error('ارتباط با سرور برقرار نشد.');return path.startsWith('/orders')?{orders:[],pagination:{hasMore:false}} as never:answer(path,options)})
  render(<App/>);await screen.findByText('فروشگاه عمومی')
  fireEvent.click(screen.getByRole('button',{name:'باز کردن حساب'}));fireEvent.click(await screen.findByRole('button',{name:'خروج از حساب'}))
  const alert=await screen.findByRole('alert');expect(alert.textContent).toContain('ارتباط با سرور برقرار نشد.')
  expect(alert.closest('[role=dialog]')).toBeTruthy();expect(screen.getByRole('button',{name:'خروج از حساب'})).toBeTruthy()
})
it('reports a failed admin logout without leaving the panel',async()=>{
  bootstrap(true,admin);render(<App/>);await screen.findByText('پنل خصوصی')
  mocked.mockRejectedValue(new Error('ارتباط قطع است'));fireEvent.click(screen.getByRole('button',{name:'خروج مدیر'}))
  expect((await screen.findByRole('status')).textContent).toBe('ارتباط قطع است');expect(screen.getByText('پنل خصوصی')).toBeTruthy()
})
it.each(['oil','coolant','spray'])('draws the %s placeholder without claiming a grade or brand',type=>{
  expect(render(<ProductVisual type={type}/>).container.textContent).toBe('')
})
