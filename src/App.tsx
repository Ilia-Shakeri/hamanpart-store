import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, json } from './api'
import type { Catalog, HostContext, User } from './types'
import AdminLogin from './AdminLogin'
import { BrandLogo } from './BrandLogo'
import { useCart } from './storage'
import { retryable, useScreen } from './screen'
import { fadeOut } from './dialog-motion'
import { LoadingCar } from './LoadingCar'
import { createPortal, preload } from 'react-dom'

const loadShop = retryable(() => import('./Storefront').then(({default: Storefront, AccountDialog}) => ({Storefront, AccountDialog})))
const loadAdminPanel = retryable(() => import('./AdminPanel').then(module => module.default))
// Other tabs of this browser re-read the session when one of them signs in or out.
const SESSION_KEY = 'autokala.session-change.v1'
const announceSession = () => {try{localStorage.setItem(SESSION_KEY,String(Date.now()))}catch{/* Those tabs still notice on their next request. */}}
const loadFailed = 'این بخش بارگذاری نشد. اتصال را بررسی و دوباره تلاش کنید.'

function Toast({message}: {message: string}) {
  const node = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {const surface = node.current!;return () => fadeOut(surface)}, [])
  return createPortal(<div ref={node} className="toast" role="status">{message}</div>, document.body)
}

