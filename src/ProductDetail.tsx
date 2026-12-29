import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Modal } from './Modal'
import { InquiryLink } from './InquiryLink'
import { Mixed } from './Mixed'
import { ProductImage, PhotoCredit, productPhoto } from './ProductImage'
import { ActionButton, useActionFeedback } from './ActionButton'
import { CartNumber } from './cart-motion'
import { useDialogMotion } from './dialog-motion'
import { Icon, formatPrice, persianDigits } from './ui'
import type { Product } from './types'
import './product-page.css'

type Props={product:Product;inCart:number;cartFull:boolean;saved:boolean;onFavorite:()=>void;onAdd:(quantity:number)=>boolean;onClose:()=>void;onCart:()=>void;checkoutOpen?:boolean;demo?:boolean;inquiryPhone?:string;returnFocusRef?:RefObject<HTMLElement|null>}

function ProductPhotoDialog({product,onClose}:{product:Product;onClose:()=>void}) {
  const panel=useRef<HTMLDivElement>(null)
  const [failed,setFailed]=useState(false)
  const {closing,requestClose}=useDialogMotion(panel,false,onClose)
  return <Modal className="product-photo-dialog" surfaceRef={panel} title="تصویر کالا" label={`تصویر ${product.name}`} onClose={requestClose} closeDisabled={closing}>
    <div className="product-photo-stage"><ProductImage product={product} eager onUnavailable={()=>setFailed(true)}/></div>
    {failed&&<p className="product-photo-caption" role="status">تصویر بارگذاری نشد.</p>}
    <p className="product-photo-caption"><Mixed text={product.name}/></p>{!failed&&<PhotoCredit product={product}/>}
  </Modal>
}

