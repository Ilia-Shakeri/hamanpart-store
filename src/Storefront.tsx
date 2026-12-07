import { useEffect, useId, useMemo, useRef, useState, type Dispatch, type SetStateAction, type FormEvent } from 'react'
import { api, json, normalize } from './api'
import { Modal } from './Modal'
import { ProductImage } from './ProductImage'
import { Select } from './Select'
import { ActionButton, CartButton, useActionFeedback } from './ActionButton'
import { CheckoutDialog, hasPendingOrder } from './CommerceDialogs'
import { Icon, Logo, formatPrice, categoryIcon } from './ui'
import type { CartItem, Catalog, Product, User } from './types'
import { phoneIssue } from './customer-validation'
import CartDrawer from './CartDrawer'
import { CartNumber } from './cart-motion'
import ProductDetail from './ProductDetail'

type Props = {catalog: Catalog; cart: CartItem[]; setCart: Dispatch<SetStateAction<CartItem[]>>; user: User | null; onAccount:()=>void; onRefresh:()=>void; notify:(message:string)=>void}
const information: Record<string, string[]> = {
  'درباره ما': ['هامان پارت برای انتخاب لوازم مصرفی خودرو طراحی شده است: جست‌وجوی کالا، بررسی مشخصات، ساخت سبد و پیگیری سفارش در یک مسیر.', 'این نسخه، محیط بررسی فروشگاه است. نام و قیمت و موجودی کالاها نمونه‌اند و پیش از فروش عمومی باید توسط فروشنده تأیید شوند.'],
  'تماس با ما': ['شماره تماس، نشانی فروشگاه و ساعت پاسخ‌گویی هنوز توسط مالک تعیین نشده‌اند.', 'اطلاعات تماس پس از تأیید مالک، در تنظیمات فروشگاه ثبت می‌شوند.'],
  'روش‌های پرداخت': ['درگاه پرداخت هنوز انتخاب نشده است. در این نسخه وجهی دریافت نمی‌شود.', 'پس از ثبت، وضعیت سفارش «در انتظار پرداخت» است. تأیید پرداخت فقط پس از بررسی مدیر ثبت می‌شود.'],
  'ارسال سفارش': ['روش حمل، محدوده پوشش و زمان تحویل هنوز تعیین نشده‌اند.', 'هزینه نمایش‌داده‌شده نمونه است. شرایط نهایی ارسال پیش از آغاز فروش عمومی اعلام می‌شوند.'],
  'شرایط بازگشت': ['سیاست نهایی بازگشت کالا هنوز توسط مالک تأیید نشده است.', 'پیش از خرید واقعی، شرایط بازگشت، وضعیت بسته‌بندی و راه ثبت درخواست در همین بخش اعلام می‌شوند.'],
  'فرصت‌های شغلی': ['فعلاً موقعیت شغلی فعالی برای فروشگاه ثبت نشده است.'],
  'مجله خودرو': ['انتخاب قطعه را با مشخصات دفترچه خودرو و کد فنی قطعه تطبیق دهید. نام مدل به‌تنهایی برای تشخیص سازگاری کافی نیست.', 'در صفحه هر کالا، کد محصول، توضیح و فهرست خودروها را ببینید. اطلاعات سازگاری این نسخه نمونه است؛ تأیید نهایی پیش از فروش لازم است.', 'برای سرویس دوره‌ای، تاریخ و کارکرد آخرین سرویس را ثبت کنید و برنامه پیشنهادی سازنده خودرو را دنبال کنید.'],
}
function savedFavorites(): number[] { try {const value=JSON.parse(localStorage.getItem('autokala.favorites.v1')||'[]');return Array.isArray(value)?[...new Set<number>(value.filter((id:unknown):id is number=>Number.isSafeInteger(id)&&Number(id)>0&&Number(id)<=2147483647))]:[]}catch{return []} }

function scrollToSection(id:string) {
  const section=document.getElementById(id)
  section?.querySelector<HTMLElement>('h2[tabindex="-1"]')?.focus({preventScroll:true})
  section?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'})
}