export default function App() {
  const [context, setContext] = useState<HostContext | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')
  const [account, setAccount] = useState(false)
  const [sessionNotice, setSessionNotice] = useState('')
  const [cart, setCart] = useCart()
  const [toast, setToast] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const request = useRef(0)
  const catalogRequest = useRef(0)
  const sessionRequest = useRef(0)
  const retried = useRef(false)
  const current = useRef({context, user})
  current.current = {context, user}
  const onShop = Boolean(context && !context.isAdminHost)
  const managing = Boolean(context?.isAdminHost && user)
  const shop = useScreen(loadShop, onShop)
  const panel = useScreen(loadAdminPanel, managing)
  const notify = useCallback((message: string) => { setToast(message); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 4000) }, [])
  const loadCatalog = useCallback(async (quiet = false) => {
    const id = ++catalogRequest.current
    try { const next = await api<Catalog>('/catalog'); if(id===catalogRequest.current){setCatalog(next);setError('')} }
    catch (failure) { if(id===catalogRequest.current && !quiet)setError(failure instanceof Error ? failure.message : 'ارتباط با فروشگاه برقرار نشد.') }
  }, [])
  const refreshCatalog = useCallback(() => loadCatalog(), [loadCatalog])
  const bootstrap = useCallback(async () => {
    const id = ++request.current
    setError('')
    try {
      // The public shop needs no session, so a failed check only means browsing signed out.
      const [host, session] = await Promise.all([api<HostContext>('/context'), api<{user:User | null}>('/session').catch((failure: Error) => failure)])
      if(id !== request.current)return
      if(session instanceof Error && host.isAdminHost)throw session
      setContext(host);setUser(session instanceof Error ? null : visibleUser(session.user, host))
      // Prioritize the hero only for the shop. The login screen loads its own background.
      if(!host.isAdminHost){preload('/garage.webp', {as:'image',fetchPriority:'high'});await loadCatalog()}
    } catch(failure) {if(id === request.current)setError((failure as Error).message)}
  }, [loadCatalog])
  /** Re-reads the session, and answers whose it is, or undefined when that could not be learned. */
  const checkSession = useCallback(async () => {
    const host = current.current.context
    if(!host)return
    const id = ++sessionRequest.current
    const session = await api<{user:User | null}>('/session').catch(() => null)
    if(!session)return
    const before = current.current.user, after = visibleUser(session.user, host)
    if(id === sessionRequest.current && before?.id !== after?.id) {
      setUser(after)
      if(before && host.isAdminHost && after)notify('حساب مدیریت این مرورگر تغییر کرد. اطلاعات دوباره دریافت می‌شود.')
      else if(before && host.isAdminHost)setSessionNotice('نشست شما پایان یافت و تغییرات ذخیره‌نشده از دست رفت. دوباره وارد شوید.')
      else if(before)notify(after ? 'حساب فعال این مرورگر تغییر کرده است.' : 'نشست شما پایان یافت. برای ادامه با حساب، دوباره وارد شوید.')
    }
    return after?.id ?? null
  }, [notify])
  useEffect(() => {void bootstrap(); return () => {request.current++;catalogRequest.current++;sessionRequest.current++;clearTimeout(timer.current)}}, [bootstrap])
  useEffect(() => {
    let hidden = 0
    const visibility = () => {
      if(document.visibilityState === 'hidden'){hidden = Date.now();return}
      if(!hidden || Date.now() - hidden < 60000)return
      hidden = 0
      void checkSession()
      if(current.current.context?.isAdminHost === false)void loadCatalog(true)
    }
    const elsewhere = (event: StorageEvent) => {if(event.key === SESSION_KEY)void checkSession()}
    window.addEventListener('haman:session-expired', checkSession);window.addEventListener('storage', elsewhere);document.addEventListener('visibilitychange', visibility)
    return () => {window.removeEventListener('haman:session-expired', checkSession);window.removeEventListener('storage', elsewhere);document.removeEventListener('visibilitychange', visibility)}
  }, [checkSession, loadCatalog])
  useEffect(() => {
    const keyboard = () => {document.documentElement.dataset.input = 'keyboard'}
    const pointer = () => {document.documentElement.dataset.input = 'pointer'}
    document.addEventListener('keydown', keyboard, true);document.addEventListener('pointerdown', pointer, true)
    return () => {document.removeEventListener('keydown', keyboard, true);document.removeEventListener('pointerdown', pointer, true)}
  }, [])
  // The button that was pressed leaves the page with the notice.
  useEffect(() => {
    if(error || !retried.current)return
    retried.current = false
    if(document.activeElement === document.body)document.querySelector<HTMLElement>('#products h2')?.focus({preventScroll:true})
  }, [error])
  // A session answer that was requested before signing in or out no longer applies.
  const signIn = (next: User) => {sessionRequest.current++;setSessionNotice('');setUser(next);announceSession()}
  const logout = async () => {
    await api('/auth/logout', {method:'POST',body:json({})})
    sessionRequest.current++;setUser(null);setAccount(false);announceSession();notify('از حساب خارج شدید.')
  }
  const retry = () => {
    if(shop.failed)shop.retry()
    if(panel.failed)panel.retry()
    if(!context || onShop && !catalog)void bootstrap()
  }
  const openAccount = () => {
    setAccount(true)
    // For a signed-in customer the dialog checks the session with the orders.
    if(!user)void checkSession()
  }
  const AdminPanel = panel.screen
  if(!context || onShop && !(catalog && shop.screen) || managing && !AdminPanel) {
    const problem = error || (shop.failed || panel.failed ? loadFailed : '')
    return <main className="boot-state" dir="rtl"><h1><BrandLogo /></h1>{problem?<><p role="alert">{problem}</p><button onClick={retry}>تلاش دوباره</button></>:<LoadingCar label={managing?'در حال باز کردن مدیریت…':'در حال دریافت فروشگاه…'}/>}</main>
  }
  return <>
    {context.isAdminHost ? user && AdminPanel ? <AdminPanel key={user.id} user={user} onStore={()=>window.location.assign(context.publicOrigin)} onLogout={()=>logout().catch((failure: Error)=>notify(failure.message))} onCatalogChange={()=>{}}/> : <AdminLogin notice={sessionNotice} onAuthenticated={signIn} publicOrigin={context.publicOrigin}/> : shop.screen && <shop.screen.Storefront catalog={catalog!} cart={cart} setCart={setCart} user={user} onAccount={openAccount} onRefresh={refreshCatalog} notify={notify}/>}
    {account && onShop && shop.screen && <shop.screen.AccountDialog user={user} canRegister={catalog?.settings.checkoutOpen!==false} onCheckSession={checkSession} onClose={()=>setAccount(false)} onAuthenticated={signIn} onLogout={logout}/>}
    {error && <div className="connection-error" role="alert">{error}<button onClick={()=>{retried.current=true;void loadCatalog()}}>تلاش دوباره</button></div>}
    {toast && <Toast message={toast}/>}
  </>
}
function visibleUser(user: User | null, host: HostContext) {return user?.role === (host.isAdminHost ? 'admin' : 'customer') ? user : null}
