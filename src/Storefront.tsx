import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { api, json } from './api'
import { Modal } from './Modal'
import { holdHistory } from './dialog-history'
import { Mixed } from './Mixed'
import { ProductImage } from './ProductImage'
import { Select } from './Select'
import { ActionButton, CartButton } from './ActionButton'
import { CheckoutDialog, hasPendingOrder } from './CommerceDialogs'
import { Icon, Logo, formatPrice, categoryIcon, persianDigits } from './ui'
import type { Article, CartItem, Catalog, Product, Settings, User } from './types'
import { CatalogSearch, found, searchable, searchText, searchWords } from './CatalogSearch'
import { InquiryLink } from './InquiryLink'
import './inquiry.css'
import { phoneIssue, plainPhone } from './customer-validation'
import { useFavorites } from './storage'
import CartDrawer from './CartDrawer'
import { CartNumber } from './cart-motion'
import ProductDetail from './ProductDetail'

// The account dialog comes in this file rather than one of its own, which could fail to load later.
export { AccountDialog } from './AccountDialog'

type Props = {catalog: Catalog; cart: CartItem[]; setCart: Dispatch<SetStateAction<CartItem[]>>; user: User | null; onAccount:()=>void; onRefresh:()=>void; notify:(message:string)=>void}
const guide='راهنمای انتخاب قطعه'
function information(title:string,{demo,inquiryMode,shippingMethod,shippingPolicy,returnsPolicy}:Settings):string[] {
  const texts:Record<string,string[]>={
    'درباره ما':['هامان پارت برای انتخاب و خرید لوازم مصرفی خودرو ساخته شده است.',demo&&!inquiryMode?'این نسخه آزمایشی است و نام، قیمت و موجودی کالاها نمونه‌اند.':''],
    'تماس با ما':['شماره تماس و نشانی فروشگاه هنوز اعلام نشده است.'],
    'روش‌های پرداخت':[inquiryMode?'برای هماهنگی خرید و پرداخت با فروشگاه تماس بگیرید.':demo?'در این نسخه آزمایشی وجهی دریافت نمی‌شود و سفارش «در انتظار پرداخت» می‌ماند.':'پرداخت و ثبت سفارش هنوز فعال نیست.'],
    'ارسال سفارش':shippingMethod||shippingPolicy?[shippingMethod?`روش ارسال: ${shippingMethod}`:'',shippingPolicy||'']:[inquiryMode?'روش و زمان ارسال را هنگام تماس با فروشگاه هماهنگ کنید.':demo?'روش و زمان ارسال هنوز اعلام نشده و هزینه نمایش‌داده‌شده نمونه است.':'روش و زمان ارسال هنوز اعلام نشده است.'],
    'شرایط بازگشت':[returnsPolicy||'شرایط بازگشت کالا هنوز اعلام نشده است.'],
    [guide]:['نام مدل برای انتخاب قطعه کافی نیست؛ کد فنی قطعه قبلی را با مشخصات کالا و دفترچه خودرو تطبیق دهید.','در سرویس دوره‌ای، برنامه سازنده خودرو را دنبال کنید و تاریخ و کارکرد هر سرویس را یادداشت کنید.'],
  }
  return texts[title].filter(Boolean)
}

const reduced=(product:Product)=>product.price!==null&&(product.oldPrice||0)>product.price
const byName = new Intl.Collator('fa', { numeric: true })
const priceSorts = [{value:'low',label:'ارزان‌تر'},{value:'high',label:'گران‌تر'}]

function scrollToSection(id:string) {
  const section=document.getElementById(id)
  section?.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus({preventScroll:true})
  section?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'})
}