export default function Storefront({catalog,cart,setCart,user,onAccount,onRefresh,notify}:Props) {
  const {products,categories,vehicles,settings}=catalog
  const checkoutOpen=settings.checkoutOpen!==false
  const [category,setCategory]=useState<string | null>(null)
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState('default')
  const [special,setSpecial]=useState(false)
  const [favoritesOnly,setFavoritesOnly]=useState(false)
  const [favorites,setFavorites]=useState(()=>savedFavorites().filter(id=>products.some(product=>product.id===id)))
  const [menu,setMenu]=useState(false)
  const menuId=useId()
  const menuButton=useRef<HTMLButtonElement>(null)
  const navigation=useRef<HTMLElement>(null)
  const [cartOpen,setCartOpen]=useState(false)
  const cartButton=useRef<HTMLButtonElement>(null)
  const [checkoutItems,setCheckoutItems]=useState<CartItem[] | null>(null)
  const [detailId,setDetailId]=useState<number | null>(null)
  const [info,setInfo]=useState('')
  const [brand,setBrand]=useState('')
  const [model,setModel]=useState('')
  const [year,setYear]=useState('')
  const [vehicle,setVehicle]=useState('')
  const [vehicleYear,setVehicleYear]=useState('')
  const [phone,setPhone]=useState('')
  const [consent,setConsent]=useState(false)
  const [subscribing,setSubscribing]=useState(false)
  const [subscriptionError,setSubscriptionError]=useState('')
  const subscription = useActionFeedback()
  const detail=products.find(product=>product.id===detailId)
  const setDetail=(product:Product | null)=>setDetailId(product?.id ?? null)
  useEffect(()=>{setFavorites(current=>current.filter(id=>products.some(product=>product.id===id)))},[products])
  useEffect(()=>{if(detailId!==null&&!detail)setDetailId(null)},[detailId,detail])
  useEffect(()=>{
    if(!menu)return
    const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();setMenu(false);menuButton.current?.focus()}}
    const closeOutside=(event:PointerEvent)=>{if(event.target instanceof Node&&!navigation.current?.contains(event.target)&&!menuButton.current?.contains(event.target))setMenu(false)}
    const desktop=window.matchMedia('(min-width: 761px)')
    const closeDesktop=()=>{if(desktop.matches)setMenu(false)}
    document.addEventListener('keydown',closeOnEscape);document.addEventListener('pointerdown',closeOutside);desktop.addEventListener('change',closeDesktop)
    return()=>{document.removeEventListener('keydown',closeOnEscape);document.removeEventListener('pointerdown',closeOutside);desktop.removeEventListener('change',closeDesktop)}
  },[menu])
  const scrollProducts = () => {setMenu(false);scrollToSection('products')}
  const clearFilters = () => {setCategory(null);setSpecial(false);setFavoritesOnly(false);setVehicle('');setVehicleYear('')}
  const reset = () => {clearFilters();setQuery('');setSort('default');scrollProducts()}
  const browseCategory = (title:string) => {clearFilters();setCategory(title);setQuery('');scrollProducts()}
  const visible = useMemo(() => {
    const words=normalize(query).split(' ').filter(Boolean)
    const result=products.filter(p=>(category===null||p.category===category)&&(!special||(p.oldPrice||0)>p.price)&&(!favoritesOnly||favorites.includes(p.id))&&(!vehicle||p.vehicles.includes(vehicle))&&words.every(word=>normalize(`${p.name} ${p.brand} ${p.sku} ${p.description}`).includes(word)))
    if(sort==='low')result.sort((a,b)=>a.price-b.price)
    if(sort==='high')result.sort((a,b)=>b.price-a.price)
    if(sort==='stock')result.sort((a,b)=>b.stock-a.stock)
    return result
  },[products,category,special,favoritesOnly,favorites,vehicle,query,sort])
  const toggleFavorite = (id:number) => {const next=favorites.includes(id)?favorites.filter(n=>n!==id):[...favorites,id];setFavorites(next);try{localStorage.setItem('autokala.favorites.v1',JSON.stringify(next))}catch{/* Favorites still work for the current visit. */}}
  const add = (product:Product, amount=1, announce=true) => {
    if(!Number.isInteger(amount)||amount<1||amount>99)return false
    const count=cart.find(item=>item.productId===product.id)?.quantity||0
    if(!count&&cart.length>=50){notify('سبد حداکثر ۵۰ کالای متفاوت می‌پذیرد. ابتدا یک کالا را حذف کنید.');return false}
    if(count+amount>product.stock||count+amount>99){notify('بیش از موجودی کالا نمی‌توان به سبد افزود.');return false}
    setCart(current=>{const existing=current.find(item=>item.productId===product.id);if(existing&&(existing.quantity+amount>product.stock||existing.quantity+amount>99)||!existing&&current.length>=50)return current;return existing?current.map(item=>item.productId===product.id?{...item,quantity:item.quantity+amount}:item):[...current,{productId:product.id,quantity:amount}]});if(announce)notify('کالا به سبد اضافه شد.');return true
  }
  const quantity=cart.reduce((n,item)=>n+item.quantity,0)
  const pendingOrder=hasPendingOrder()
  const subscribe=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(subscribing)return;const issue=phoneIssue(phone);setSubscriptionError(issue);if(issue){event.currentTarget.querySelector<HTMLInputElement>('input')?.focus();return}subscription.clear();setSubscribing(true);try{await api('/subscribe',{method:'POST',body:json({phone,consent})});setPhone('');setConsent(false);subscription.complete();notify('شماره برای خبرهای فروشگاه ثبت شد. ارسال پیامک هنوز فعال نیست.')}catch(e){notify((e as Error).message)}finally{setSubscribing(false)}}
  const contact=info==='تماس با ما' && (settings.contactPhone||settings.contactEmail||settings.contactAddress)
  const informationText=info==='ارسال سفارش'&&settings.shippingPolicy ? [settings.shippingPolicy]
    : info==='شرایط بازگشت'&&settings.returnsPolicy ? [settings.returnsPolicy]
    : settings.demo ? information[info]
    : ({
        'درباره ما':['هامان پارت فروشگاه لوازم مصرفی خودرو است. مشخصات و کد فنی کالاها را در کاتالوگ ببینید.'],
        'روش‌های پرداخت':['پرداخت آنلاین و ثبت سفارش هنوز فعال نیست.'],
        'ارسال سفارش':['شرایط ارسال این فروشگاه هنوز منتشر نشده است.'],
        'تماس با ما':['اطلاعات تماس هنوز منتشر نشده است.'],
        'شرایط بازگشت':['شرایط بازگشت هنوز منتشر نشده است.'],
        'مجله خودرو':[information['مجله خودرو'][0],information['مجله خودرو'][2]],
      } as Record<string,string[]>)[info] || information[info]
  return <div className="storefront" dir="rtl">
    <a className="skip-link" href="#products" onClick={event=>{event.preventDefault();scrollProducts()}}>رفتن به کالاها</a>
    <div className="announcement" role="region" aria-label="وضعیت سفارش"><span><Icon name={settings.demo?'shield':'orders'} size={16}/>{!checkoutOpen?'پیش از آغاز فروش · ثبت سفارش فعلاً بسته است':'نسخه آزمایشی · ثبت سفارش بدون پرداخت'}</span>{settings.contactPhone&&<span dir="ltr" className="announcement-left">{settings.contactPhone}</span>}</div>
    <header className="main-header"><div className="nav-shell">
      <Logo/>
      <form className="header-search" role="search" aria-label="جست‌وجوی فروشگاه" onSubmit={event=>{event.preventDefault();clearFilters();scrollProducts()}}>
        <Icon name="search" size={20}/><input type="search" aria-label="جست‌وجو در فروشگاه" placeholder="نام قطعه، برند یا کد فنی" value={query} onChange={event=>setQuery(event.target.value)}/><button type="submit" aria-label="جست‌وجو"><span>جست‌وجو</span><Icon name="arrow" size={17}/></button>
      </form>
      <div className="nav-actions"><button className="icon-btn" onClick={()=>{setMenu(false);onAccount()}} aria-label={user?'حساب کاربری':checkoutOpen?'ورود و ثبت‌نام':'ورود و پیگیری سفارش'}><Icon name="user"/><span className="account-copy">{user?'حساب کاربری':checkoutOpen?'ورود و ثبت‌نام':'ورود و پیگیری سفارش'}</span></button>{checkoutOpen&&<button ref={cartButton} className="cart-button" onClick={()=>{setMenu(false);setCartOpen(true)}} aria-label={`سبد خرید، ${quantity} کالا`}><Icon name="bag"/><span className="cart-copy">سبد خرید</span>{quantity>0&&<b aria-hidden="true"><CartNumber value={quantity}/></b>}</button>}<button ref={menuButton} className="menu-button" onClick={()=>setMenu(!menu)} aria-label={menu?'بستن فهرست':'باز کردن فهرست'} aria-expanded={menu} aria-controls={menuId}><Icon name={menu?'x':'menu'}/></button></div>
      <nav ref={navigation} id={menuId} aria-label="فهرست اصلی" className={menu?'nav-links open':'nav-links'}><button onClick={reset}><Icon name="store" size={16}/>فروشگاه</button><button onClick={()=>{setMenu(false);scrollToSection('categories')}}><Icon name="grid" size={16}/>دسته‌بندی‌ها</button><button onClick={()=>{clearFilters();setSpecial(true);setQuery('');scrollProducts()}}><Icon name="spark" size={16}/>پیشنهاد ویژه</button><button onClick={()=>{if(menu)menuButton.current?.focus();setInfo('مجله خودرو');setMenu(false)}}><Icon name="book" size={16}/>مجله خودرو</button></nav>
    </div></header>
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-photo" aria-hidden="true"/><div className="hero-overlay" aria-hidden="true"/>
        <div className="hero-content">
          <div className="hero-intro">
            <p className="eyebrow"><Icon name="car" size={17}/>لوازم مصرفی خودرو</p>
            <h1 id="hero-title">قطعه مناسب<br/><em>برای خودروی تو</em></h1>
            <p>با مدل خودرو یا کد فنی، قطعه مورد نیازت را پیدا کن و مشخصاتش را پیش از سفارش ببین.</p>
            <button className="hero-browse" onClick={reset}><Icon name="grid" size={17}/>دیدن کاتالوگ<span>{formatPrice(products.length)} کالا</span><Icon name="arrow" size={16}/></button>
          </div>
          <div className="vehicle-finder"><div className="finder-title"><span><Icon name="car"/>قطعه مناسب خودروی من</span><small>سال ساخت فقط راهنمای بررسی است</small></div><form className="finder-controls" onSubmit={e=>{e.preventDefault();if(!model){notify('ابتدا برند و مدل خودرو را انتخاب کنید.');return}clearFilters();setVehicle(model);setVehicleYear(year);setQuery('');scrollProducts()}}><Select label="برند خودرو" value={brand} placeholder="برند خودرو" required allowClear clearLabel="انتخاب دوباره برند" onValueChange={value=>{setBrand(value);setModel('');setYear('')}} options={[...new Set(vehicles.map(v=>v.brand))].map(value=>({value,label:value}))}/><Select label="مدل خودرو" value={model} disabled={!brand} placeholder={brand?'مدل خودرو':'اول برند خودرو'} required allowClear clearLabel="انتخاب دوباره مدل" onValueChange={value=>{setModel(value);setYear('')}} options={vehicles.filter(v=>v.brand===brand).map(v=>({value:v.model,label:v.model}))}/><Select label="سال ساخت" value={year} disabled={!model} placeholder="سال ساخت، فقط راهنما" allowClear clearLabel="بدون سال ساخت" onValueChange={setYear} options={(vehicles.find(v=>v.model===model)?.years||[]).map(y=>({value:String(y),label:formatPrice(y).replace(/٬/g,'')}))}/><button className="finder-submit">نمایش قطعات<Icon name="arrow" size={18}/></button></form></div>
        </div>
      </section>
      <section className="trust-strip"><div><span><Icon name="shield"/></span><p><strong>مشخصات روشن</strong><small>برند، کد و توضیح هر کالا</small></p></div><div><span><Icon name="truck"/></span><p><strong>ارسال سفارش</strong><small>{settings.shippingMethod||'روش ارسال در انتظار تنظیم'}</small></p></div><div><span><Icon name="orders"/></span><p><strong>پیگیری خرید</strong><small>{checkoutOpen?'رسید با کلید اختصاصی':'پیگیری سفارش‌های پیشین'}</small></p></div><div><span><Icon name="car"/></span><p><strong>انتخاب دقیق</strong><small>بررسی مشخصات و سازگاری</small></p></div></section>
      <section className="section categories-section" id="categories"><div className="section-heading"><div><span>دسته‌بندی محصولات</span><h2 tabIndex={-1}>هر چیزی که خودرو نیاز داره</h2></div><button className="text-link" onClick={reset}>مشاهده همه<Icon name="arrow" size={18}/></button></div><div className="category-grid">{categories.map(item=><button className="category-card" key={item.id} onClick={()=>browseCategory(item.title)}><span className={`category-symbol symbol-${item.icon}`}><Icon name={categoryIcon(item.icon)} size={32}/></span><span><strong>{item.title}</strong><small>{formatPrice(item.count)} کالا</small></span><Icon name="arrow" size={18}/></button>)}</div></section>
      <section className="products-section" id="products"><div className="section products-inner"><div className="section-heading"><div><span>انتخاب با مشخصات کامل</span><h2 tabIndex={-1}>{favoritesOnly?'کالاهای نشان‌شده':special?'پیشنهادهای فروشگاه':'کالاهای فروشگاه'}</h2></div><div className="product-tools"><label className="search-field"><Icon name="search" size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} aria-label="جست‌وجوی کالا" placeholder="نام قطعه، برند یا کد کالا" type="search"/></label><button className="text-link" onClick={reset}>همه محصولات<Icon name="arrow" size={18}/></button></div></div><div className="filter-pills catalog-filters"><button aria-pressed={category===null} className={category===null?'active':''} onClick={()=>setCategory(null)}><Icon name="grid" size={15}/>همه</button>{categories.map(item=><button aria-pressed={category===item.title} className={category===item.title?'active':''} onClick={()=>setCategory(item.title)} key={item.id}>{item.title}</button>)}<button aria-pressed={favoritesOnly} className={favoritesOnly?'active':''} onClick={()=>setFavoritesOnly(!favoritesOnly)}><Icon name="heart" size={15}/>نشان‌شده‌ها ({formatPrice(favorites.length)})</button></div><div className="catalog-toolbar"><div className="catalog-count"><span role="status">{formatPrice(visible.length)} کالا{vehicle&&<> · {vehicle}{vehicleYear&&`، سال ${formatPrice(Number(vehicleYear)).replace(/٬/g,'')}`}</>}</span>{vehicle&&<button onClick={()=>{setVehicle('');setVehicleYear('')}} aria-label="حذف فیلتر خودرو"><Icon name="x" size={15}/></button>}{special&&<button className="clear-offers" onClick={()=>setSpecial(false)}><Icon name="x" size={15}/>حذف فیلتر پیشنهاد</button>}</div><label>چیدمان <Select label="چیدمان کالاها" value={sort} onValueChange={setSort} options={[{value:'default',label:'پیشنهاد فروشگاه'},{value:'low',label:'ارزان‌تر'},{value:'high',label:'گران‌تر'},{value:'stock',label:'موجودی بیشتر'}]}/></label></div>{settings.demo&&<p className="catalog-demo">قیمت، موجودی و سازگاری کالاها نمونه‌اند.</p>}<div className="product-grid">{visible.map(product=><article className="product-card" key={product.id}><div className={`product-image bg-${product.color}`}><small className="product-image-note">عکس نمونه</small><span className="product-label">{product.stock?product.label||'مشخصات کالا':'ناموجود'}</span><button className={favorites.includes(product.id)?'heart active':'heart'} onClick={()=>toggleFavorite(product.id)} aria-label={`${favorites.includes(product.id)?'حذف نشان':'نشان کردن'} ${product.name}`} aria-pressed={favorites.includes(product.id)}><Icon name="heart" size={19}/></button><button className="product-visual-button" onClick={()=>setDetail(product)} aria-label={`مشخصات ${product.name}`}><ProductImage product={product}/></button></div><div className="product-info"><small>{product.brand} · <bdi dir="ltr">{product.sku}</bdi></small><h3><button className="product-title" onClick={()=>setDetail(product)}>{product.name}</button></h3><div className="price-row"><p>{!!product.oldPrice&&product.oldPrice>product.price&&<del>{formatPrice(product.oldPrice)}</del>}<strong>{formatPrice(product.price)} <small>تومان</small></strong></p>{checkoutOpen&&<CartButton disabled={!product.stock} onAdd={()=>add(product)} aria-label={`افزودن ${product.name} به سبد`}><Icon name="cart" size={18}/><span>افزودن به سبد</span></CartButton>}</div></div></article>)}{!visible.length&&<div className="empty-products"><p>{products.length?'کالایی با این انتخاب پیدا نشد. نام کوتاه‌تر یا دسته دیگری را امتحان کنید.':'کاتالوگ فروشگاه در حال تکمیل است.'}</p>{products.length>0&&<button onClick={reset}><Icon name="refresh" size={17}/>نمایش همه کالاها</button>}</div>}</div></div></section>
      <section className="section promo"><div><span>پیش از سفر، یک بررسی کوتاه</span><h2>سرویس بعدی رو<br/>به‌موقع انجام بده.</h2><p>روغن، فیلتر و قطعات مصرفی را با مشخصات خودرو مقایسه کن.</p><button onClick={()=>{const service=categories.find(item=>item.icon==='oil');if(service)browseCategory(service.title);else reset()}}>دیدن لوازم سرویس<Icon name="arrow" size={18}/></button></div><div className="promo-rings" aria-hidden="true"><i/><i/><span><Icon name="spark" size={52}/></span></div></section>
    </main>
    <footer><div className="footer-main section"><div className="footer-brand"><Logo light/><p>انتخاب لوازم مصرفی خودرو؛<br/>از مشخصات کالا تا پیگیری سفارش.</p></div><div><strong>هامان پارت</strong>{['درباره ما','تماس با ما','فرصت‌های شغلی'].map(title=><button key={title} onClick={()=>setInfo(title)}>{title}</button>)}</div><div><strong>راهنمای خرید</strong>{['روش‌های پرداخت','ارسال سفارش','شرایط بازگشت'].map(title=><button key={title} onClick={()=>setInfo(title)}>{title}</button>)}</div>{checkoutOpen&&<div className="newsletter"><strong>خبرهای فروشگاه</strong><p>شماره برای اطلاع‌رسانی آینده ثبت می‌شود؛ پیامک فعلاً فعال نیست.</p><form onSubmit={subscribe}><label className="newsletter-phone"><input value={phone} disabled={subscribing} required onChange={e=>{subscription.clear();setPhone(e.target.value);if(subscriptionError)setSubscriptionError(phoneIssue(e.target.value))}} onBlur={()=>{if(phone)setSubscriptionError(phoneIssue(phone))}} aria-invalid={Boolean(subscriptionError)||undefined} aria-describedby={subscriptionError?'newsletter-error':undefined} placeholder="شماره موبایل با ۰۹" inputMode="tel" autoComplete="tel" aria-label="موبایل خبرنامه" maxLength={30}/><ActionButton pending={subscribing} done={subscription.done} doneLabel="ثبت شد" pendingLabel="ثبت…" disabled={!consent} aria-label="ثبت شماره خبرنامه"><Icon name="arrow"/></ActionButton></label><label className="consent"><input type="checkbox" disabled={subscribing} checked={consent} onChange={e=>setConsent(e.target.checked)} required/>با ثبت شماره برای خبرهای فروشگاه موافقم.</label>{subscriptionError&&<p className="form-error" id="newsletter-error" role="alert">{subscriptionError}</p>}</form></div>}</div><div className="footer-bottom section"><span>© {new Date().toLocaleDateString('fa-IR',{year:'numeric'})} هامان پارت{settings.demo&&' · نسخه آزمایشی'}</span><span>قطعه درست، انتخاب روشن</span></div></footer>
    {checkoutOpen&&<CartDrawer open={cartOpen} items={cart} products={products} settings={settings} setCart={setCart} pendingOrder={pendingOrder} onClose={()=>setCartOpen(false)} onBrowse={scrollProducts} onCheckout={()=>{setCheckoutItems(cart.map(item=>({...item})));setCartOpen(false)}} onRecover={()=>{setCheckoutItems(cart.map(item=>({...item})));setCartOpen(false)}} onInspect={setDetail}/>}
    {checkoutOpen&&checkoutItems&&<CheckoutDialog returnFocusRef={cartButton} demo={settings.demo} products={products} items={checkoutItems} user={user} onClose={()=>setCheckoutItems(null)} onComplete={submitted=>{setCart(current=>current.map(item=>({...item,quantity:item.quantity-(submitted.find(ordered=>ordered.productId===item.productId)?.quantity||0)})).filter(item=>item.quantity>0));onRefresh()}}/>}
    {detail&&<ProductDetail key={detail.id} product={detail} checkoutOpen={checkoutOpen} demo={settings.demo} inCart={cart.find(item=>item.productId===detail.id)?.quantity||0} cartFull={cart.length>=50&&!cart.some(item=>item.productId===detail.id)} saved={favorites.includes(detail.id)} onFavorite={()=>toggleFavorite(detail.id)} onAdd={amount=>add(detail,amount,false)} onClose={()=>setDetail(null)} onCart={()=>setCartOpen(true)}/>}
    {info&&<Modal title={info} onClose={()=>setInfo('')}><div className="info-copy">{contact?<>{settings.contactPhone&&<p>شماره تماس <a dir="ltr" href={`tel:${settings.contactPhone}`}>{settings.contactPhone}</a></p>}{settings.contactEmail&&<p>ایمیل <a dir="ltr" href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a></p>}{settings.contactAddress&&<p>{settings.contactAddress}</p>}</>:informationText?.map(text=><p key={text}>{text}</p>)}</div></Modal>}
  </div>
}