export default function ProductDetail({product,inCart,cartFull,saved,onFavorite,onAdd,onClose,onCart,checkoutOpen=true,demo=true,inquiryPhone,returnFocusRef}:Props) {
  const panel=useRef<HTMLDivElement>(null)
  const openCartAfter=useRef(false)
  const {closing,requestClose}=useDialogMotion(panel,false,()=>{onClose();if(openCartAfter.current)onCart()})
  const [photoOpen,setPhotoOpen]=useState(false)
  const [failedPhoto,setFailedPhoto]=useState(false)
  const [quantity,setQuantity]=useState(1)
  const feedback=useActionFeedback()
  const id=useId()
  const stepper=useRef<HTMLDivElement>(null)
  const cartLink=useRef<HTMLButtonElement>(null)
  const added=useRef(false)
  const maximum=Math.max(0,Math.min(product.stock,99)-inCart)
  const selected=Math.min(quantity,Math.max(1,maximum))
  const price=product.price
  const canBuy=!inquiryPhone&&checkoutOpen&&price!==null
  const unavailable=product.stock<=0
  const blocked=unavailable||maximum===0||cartFull
  const oldPrice=price!==null&&product.oldPrice&&product.oldPrice>price?product.oldPrice:null
  const reduction=oldPrice?Math.round((1-(price??0)/oldPrice)*100):0
  const photo=productPhoto(product)
  useEffect(()=>{setFailedPhoto(false)},[photo?.src])
  useEffect(()=>{setQuantity(current=>Math.max(1,Math.min(current,maximum)))},[maximum])
  // Adding the last unit disables the button that was just used, so focus moves to the next useful one.
  useLayoutEffect(()=>{if(added.current&&blocked)cartLink.current?.focus();added.current=false},[inCart])
  const step=(next:number)=>{feedback.clear();setQuantity(next);if(next<=1||next>=maximum)stepper.current?.focus()}
  const viewCart=()=>{if(closing)return;openCartAfter.current=true;requestClose()}
  const add=()=>{if(closing||blocked)return;feedback.clear();if(onAdd(selected)){added.current=true;feedback.complete()}}
  const buttonLabel=unavailable?'ناموجود':cartFull?'سبد پر است':maximum===0?'سقف تعداد در سبد':'افزودن به سبد'
  return <>
    <Modal className="product-detail-dialog product-page" surfaceRef={panel} title="جزئیات کالا" label={product.name} onClose={requestClose} closeDisabled={closing} returnFocusRef={returnFocusRef} footer={inquiryPhone ? (
      <div className="product-inquiry">
        <div>
          <span>تماس با فروشگاه</span>
          <strong dir="ltr">{persianDigits(inquiryPhone)}</strong>
        </div>
        <InquiryLink phone={inquiryPhone}/>
      </div>
    ) : canBuy&&<div className="product-buybar">
      <div className="product-buy-total"><span>{selected===1?'قیمت کالا':`جمع ${formatPrice(selected)} عدد`}</span><strong><CartNumber value={(price??0)*selected}/> <small>تومان</small></strong></div>
      <div className="product-buy-actions">
        {(inCart>0||cartFull)&&<button type="button" ref={cartLink} className="product-view-cart" disabled={closing} onClick={viewCart}><Icon name="bag" size={18}/>دیدن سبد {inCart>0&&<span>{formatPrice(inCart)}</span>}</button>}
        <ActionButton type="button" disabled={blocked||closing} done={feedback.done} doneLabel="به سبد اضافه شد" onClick={add}><Icon name="cart" size={19}/>{buttonLabel}</ActionButton>
      </div>
    </div>}>
      <div className="product-page-body" tabIndex={0} role="region" aria-label="تصویر و مشخصات کالا">
        <div className="product-page-grid">
          <div className="product-page-heading">
            <div className="product-page-meta"><span>{product.category}</span><button type="button" disabled={closing} className={saved?'product-save is-saved':'product-save'} aria-pressed={saved} onClick={onFavorite}><Icon name="heart" size={19}/>نشان کالا</button></div>
            <span className="product-brand">{product.brand}</span><h3 className="product-page-title"><Mixed text={product.name}/></h3>
            <p className="product-code">کد کالا <bdi dir="ltr">{product.sku}</bdi></p>
            {demo&&<p className="product-demo-note">قیمت، موجودی و سازگاری این کالا نمونه‌اند.</p>}
          </div>
          <div className="product-page-media">
            <div className="product-page-image">{reduction>0&&<span className="product-reduction">{formatPrice(reduction)}٪ تخفیف</span>}
              {photo?<button type="button" disabled={closing||failedPhoto} onClick={()=>setPhotoOpen(true)} aria-label={failedPhoto?'تصویر بارگذاری نشد':'نمایش تصویر بزرگ کالا'}><ProductImage product={product} eager onUnavailable={()=>setFailedPhoto(true)}/><span className="product-image-expand">{failedPhoto?'تصویر بارگذاری نشد':'نمایش تصویر بزرگ کالا'}</span></button>:<div className="product-no-photo"><ProductImage product={product}/><span>تصویر این کالا در دسترس نیست.</span></div>}
            </div>
            {!failedPhoto&&<PhotoCredit product={product}/>}
          </div>
          <div className="product-page-info">
            <div className="product-price-card">
              {price!==null?<div><span>قیمت هر عدد</span>{oldPrice&&<del>{formatPrice(oldPrice)} تومان</del>}<strong><CartNumber value={price}/> <small>تومان</small></strong></div>:<p>برای اطلاع از قیمت روز و موجودی تماس بگیرید.</p>}
              {!inquiryPhone&&<span className={unavailable?'product-availability is-unavailable':'product-availability'}>{unavailable?'ناموجود':`${formatPrice(product.stock)} عدد موجود`}</span>}
            </div>
            <p className="product-page-description"><Mixed text={product.description}/></p>
            {canBuy&&!blocked&&<div className="product-quantity-row"><div><label id={`${id}-quantity`}>تعداد برای افزودن</label>{inCart>0&&<small>{formatPrice(inCart)} عدد از این کالا در سبد است.</small>}</div><div className="product-quantity" ref={stepper} tabIndex={-1} role="group" aria-labelledby={`${id}-quantity`}>
              <button type="button" disabled={closing||selected<=1} aria-label="کم کردن تعداد" onClick={()=>step(Math.max(1,selected-1))}><Icon name="minus" size={17}/></button><span aria-live="polite" aria-atomic="true"><CartNumber value={selected}/></span><button type="button" disabled={closing||selected>=maximum} aria-label="زیاد کردن تعداد" onClick={()=>step(Math.min(maximum,selected+1))}><Icon name="plus" size={17}/></button>
            </div></div>}
            {!canBuy&&!inquiryPhone?<p className="product-closed">ثبت سفارش هنوز فعال نیست.</p>:canBuy&&blocked&&<p className={unavailable?'product-blocked':'product-closed'} role="status">{unavailable?'این کالا فعلاً موجود نیست.':cartFull?'سبد به سقف ۵۰ کالای متفاوت رسیده است؛ ابتدا یک کالا را حذف کنید.':inCart>=99?'از هر کالا حداکثر ۹۹ عدد در سبد جا می‌گیرد.':'همه موجودی این کالا در سبد شماست.'}</p>}
            <section className="product-fit-note"><h4>کد فنی را با دفترچه خودرو تطبیق دهید.</h4><p>نام مدل به‌تنهایی برای تشخیص سازگاری کافی نیست.</p></section>
            <div className="product-spec-sections">
              <details open><summary>مشخصات کالا<Icon name="chevron" size={17}/></summary><dl><div><dt>برند</dt><dd>{product.brand}</dd></div><div><dt>کد کالا</dt><dd><bdi dir="ltr">{product.sku}</bdi></dd></div><div><dt>دسته</dt><dd>{product.category}</dd></div>{!inquiryPhone&&<div><dt>موجودی</dt><dd>{formatPrice(product.stock)} عدد</dd></div>}</dl></details>
              <details><summary>خودروهای سازگار{product.vehicles.length>0&&<small>{formatPrice(product.vehicles.length)} مدل</small>}<Icon name="chevron" size={17}/></summary><div className="product-vehicles">{product.vehicles.length?<ul>{product.vehicles.map((vehicle,index)=><li key={`${vehicle}-${index}`}>{vehicle}</li>)}</ul>:<p>برای این کالا خودرویی ثبت نشده است.</p>}</div></details>
            </div>
          </div>
        </div>
      </div>
    </Modal>
    {photoOpen&&<ProductPhotoDialog product={product} onClose={()=>setPhotoOpen(false)}/>}
  </>
}
