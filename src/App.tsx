import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { api, json } from './api'
import type { CartItem, Catalog, HostContext, User } from './types'
import AdminLogin from './AdminLogin'
import { BrandLogo } from './BrandLogo'
import { loadCart, saveCart } from './storage'
import { LoadingCar } from './LoadingCar'
import { createPortal } from 'react-dom'

const AdminPanel = lazy(() => import('./AdminPanel'))
const loadStorefront = () => import('./Storefront')
const Storefront = lazy(loadStorefront)
const AccountDialog = lazy(() => import('./AccountDialog').then(module => ({ default: module.AccountDialog })))

export default function App() {
  const [context, setContext] = useState<HostContext | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')
  const [account, setAccount] = useState(false)
  const [cart, setCart] = useState<CartItem[]>(loadCart)
  const [toast, setToast] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const request = useRef(0)
  const catalogRequest = useRef(0)
  const notify = useCallback((message: string) => { setToast(message); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 4000) }, [])
  const loadCatalog = useCallback(async () => {
    const id = ++catalogRequest.current
    try { const next = await api<Catalog>('/catalog'); if(id===catalogRequest.current){setCatalog(next);setError('')} }
    catch (failure) { if(id===catalogRequest.current)setError(failure instanceof Error ? failure.message : 'ارتباط با فروشگاه برقرار نشد.') }
  }, [])
  const bootstrap = useCallback(async () => {
    const id = ++request.current
    setError('')
    try {
      const [host, session] = await Promise.all([api<HostContext>('/context'), api<{user:User | null}>('/session')])
      if(id !== request.current)return
      setContext(host);setUser(host.isAdminHost ? session.user?.role==='admin'?session.user:null : session.user?.role==='customer'?session.user:null)
      if(!host.isAdminHost) {
        void loadStorefront().catch(()=>{ /* The route error boundary handles a failed load. */ })
        await loadCatalog()
      }
    } catch(failure) {if(id === request.current)setError((failure as Error).message)}
  }, [loadCatalog])
  useEffect(() => {void bootstrap(); return () => {request.current++;catalogRequest.current++;clearTimeout(timer.current)}}, [bootstrap])
  useEffect(() => { saveCart(cart) }, [cart])
  useEffect(() => {
    const keyboard = () => {document.documentElement.dataset.input = 'keyboard'}
    const pointer = () => {document.documentElement.dataset.input = 'pointer'}
    document.addEventListener('keydown', keyboard, true);document.addEventListener('pointerdown', pointer, true)
    return () => {document.removeEventListener('keydown', keyboard, true);document.removeEventListener('pointerdown', pointer, true)}
  }, [])
  const logout = async () => {
    try { await api('/auth/logout', {method:'POST',body:json({})});setUser(null);setAccount(false);notify('از حساب خارج شدید.') }
    catch(e) {notify((e as Error).message)}
  }
  if(!context || (!context.isAdminHost && !catalog))return <main className="boot-state" dir="rtl"><h1><BrandLogo /></h1>{error?<><p role="alert">{error}</p><button onClick={bootstrap}>تلاش دوباره</button></>:<LoadingCar label="در حال دریافت فروشگاه…"/>}</main>
  return <>
    {context.isAdminHost ? user?.role === 'admin' ? <Suspense fallback={<main className="boot-state"><BrandLogo /><LoadingCar label="در حال باز کردن مدیریت…"/></main>}><AdminPanel user={user} onStore={()=>window.location.assign(context.publicOrigin)} onLogout={logout} onCatalogChange={()=>{}}/></Suspense> : <AdminLogin onAuthenticated={setUser} publicOrigin={context.publicOrigin}/> : <Suspense fallback={<main className="boot-state"><BrandLogo /><LoadingCar label="در حال دریافت فروشگاه…"/></main>}><Storefront catalog={catalog!} cart={cart} setCart={setCart} user={user} onAccount={()=>setAccount(true)} onRefresh={loadCatalog} notify={notify}/></Suspense>}
    {account && !context.isAdminHost && <Suspense fallback={createPortal(<div className="toast"><LoadingCar label="در حال باز کردن حساب…"/></div>,document.body)}><AccountDialog user={user} adminRequested={false} canRegister={catalog?.settings.checkoutOpen!==false} onClose={()=>setAccount(false)} onAuthenticated={setUser} onLogout={logout}/></Suspense>}
    {error && <div className="connection-error" role="alert">{error}<button onClick={loadCatalog}>تلاش دوباره</button></div>}
    {toast && createPortal(<div className="toast" role="status">{toast}</div>, document.body)}
  </>
}
