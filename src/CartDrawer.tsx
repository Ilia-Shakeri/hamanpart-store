import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Modal } from './Modal'
import { Mixed } from './Mixed'
import { ProductImage } from './ProductImage'
import { Icon, formatPrice } from './ui'
import { CartNumber, cartMotionAllowed, useCartRowsMotion } from './cart-motion'
import type { CartItem, Product, Settings } from './types'
import './cart.css'

type Props={open:boolean;items:CartItem[];products:Product[];settings:Settings;setCart:Dispatch<SetStateAction<CartItem[]>>;pendingOrder:boolean;onClose:()=>void;onBrowse:()=>void;onCheckout:()=>void;onRecover:()=>void;onInspect:(product:Product)=>void}

export default function CartDrawer({open,items,products,settings,setCart,pendingOrder,onClose,onBrowse,onCheckout,onRecover,onInspect}:Props){
  const [present,setPresent]=useState(open)
  const panel=useRef<HTMLDivElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const undoButton=useRef<HTMLButtonElement>(null)
  const restoreFocus=useRef<number|null>(null)
  const browseAfterClose=useRef(false)
  const [removed,setRemoved]=useState<{item:CartItem;name:string;index:number}|null>(null)
  const [notice,setNotice]=useState('')
  const motion=useRef<Animation[]>([])
  const revision=items.map(item=>`${item.productId}:${item.quantity}`).join('|')
  const captureRows=useCartRowsMotion(list,revision,present)
  useLayoutEffect(()=>{
    if(open&&!present){setPresent(true);return}
    const surface=panel.current
    if(!surface)return
    let cancelled=false
    const backdrop=surface.parentElement!
    const current=getComputedStyle(surface)
    const interrupted=motion.current.some(animation=>animation.playState==='running')
    const from=interrupted?current.transform:open?'translateX(-100%)':'translateX(0)'
    const backdropOpacity=interrupted?getComputedStyle(backdrop).opacity:open?'0':'1'
    for(const animation of motion.current)animation.cancel()
    motion.current=[]
    if(!surface.animate||!cartMotionAllowed()){
      if(!open)setPresent(false)
      return
    }
    const slide=surface.animate([{transform:from},{transform:open?'translateX(0)':'translateX(-100%)'}],{duration:open?280:200,easing:'cubic-bezier(0.32, 0.72, 0, 1)',fill:'both'})
    const shade=backdrop.animate([{opacity:backdropOpacity},{opacity:open?1:0}],{duration:open?220:180,easing:'cubic-bezier(0.23, 1, 0.32, 1)',fill:'both'})
    motion.current=[slide,shade]
    if(!open)void slide.finished.then(()=>{if(!cancelled)setPresent(false)}).catch(()=>{})
    return()=>{cancelled=true}
  },[open,present])
  useEffect(()=>{if(!present){for(const animation of motion.current)animation.cancel();motion.current=[];setRemoved(null);setNotice('')}},[present])
  useEffect(()=>{
    if(present||open||!browseAfterClose.current)return
    browseAfterClose.current=false
    onBrowse()
  },[present,open,onBrowse])
  useEffect(()=>()=>{for(const animation of motion.current)animation.cancel()},[])
  useLayoutEffect(()=>{if(removed)undoButton.current?.focus()},[removed])
  useLayoutEffect(()=>{
    if(removed||restoreFocus.current===null)return
    const target=list.current?.querySelector<HTMLButtonElement>(`[data-cart-row="${restoreFocus.current}"] .cart-line-content button`)
    if(target){target.focus();restoreFocus.current=null}
  },[revision,removed])
  const byId=useMemo(()=>new Map(products.map(product=>[product.id,product])),[products])
  const count=items.reduce((sum,item)=>sum+item.quantity,0)
  const subtotal=items.reduce((sum,item)=>sum+(byId.get(item.productId)?.price||0)*item.quantity,0)
  const unpriced=items.some(item=>byId.get(item.productId)?.price==null)
  const invalid=unpriced||items.some(item=>item.quantity>(byId.get(item.productId)?.stock??0))
  const threshold=settings.freeShippingThreshold
  const shipping=threshold!==null&&subtotal>=threshold?0:settings.shippingFee
  const remaining=threshold===null?0:Math.max(0,threshold-subtotal)
  const progress=threshold&&threshold>0?Math.min(1,subtotal/threshold):1
  const remove=(item:CartItem)=>{
    captureRows()
    setRemoved({item:{...item},name:byId.get(item.productId)?.name||'کالای حذف‌شده',index:items.findIndex(entry=>entry.productId===item.productId)})
    setNotice('')
    setCart(current=>current.filter(entry=>entry.productId!==item.productId))
  }
  const change=(item:CartItem,delta:number)=>{
    if(delta<0&&item.quantity===1){remove(item);return}
    captureRows()
    const stock=byId.get(item.productId)?.stock??0
    setNotice(delta>0&&stock>0&&item.quantity>=Math.min(99,stock)?stock>=99?'از هر کالا حداکثر ۹۹ عدد می‌توان سفارش داد.':`بیش از ${formatPrice(stock)} عدد موجود نیست.`:'')
    setCart(current=>current.map(entry=>{
      if(entry.productId!==item.productId)return entry
      const quantity=delta>0?Math.max(entry.quantity,Math.min(99,stock,entry.quantity+1)):Math.max(1,entry.quantity-1)
      return {...entry,quantity}
    }))
  }
  const fitToStock=(item:CartItem,stock:number)=>{
    captureRows();setNotice('')
    list.current?.querySelector<HTMLButtonElement>(`[data-cart-row="${item.productId}"] .cart-stepper button`)?.focus({preventScroll:true})
    setCart(current=>current.map(entry=>entry.productId===item.productId?{...entry,quantity:Math.min(entry.quantity,99,stock)}:entry))
  }
  const undo=()=>{
    if(!removed)return
    const product=byId.get(removed.item.productId)
    const existing=items.find(item=>item.productId===removed.item.productId)
    if(!product||!product.stock||(!existing&&items.length>=50)){setNotice('بازگرداندن ممکن نیست؛ موجودی یا ظرفیت سبد تغییر کرده است.');return}
    captureRows()
    restoreFocus.current=product.id
    setCart(current=>{
      const found=current.find(item=>item.productId===product.id)
      const quantity=Math.min(99,product.stock,(found?.quantity||0)+removed.item.quantity)
      if(found)return current.map(item=>item.productId===product.id?{...item,quantity:Math.max(item.quantity,quantity)}:item)
      if(current.length>=50)return current
      const next=[...current];next.splice(Math.min(removed.index,next.length),0,{productId:product.id,quantity});return next
    })
    setNotice(`${removed.name} به سبد برگشت.`);setRemoved(null)
  }
  if(!present)return null
  return <Modal title="سبد خرید" drawer className="cart-sheet" surfaceRef={panel} onClose={onClose}>
    <div className="cart-body" ref={list} role="region" aria-label="کالاهای سبد" tabIndex={0}>
      {!!items.length&&!unpriced&&threshold!==null&&<div className="cart-delivery"><span className="cart-delivery-icon"><Icon name="truck" size={21}/></span><strong>{remaining?`${formatPrice(remaining)} تومان تا ارسال بدون هزینه`:'ارسال این سبد بدون هزینه است.'}</strong><div className="cart-progress" aria-hidden="true"><span style={{transform:`scaleX(${progress})`}}/></div></div>}
      {items.length?<div className="cart-lines">{items.map(item=>{
        const product=byId.get(item.productId)
        const name=product?.name||'کالا'
        const atLimit=!product||item.quantity>=Math.min(99,product.stock)
        const issue=!product?'این کالا دیگر در فروشگاه نیست؛ آن را حذف کنید.':!product.stock?'این کالا تمام شده است؛ آن را حذف کنید.':product.price===null?'قیمت این کالا مشخص نیست. برای ادامه آن را حذف کنید.':item.quantity>product.stock?`موجودی فعلی: ${formatPrice(product.stock)} عدد`:''
        return <article className={`cart-line${issue?' cart-line-invalid':''}`} data-cart-row={item.productId} key={item.productId}>
          {product?<button type="button" className="cart-line-image" onClick={()=>onInspect(product)} aria-label={`مشخصات ${name}`}><ProductImage product={product}/></button>:<span className="cart-line-image"><Icon name="box" size={28}/></span>}
          <div className="cart-line-content">{product&&<span className="cart-line-brand">{product.brand}<bdi>{product.sku}</bdi></span>}<h3>{product?<button type="button" onClick={()=>onInspect(product)}><Mixed text={name}/></button>:'کالای حذف‌شده'}</h3>{product?.price != null&&<span className="cart-unit-price">هر عدد {formatPrice(product.price)} تومان</span>}</div>
          <div className="cart-line-controls"><div className="cart-stepper" role="group" aria-label={`تعداد ${name}`}><button type="button" aria-label={`کم کردن ${name}`} onClick={()=>change(item,-1)}><Icon name="minus" size={16}/></button><span aria-live="polite" aria-atomic="true"><CartNumber value={item.quantity}/></span><button type="button" aria-label={`زیاد کردن ${name}`} aria-disabled={atLimit||undefined} onClick={()=>{if(product)change(item,1)}}><Icon name="plus" size={16}/></button></div><button type="button" className="cart-remove" aria-label={`حذف ${name}`} onClick={()=>remove(item)}>حذف</button>{product?.price != null&&<strong className="cart-line-total"><CartNumber value={product.price*item.quantity}/> <small>تومان</small></strong>}</div>
          {issue&&<div className="cart-line-error"><p role="status">{issue}</p>{product&&product.stock>0&&product.price!==null&&<button type="button" onClick={()=>fitToStock(item,product.stock)}>تنظیم روی {formatPrice(Math.min(99,product.stock))} عدد</button>}</div>}
        </article>
      })}</div>:<div className="cart-empty-state"><span className="cart-empty-mark"><Icon name="bag" size={45}/></span><h3>سبد خرید خالی است.</h3><button type="button" onClick={()=>{browseAfterClose.current=true;onClose()}}>دیدن کالاهای فروشگاه</button></div>}
    </div>
    <div className="cart-bottom">
      {removed&&<div className="cart-undo"><p role="status">کالا از سبد حذف شد.<small><Mixed text={removed.name}/></small></p><button type="button" ref={undoButton} onClick={undo}>بازگرداندن</button></div>}
      {notice&&<p className="cart-feedback" role="status">{notice}</p>}
      {pendingOrder&&<div className="cart-recovery"><p>نتیجه یک درخواست سفارش هنوز مشخص نیست.</p><button type="button" onClick={onRecover}>دریافت نتیجه سفارش قبلی</button></div>}
      {!!items.length&&!pendingOrder&&<>
        {!unpriced&&<>
          <dl className="cart-estimate"><div><dt>جمع کالاها <small>({formatPrice(count)} عدد)</small></dt><dd><CartNumber value={subtotal}/> <small>تومان</small></dd></div><div><dt>هزینه ارسال</dt><dd>{shipping?<><CartNumber value={shipping}/> <small>تومان</small></>:<span className="cart-zero-shipping">بدون هزینه</span>}</dd></div></dl>
          <div className="cart-payable"><span>جمع برآوردی</span><strong><CartNumber value={subtotal+shipping}/> <small>تومان</small></strong></div>
        </>}
        {invalid&&<p className="cart-blocked" role="alert">{unpriced?'برای محاسبهٔ مبلغ، کالاهای ناموجود یا بدون قیمت را حذف کنید.':'پیش از ادامه، کالاهای ناموجود یا تعدادشان را اصلاح کنید.'}</p>}
        <button type="button" className="cart-checkout" disabled={invalid} onClick={onCheckout}>تکمیل مشخصات و ثبت سفارش</button>
        <p className="cart-safe-note">{settings.demo?'قیمت، موجودی و سازگاری کالاها نمونه‌اند.':'مبلغ نهایی پیش از ثبت سفارش نشان داده می‌شود.'}</p>
      </>}
    </div>
  </Modal>
}