export default function Storefront({catalog,cart,setCart,user,onAccount,onRefresh,notify}:Props) {
  const {products,settings,articles=[]}=catalog
  const inquiryMode=settings.inquiryMode===true
  const checkoutOpen=!inquiryMode&&settings.checkoutOpen!==false
  const contactPhone=settings.contactPhone || (inquiryMode?'09123273969':'')
  const [article,setArticle]=useState<Article|null>(null)
  // Only choices that lead to a product are offered.
  const categories=useMemo(()=>catalog.categories.map(item=>({...item,count:products.filter(product=>product.category===item.title).length})).filter(item=>item.count),[catalog.categories,products])
  const vehicles=useMemo(()=>catalog.vehicles.filter(item=>products.some(product=>product.vehicles.includes(item.model))),[catalog.vehicles,products])
  const [category,setCategory]=useState<string | null>(null)
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState('default')
  const showPriceSort = products.some(product => product.price !== null)
  const sortOptions = [
    {value:'default',label:'پیشنهاد فروشگاه'},
    ...(showPriceSort ? priceSorts : []),
    {value:'name',label:'نام کالا'},
    {value:'stock',label:'موجودی بیشتر'}
  ]
  const categoryBar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // Move only the horizontal rail. Scrolling the whole page would interrupt the jump from a category tile.
    const rail = categoryBar.current
    const current = rail?.querySelector('button[aria-pressed=true]')
    if (!rail || !current) return
    const reveal = () => {
      if (rail.scrollWidth <= rail.clientWidth) return
      const bounds = rail.getBoundingClientRect()
      const item = current.getBoundingClientRect()
      if (item.left < bounds.left) rail.scrollLeft += item.left - bounds.left - 6
      else if (item.right > bounds.right) rail.scrollLeft += item.right - bounds.right + 6
    }
    reveal()
    const resize = new ResizeObserver(reveal)
    resize.observe(rail)
    return () => resize.disconnect()
  }, [category, categories])
  const [special,setSpecial]=useState(false)
  const [favoritesOnly,setFavoritesOnly]=useState(false)
  const [saved,setFavorites]=useFavorites()
  const favorites=useMemo(()=>saved.filter(id=>products.some(product=>product.id===id)),[saved,products])
  const [menu,setMenu]=useState(false)
  const menuId=useId()
  const menuButton=useRef<HTMLButtonElement>(null)
  const navigation=useRef<HTMLElement>(null)
  const [cartOpen,setCartOpen]=useState(false)
  const cartButton=useRef<HTMLButtonElement>(null)
  const catalogHeading=useRef<HTMLHeadingElement>(null)
  const [checkoutItems,setCheckoutItems]=useState<CartItem[] | null>(null)
  const ordered=useRef(false)
  const [pendingOrder,setPendingOrder]=useState(hasPendingOrder)
  const [detailId,setDetailId]=useState<number | null>(null)
  const [info,setInfo]=useState('')
  const [brand,setBrand]=useState('')
  const [model,setModel]=useState('')
  const [vehicle,setVehicle]=useState('')
  const [phone,setPhone]=useState('')
  const [consent,setConsent]=useState(false)
  const [subscribing,setSubscribing]=useState(false)
  const [subscribed,setSubscribed]=useState(false)
  const [subscriptionError,setSubscriptionError]=useState('')
  const phoneInput=useRef<HTMLInputElement>(null)
  const subscribedNote=useRef<HTMLParagraphElement>(null)
  const detail=products.find(product=>product.id===detailId)
  const setDetail=(product:Product | null)=>setDetailId(product?.id ?? null)
  useEffect(()=>{if(detailId!==null&&!detail)setDetailId(null)},[detailId,detail])
  useEffect(()=>{
    if(!menu)return
    const dismiss=()=>{setMenu(false);menuButton.current?.focus({preventScroll:true});return true}
    const release=holdHistory(dismiss)
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();dismiss()}}
    const closeOutside=(event:Event)=>{if(event.target instanceof Node&&!navigation.current?.contains(event.target)&&!menuButton.current?.contains(event.target))setMenu(false)}
    const desktop=window.matchMedia('(min-width: 761px)')
    const closeDesktop=()=>{if(desktop.matches)setMenu(false)}
    document.addEventListener('keydown',closeOnEscape);document.addEventListener('pointerdown',closeOutside);document.addEventListener('focusin',closeOutside);desktop.addEventListener('change',closeDesktop)
    return()=>{release();document.removeEventListener('keydown',closeOnEscape);document.removeEventListener('pointerdown',closeOutside);document.removeEventListener('focusin',closeOutside);desktop.removeEventListener('change',closeDesktop)}
  },[menu])
  useLayoutEffect(()=>{if(subscribed)subscribedNote.current?.focus({preventScroll:true})},[subscribed])
  const focusCatalog = () => catalogHeading.current?.focus({preventScroll:true})
  const scrollProducts = () => {setMenu(false);scrollToSection('products')}
  const clearVehicle = () => {setVehicle('');setBrand('');setModel('')}
  const clearFilters = () => {setCategory(null);setSpecial(false);setFavoritesOnly(false);clearVehicle()}
  const reset = () => {clearFilters();setQuery('');setSort('default');scrollProducts()}
  const browseCategory = (title:string) => {clearFilters();setCategory(title);setQuery('');scrollProducts()}
  const findVehicle = (event:FormEvent) => {
    event.preventDefault()
    if(!model){notify('ابتدا برند و مدل خودرو را انتخاب کنید.');return}
    clearFilters();setBrand(brand);setModel(model);setVehicle(model);setQuery('');scrollProducts()
  }
  const index = useMemo(() => new Map(products.map(product=>[product.id,searchable(product)])),[products])
  const visible = useMemo(() => {
    const words=searchWords(searchText(query))
    const result=products.filter(p=>(category===null||p.category===category)&&(!special||reduced(p))&&(!favoritesOnly||favorites.includes(p.id))&&(!vehicle||p.vehicles.includes(vehicle))&&words.every(word=>found(index.get(p.id)!,word)))
    if(sort==='low')result.sort((a,b)=>(a.price??Infinity)-(b.price??Infinity))
    if(sort==='high')result.sort((a,b)=>(b.price??-Infinity)-(a.price??-Infinity))
    if(sort==='stock')result.sort((a,b)=>b.stock-a.stock)
    if(sort==='name')result.sort((a,b)=>byName.compare(a.name,b.name))
    return result
  },[products,index,category,special,favoritesOnly,favorites,vehicle,query,sort])
  const toggleFavorite = (id:number) => setFavorites(current=>current.includes(id)?current.filter(n=>n!==id):[...current,id])
  const toggleCard = (id:number,heart:HTMLElement) => {
    // In the favourites list the card that was just used disappears.
    if(favoritesOnly){const card=heart.closest('article');const next=card?.nextElementSibling||card?.previousElementSibling;if(next)next.querySelector<HTMLElement>('.heart')?.focus({preventScroll:true});else focusCatalog()}
    toggleFavorite(id)
  }
  const add = (product:Product, amount=1, announce=true) => {
    if(product.price===null||!Number.isInteger(amount)||amount<1||amount>99)return false
    const count=cart.find(item=>item.productId===product.id)?.quantity||0
    if(!count&&cart.length>=50){notify('سبد حداکثر ۵۰ کالای متفاوت می‌پذیرد. ابتدا یک کالا را حذف کنید.');return false}
    if(count+amount>product.stock){notify('بیش از موجودی کالا نمی‌توان به سبد افزود.');return false}
    if(count+amount>99){notify('از هر کالا حداکثر ۹۹ عدد در سبد جا می‌گیرد.');return false}
    setCart(current=>{const existing=current.find(item=>item.productId===product.id);if(existing&&(existing.quantity+amount>product.stock||existing.quantity+amount>99)||!existing&&current.length>=50)return current;return existing?current.map(item=>item.productId===product.id?{...item,quantity:item.quantity+amount}:item):[...current,{productId:product.id,quantity:amount}]});if(announce)notify('کالا به سبد اضافه شد.');return true
  }
  const quantity=cart.reduce((n,item)=>n+item.quantity,0)
  const startCheckout = () => {ordered.current=false;setCheckoutItems(cart.map(item=>({...item})));setCartOpen(false)}
  const closeCheckout = () => {setCheckoutItems(null);setPendingOrder(hasPendingOrder())}
  useEffect(()=>{
    // Another tab can order or remove what this checkout lists. A request already sent keeps its own copy.
    if(!checkoutItems||ordered.current||hasPendingOrder()||checkoutItems.every(line=>cart.some(item=>item.productId===line.productId&&item.quantity>=line.quantity)))return
    setCheckoutItems(cart.map(item=>({...item})));notify('سبد خرید در صفحه دیگری تغییر کرد.')
  },[cart,catalog,checkoutItems,notify])
  const subscribe=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();if(subscribing)return
    const issue=phoneIssue(phone);setSubscriptionError(issue);if(issue){phoneInput.current?.focus();return}
    setSubscribing(true)
    try{await api('/subscribe',{method:'POST',body:json({phone:plainPhone(phone),consent})});setSubscribed(true)}
    catch(failure){flushSync(()=>{setSubscribing(false);setSubscriptionError((failure as Error).message)});phoneInput.current?.focus()}
    finally{setSubscribing(false)}
  }
  const contact=info==='تماس با ما' && (contactPhone||settings.contactEmail||settings.contactAddress)
  const status=inquiryMode?'خرید و هماهنگی ارسال':!checkoutOpen?'پیش از آغاز فروش · ثبت سفارش فعلاً بسته است':settings.demo?'نسخه آزمایشی · ثبت سفارش بدون پرداخت':''
  const accountLabel=user?'حساب کاربری':checkoutOpen?'ورود و ثبت‌نام':'ورود و پیگیری سفارش'
  const openInfo=(title:string)=>()=>setInfo(title)
  return <div className="storefront" dir="rtl">
    {products.length>0&&<a className="skip-link" href="#products" onClick={event=>{event.preventDefault();scrollProducts()}}>رفتن به کالاها</a>}
    {(status||contactPhone)&&<div className="announcement" role="region" aria-label="وضعیت سفارش">
      <span>{inquiryMode&&<Icon name="truck" size={18}/>}{status}</span>
      {contactPhone&&<a dir="ltr" className="announcement-left" href={`tel:${contactPhone}`}><Icon name="phone" size={16}/>{persianDigits(contactPhone)}</a>}
    </div>}
    <header className="main-header"><div className="nav-shell">
      <Logo/>
      {products.length>0&&<CatalogSearch products={products} index={index} query={query} onChange={setQuery} onChoose={product=>{setMenu(false);setDetail(product)}} onSubmit={()=>{clearFilters();scrollProducts()}}/>}
      <div className="nav-actions">
        <button className="icon-btn" onClick={()=>{setMenu(false);onAccount()}} aria-label={accountLabel}><Icon name="user"/><span className="account-copy">{accountLabel}</span></button>
        {checkoutOpen&&<button ref={cartButton} className="cart-button" onClick={()=>{setMenu(false);setCartOpen(true)}} aria-label={`سبد خرید، ${formatPrice(quantity)} کالا`}><Icon name="bag"/><span className="cart-copy">سبد خرید</span>{quantity>0&&<b aria-hidden="true"><CartNumber value={quantity}/></b>}</button>}
        <button ref={menuButton} className="menu-button" onClick={()=>setMenu(!menu)} aria-label={menu?'بستن فهرست':'باز کردن فهرست'} aria-expanded={menu} aria-controls={menuId}><Icon name={menu?'x':'menu'}/></button>
      </div>
      <nav ref={navigation} id={menuId} aria-label="فهرست اصلی" className={menu?'nav-links open':'nav-links'}>
        {products.length>0&&<button onClick={reset}>همه کالاها</button>}
        {categories.length>0&&<button onClick={()=>{setMenu(false);scrollToSection('categories')}}>دسته‌بندی‌ها</button>}
        {products.some(reduced)&&<button onClick={()=>{clearFilters();setSpecial(true);setQuery('');scrollProducts()}}>کالاهای تخفیف‌دار</button>}
        <button onClick={()=>{if(menu)menuButton.current?.focus();setInfo(guide);setMenu(false)}}>{guide}</button>
        {(inquiryMode||articles.length>0)&&<button onClick={()=>{setMenu(false);scrollToSection('news')}}>اخبار و راهنما</button>}
      </nav>
    </div></header>
    <main>
      {checkoutOpen&&pendingOrder&&<div className="pending-order section"><p role="status">نتیجه آخرین سفارش شما هنوز مشخص نیست.</p><button type="button" onClick={startCheckout}>بررسی سفارش</button></div>}
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-photo" aria-hidden="true"/><div className="hero-overlay" aria-hidden="true"/>
        <div className="hero-content">
          <div className="hero-intro">
            <h1 id="hero-title">قطعه مناسب<br/><em>خودروی شما</em></h1>
            {products.length?<><p>{vehicles.length?'خودرو را انتخاب یا نام قطعه را جست‌وجو کنید.':'نام یا کد کالا را جست‌وجو کنید.'}</p><button className="hero-browse" onClick={reset}><Icon name="dashboard" size={17}/>دیدن کالاها</button></>:<p>کاتالوگ فروشگاه در حال تکمیل است.</p>}
          </div>
          {vehicles.length>0&&<div className="vehicle-finder"><h2 className="finder-title"><Icon name="car"/>یافتن قطعه با مدل خودرو</h2><form className="finder-controls" onSubmit={findVehicle}>
            <Select label="برند خودرو" value={brand} placeholder="برند خودرو" required allowClear clearLabel="انتخاب دوباره برند" onValueChange={value=>{setBrand(value);setModel('')}} options={[...new Set(vehicles.map(v=>v.brand))].map(value=>({value,label:value}))}/>
            <Select label="مدل خودرو" value={model} disabled={!brand} placeholder={brand?'مدل خودرو':'ابتدا برند'} required allowClear clearLabel="انتخاب دوباره مدل" onValueChange={setModel} options={vehicles.filter(v=>v.brand===brand).map(v=>({value:v.model,label:v.model}))}/>
            <button className="finder-submit">نمایش قطعات</button>
          </form></div>}
        </div>
      </section>
      {categories.length>0&&<section className="section categories-section" id="categories"><div className="section-heading"><h2 tabIndex={-1}>دسته‌بندی کالاها</h2></div><div className="category-grid">{categories.map(item=><button className="category-card" key={item.id} onClick={()=>browseCategory(item.title)}><span className={`category-symbol symbol-${item.icon}`}><Icon name={categoryIcon(item.icon)} size={32}/></span><span><strong>{item.title}</strong><small>{formatPrice(item.count)} کالا</small></span></button>)}</div></section>}
      {products.length>0&&<section className="products-section" id="products"><div className="section products-inner">
        <div className="section-heading">
          <h2 ref={catalogHeading} tabIndex={-1}>{favoritesOnly?'کالاهای نشان‌شده':special?'کالاهای تخفیف‌دار':'کالاهای فروشگاه'}</h2>
          <button aria-pressed={favoritesOnly} className="saved-filter" onClick={()=>setFavoritesOnly(!favoritesOnly)}>
            <Icon name="heart" size={17}/>نشان‌شده‌ها{favorites.length>0&&` (${formatPrice(favorites.length)})`}
          </button>
        </div>
        <div className="filter-pills catalog-filters" ref={categoryBar} role="group" aria-label="فیلتر دسته‌بندی">
          <button aria-pressed={category===null} onClick={()=>setCategory(null)}>همه</button>
          {categories.map(item=><button aria-pressed={category===item.title} onClick={()=>setCategory(item.title)} key={item.id}>{item.title}</button>)}
        </div>
        <div className="catalog-toolbar">
          <div className="catalog-count"><span role="status">{formatPrice(visible.length)} کالا{vehicle&&` برای ${vehicle}`}</span>{vehicle&&<button onClick={()=>{clearVehicle();focusCatalog()}}><Icon name="x" size={15}/>حذف فیلتر خودرو</button>}{special&&<button onClick={()=>{setSpecial(false);focusCatalog()}}><Icon name="x" size={15}/>حذف فیلتر تخفیف</button>}</div>
          <label><Icon name="filter" size={18}/><span>مرتب‌سازی</span>
            <Select label="مرتب‌سازی کالاها" value={sortOptions.some(option=>option.value===sort)?sort:'default'} onValueChange={setSort} options={sortOptions}/>
          </label>
        </div>
        <p className="catalog-demo">{inquiryMode?'برای استعلام قیمت روز و موجودی، تماس بگیرید.':settings.demo?'قیمت، موجودی، سازگاری و عکس کالاها نمونه‌اند.':checkoutOpen?'عکس کالاها نمونه است.':'ثبت سفارش هنوز آغاز نشده است؛ عکس کالاها نمونه است.'}</p>
        <div className="product-grid">{visible.map(product=>{
          const badge=inquiryMode&&settings.demo?'':!product.stock?'ناموجود':product.label==='نمونه'?'':product.label
          const favorite=favorites.includes(product.id)
          return <article className="product-card" key={product.id}>
            <div className={`product-image bg-${product.color}`}>{badge&&<span className="product-label">{badge}</span>}<button className={favorite?'heart active':'heart'} onClick={event=>toggleCard(product.id,event.currentTarget)} aria-label={`نشان کردن ${product.name}`} aria-pressed={favorite}><Icon name="heart" size={19}/></button><button className="product-visual-button" onClick={()=>setDetail(product)} aria-label={`مشخصات ${product.name}`}><ProductImage product={product}/></button></div>
            <div className="product-info"><small>{product.brand} · <bdi dir="ltr" className={product.sku.length>18?undefined:'code'}>{product.sku}</bdi></small><h3><button className="product-title" onClick={()=>setDetail(product)}><Mixed text={product.name}/></button></h3><div className="price-row">{product.price!==null&&<p>{reduced(product)&&<del>{formatPrice(product.oldPrice!)} تومان</del>}<strong>{formatPrice(product.price)} <small>تومان</small></strong></p>}{inquiryMode&&<InquiryLink phone={contactPhone}/>}{checkoutOpen&&product.price!==null&&<CartButton disabled={!product.stock} onAdd={()=>add(product)} aria-label={`افزودن به سبد، ${product.name}`}><Icon name="cart" size={18}/><span>افزودن به سبد</span></CartButton>}</div></div>
          </article>
        })}{!visible.length&&<div className="empty-products"><p>{favoritesOnly&&!favorites.length?'هنوز کالایی نشان نکرده‌اید؛ برای نشان کردن، قلب روی عکس کالا را بزنید.':'کالایی با این انتخاب پیدا نشد.'}</p><button onClick={reset}>نمایش همه کالاها</button></div>}</div>
      </div></section>}
      {(inquiryMode||articles.length>0)&&<section className="section shop-news" id="news"><div className="section-heading"><h2 tabIndex={-1}>اخبار و راهنمای خودرو</h2></div>
        {articles.length?<div className="shop-news-grid">{articles.map(item=><article key={item.id}><h3><button type="button" onClick={()=>setArticle(item)}><Mixed text={item.title}/></button></h3>{item.summary&&<p><Mixed text={item.summary}/></p>}</article>)}</div>:<p>راهنما و خبرهای تازه در این بخش منتشر می‌شوند.</p>}
      </section>}
    </main>
    <footer><div className="footer-main section">
      <div className="footer-brand"><Logo light/>{contactPhone&&<a className="footer-contact" href={`tel:${contactPhone}`} dir="ltr">{persianDigits(contactPhone)}</a>}</div>
      <div><strong>فروشگاه</strong>{['درباره ما','تماس با ما'].map(title=><button key={title} onClick={openInfo(title)}>{title}</button>)}</div>
      <div><strong>راهنمای خرید</strong>{['روش‌های پرداخت','ارسال سفارش','شرایط بازگشت'].map(title=><button key={title} onClick={openInfo(title)}>{title}</button>)}</div>
      {(settings.newsletterOpen??checkoutOpen)&&<div className="newsletter"><strong>خبرهای فروشگاه</strong>{subscribed?<p ref={subscribedNote} role="status" tabIndex={-1}>شماره شما ثبت شد؛ ارسال پیامک هنوز فعال نیست.</p>:<><p>شماره شما برای خبرهای آینده ثبت می‌شود؛ ارسال پیامک هنوز فعال نیست.</p><form onSubmit={subscribe}><label className="newsletter-phone"><input ref={phoneInput} type="tel" dir="ltr" value={phone} readOnly={subscribing} required onChange={e=>{setPhone(e.target.value);if(subscriptionError)setSubscriptionError(phoneIssue(e.target.value))}} onBlur={()=>{if(phone)setSubscriptionError(phoneIssue(phone))}} aria-invalid={Boolean(subscriptionError)||undefined} aria-describedby={subscriptionError?'newsletter-error':undefined} placeholder="۰۹۱۲۳۴۵۶۷۸۹" autoComplete="tel" aria-label="موبایل خبرنامه" maxLength={30}/><ActionButton pending={subscribing} pendingLabel="ثبت…" disabled={!consent} aria-label="ثبت شماره خبرنامه">ثبت</ActionButton></label><label className="consent"><input type="checkbox" disabled={subscribing} checked={consent} onChange={e=>setConsent(e.target.checked)} required/>با ثبت شماره برای خبرهای فروشگاه موافقم.</label>{subscriptionError&&<p className="form-error" id="newsletter-error" role="alert">{subscriptionError}</p>}</form></>}</div>}
    </div><div className="footer-bottom section">© {new Date().toLocaleDateString('fa-IR',{year:'numeric'})} هامان پارت</div></footer>
    {checkoutOpen&&<CartDrawer open={cartOpen} items={cart} products={products} settings={settings} setCart={setCart} pendingOrder={pendingOrder} onClose={()=>setCartOpen(false)} onBrowse={scrollProducts} onCheckout={startCheckout} onRecover={startCheckout} onInspect={setDetail}/>}
    {checkoutOpen&&checkoutItems&&<CheckoutDialog returnFocusRef={cartButton} demo={settings.demo} products={products} items={checkoutItems} user={user} onClose={closeCheckout} onConflict={onRefresh} onCart={()=>{closeCheckout();setCartOpen(true)}} onAccount={onAccount} onComplete={submitted=>{ordered.current=true;setPendingOrder(hasPendingOrder());setCart(current=>current.map(item=>({...item,quantity:item.quantity-(submitted.find(ordered=>ordered.productId===item.productId)?.quantity||0)})).filter(item=>item.quantity>0));onRefresh()}}/>}
    {detail&&<ProductDetail key={detail.id} product={detail} checkoutOpen={checkoutOpen} demo={settings.demo&&!inquiryMode} inquiryPhone={inquiryMode?contactPhone:undefined} inCart={cart.find(item=>item.productId===detail.id)?.quantity||0} cartFull={cart.length>=50&&!cart.some(item=>item.productId===detail.id)} saved={favorites.includes(detail.id)} onFavorite={()=>toggleFavorite(detail.id)} onAdd={amount=>add(detail,amount,false)} onClose={()=>setDetail(null)} onCart={()=>setCartOpen(true)} returnFocusRef={catalogHeading}/>}
    {article&&<Modal title={article.title} onClose={()=>setArticle(null)}><div className="info-copy news-body"><Mixed text={article.body}/></div></Modal>}
    {info&&<Modal title={info} onClose={()=>setInfo('')}><div className="info-copy">{contact?<>{contactPhone&&<p>شماره تماس <a dir="ltr" href={`tel:${contactPhone}`}>{persianDigits(contactPhone)}</a></p>}{settings.contactEmail&&<p>ایمیل <a dir="ltr" href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a></p>}{settings.contactAddress&&<p>{settings.contactAddress}</p>}</>:information(info,settings).map(text=><p key={text}>{text}</p>)}</div></Modal>}
  </div>
}
