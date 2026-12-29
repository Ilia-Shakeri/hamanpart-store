import { afterEach,expect,it,vi } from 'vitest'
import { act,fireEvent,render,screen } from '@testing-library/react'
import { useState,type ComponentProps } from 'react'
import CartDrawer from '../../src/CartDrawer'
import { formatPrice } from '../../src/ui'
import type { CartItem,Product,Settings } from '../../src/types'

const product:Product={id:1,name:'روغن نمونه',sku:'OIL-TEST',brand:'برند نمونه',price:100000,category:'روغن',label:'',visual:'oil',color:'amber',description:'کالای نمونه برای آزمون سبد',stock:3,vehicles:[]}
const second:Product={...product,id:2,name:'فیلتر نمونه',sku:'FILTER-TEST',visual:'filter',price:50000}
const settings:Settings={storeName:'هامان پارت',shippingFee:85000,freeShippingThreshold:300000,paymentMode:'manual',demo:true}
type Props=ComponentProps<typeof CartDrawer>
const callbacks=()=>({onClose:vi.fn(),onBrowse:vi.fn(),onCheckout:vi.fn(),onRecover:vi.fn(),onInspect:vi.fn()})

function stateful(initial:CartItem[],overrides:Partial<Props>={}){
  const base={open:true,products:[product,second],settings,pendingOrder:false,...callbacks(),...overrides}
  let current=initial
  function Fixture({extra={}}:{extra?:Partial<Props>}){
    const [items,setCart]=useState(initial)
    current=items
    return <CartDrawer {...base} items={items} setCart={setCart} {...extra}/>
  }
  const view=render(<Fixture/>)
  return {...view,current:()=>current,rerender:(extra:Partial<Props>)=>view.rerender(<Fixture extra={extra}/>),callbacks:base}
}

it('caps several plus taps in one render at current stock',()=>{
  const view=stateful([{productId:1,quantity:1}])
  const plus=screen.getByRole('button',{name:`زیاد کردن ${product.name}`}) as HTMLButtonElement
  act(()=>{plus.click();plus.click();plus.click()})
  expect(view.current()).toEqual([{productId:1,quantity:3}])
  expect(plus.getAttribute('aria-disabled')).toBe('true')
})

it('removes a single remaining unit and restores its place through undo',()=>{
  const original=[{productId:1,quantity:1},{productId:2,quantity:2}]
  const view=stateful(original)
  fireEvent.click(screen.getByRole('button',{name:`کم کردن ${product.name}`}))
  expect(view.current()).toEqual([{productId:2,quantity:2}])
  const undo=screen.getByRole('button',{name:'بازگرداندن'})
  expect(document.activeElement).toBe(undo)
  fireEvent.click(undo)
  expect(view.current()).toEqual(original)
  expect(document.activeElement).toBe(screen.getByRole('button',{name:product.name}))
  expect(screen.getByText(`${product.name} به سبد برگشت.`)).toBeTruthy()
})

it('keeps undo within stock when availability drops after removal',()=>{
  const view=stateful([{productId:1,quantity:3}])
  fireEvent.click(screen.getByRole('button',{name:`حذف ${product.name}`}))
  view.rerender({products:[{...product,stock:1}]})
  fireEvent.click(screen.getByRole('button',{name:'بازگرداندن'}))
  expect(view.current()).toEqual([{productId:1,quantity:1}])
  expect(screen.getByRole('button',{name:`زیاد کردن ${product.name}`}).getAttribute('aria-disabled')).toBe('true')
})

it.each([{products:[],name:'کالا'},{products:[{...product,stock:0}],name:product.name}])('blocks unavailable checkout while keeping removal usable: $name',({products,name})=>{
  const view=stateful([{productId:1,quantity:1}],{products})
  const checkout=screen.getByRole('button',{name:/تکمیل مشخصات و ثبت سفارش/}) as HTMLButtonElement
  expect(checkout.disabled).toBe(true)
  expect(screen.getByRole('alert').textContent).toContain('کالاهای ناموجود')
  fireEvent.click(screen.getByRole('button',{name:`حذف ${name}`}))
  expect(view.current()).toEqual([])
  expect(screen.getByRole('button',{name:'دیدن کالاهای فروشگاه'})).toBeTruthy()
  expect(screen.queryByRole('button',{name:/تکمیل مشخصات و ثبت سفارش/})).toBeNull()
})

it.each([[3,3],[150,99]])('keeps focus on the plus button at the limit and explains it (stock %s)',(stock,limit)=>{
  const view=stateful([{productId:1,quantity:limit-1}],{products:[{...product,stock}]})
  const plus=screen.getByRole('button',{name:`زیاد کردن ${product.name}`});plus.focus()
  fireEvent.click(plus);expect(view.current()).toEqual([{productId:1,quantity:limit}]);expect(screen.queryByText(/موجود نیست|حداکثر/)).toBeNull()
  fireEvent.click(plus);expect(view.current()).toEqual([{productId:1,quantity:limit}]);expect(document.activeElement).toBe(plus)
  expect(screen.getByText(stock>99?'از هر کالا حداکثر ۹۹ عدد می‌توان سفارش داد.':'بیش از ۳ عدد موجود نیست.')).toBeTruthy()
})
it.each([[10,10],[150,99]])('lowers an over-stock line to what can be ordered in one press (stock %s)',(stock,expected)=>{
  const view=stateful([{productId:1,quantity:stock===10?99:200}],{products:[{...product,stock:Math.min(stock,199)}]})
  const checkout=()=>screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}) as HTMLButtonElement
  expect(checkout().disabled).toBe(true);expect(screen.getByText(`موجودی فعلی: ${formatPrice(stock)} عدد`)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:`تنظیم روی ${formatPrice(expected)} عدد`}))
  expect(view.current()).toEqual([{productId:1,quantity:expected}]);expect(checkout().disabled).toBe(false)
  expect(document.activeElement).toBe(screen.getByRole('button',{name:`کم کردن ${product.name}`}))
})
it('keeps a part code in a product name whole',()=>{
  const name='روغن موتور 10W-40 چهار لیتری';stateful([{productId:1,quantity:1}],{products:[{...product,name}]})
  expect(screen.getByRole('button',{name}).querySelector('.code')!.textContent).toBe('10W-40')
  fireEvent.click(screen.getByRole('button',{name:`حذف ${name}`}));expect(document.querySelector('.cart-undo .code')!.textContent).toBe('10W-40')
})
it('shows no price and no photo for a product that no longer exists',()=>{
  stateful([{productId:9,quantity:2}])
  const row=screen.getByRole('article');expect(row.textContent).not.toContain('تومان');expect(row.querySelector('img,.product-visual,:disabled')).toBeNull();expect(screen.getByRole('heading',{name:'کالای حذف‌شده'})).toBeTruthy();expect(screen.getByRole('button',{name:'حذف کالا'})).toBeTruthy()
})
it('withholds the estimate if an item loses its price and restores it after removal',()=>{
  stateful([{productId:1,quantity:1},{productId:2,quantity:1}],{products:[{...product,price:null},second]})
  expect(screen.getByText(/قیمت این کالا مشخص نیست/)).toBeTruthy()
  expect(screen.queryByRole('button',{name:/تنظیم روی/})).toBeNull()
  expect(screen.queryByText('جمع برآوردی')).toBeNull()
  expect(screen.queryByText(/تا ارسال بدون هزینه/)).toBeNull()
  const checkout=screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}) as HTMLButtonElement
  expect(checkout.disabled).toBe(true)
  fireEvent.click(screen.getByRole('button',{name:`حذف ${product.name}`}))
  expect(checkout.disabled).toBe(false)
  expect(screen.getByText('جمع برآوردی').parentElement!.textContent).toContain(formatPrice(135000))
})
it('uses plain formal copy, names the sample data once and has no arrow icons',()=>{
  const view=stateful([{productId:1,quantity:1}])
  expect(screen.getByRole('dialog').textContent!.match(/نمونه‌اند|آزمایشی/g)).toHaveLength(1)
  expect(document.querySelector('.cart-payable strong')!.textContent).toMatch(/ تومان$/)
  fireEvent.click(screen.getByRole('button',{name:`حذف ${product.name}`}))
  expect(view.current()).toEqual([]);expect(screen.getByRole('heading',{name:'سبد خرید خالی است.'})).toBeTruthy()
  expect(document.querySelector('button:not([role=combobox]) :is([data-icon=arrow],[data-icon=chevron],[data-icon=refresh])')).toBeNull()
})

it('offers recovery for an empty basket without starting a new order',()=>{
  const view=stateful([],{pendingOrder:true})
  fireEvent.click(screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}))
  expect(view.callbacks.onRecover).toHaveBeenCalledOnce()
  expect(view.callbacks.onCheckout).not.toHaveBeenCalled()
  expect(screen.queryByRole('button',{name:/تکمیل مشخصات و ثبت سفارش/})).toBeNull()
})

it('recalculates the estimate from live delivery settings including a zero threshold',()=>{
  const view=stateful([{productId:1,quantity:2}])
  const total=()=>screen.getByText('جمع برآوردی').parentElement!.textContent
  expect(total()).toContain(formatPrice(285000))
  expect(screen.getByText(`${formatPrice(100000)} تومان تا ارسال بدون هزینه`)).toBeTruthy()
  view.rerender({settings:{...settings,shippingFee:20000,freeShippingThreshold:400000}})
  expect(total()).toContain(formatPrice(220000))
  expect(screen.getByText(`${formatPrice(200000)} تومان تا ارسال بدون هزینه`)).toBeTruthy()
  view.rerender({settings:{...settings,freeShippingThreshold:0}})
  expect(total()).toContain(formatPrice(200000))
  expect(screen.getByText('ارسال این سبد بدون هزینه است.')).toBeTruthy()
  expect(screen.getByText('بدون هزینه')).toBeTruthy()
  expect(document.body.textContent).not.toContain('NaN')
})

type RecordedAnimation={node:Element;animation:Animation;finish:()=>void;cancel:ReturnType<typeof vi.fn>}
const originalAnimate=Object.getOwnPropertyDescriptor(Element.prototype,'animate')
afterEach(()=>{
  if(originalAnimate)Object.defineProperty(Element.prototype,'animate',originalAnimate)
  else delete (Element.prototype as Partial<Element>).animate
  delete document.documentElement.dataset.input
})
function controlledAnimations(){
  const records:RecordedAnimation[]=[]
  Object.defineProperty(Element.prototype,'animate',{configurable:true,writable:true,value:vi.fn(function(this:Element){
    let resolve!:()=>void,reject!:(reason:unknown)=>void
    const finished=new Promise<void>((yes,no)=>{resolve=yes;reject=no})
    void finished.catch(()=>{})
    let state:AnimationPlayState='running'
    const cancel=vi.fn(()=>{state='idle';reject(new DOMException('Cancelled','AbortError'))})
    const animation={get playState(){return state},finished,cancel} as unknown as Animation
    records.push({node:this,animation,cancel,finish:()=>{state='finished';resolve()}})
    return animation
  })})
  return records
}

it('keeps one dialog and its focus lock when a closing animation is reopened',async()=>{
  const records=controlledAnimations()
  const root=document.createElement('div');root.id='root';document.body.append(root)
  const opener=document.createElement('button');opener.textContent='باز کردن سبد';document.body.append(opener);opener.focus()
  const props={items:[],products:[product],settings,pendingOrder:false,setCart:()=>{},...callbacks()}
  const view=render(<CartDrawer {...props} open/>,{container:root})
  const dialog=screen.getByRole('dialog',{name:'سبد خرید'})
  const surfaceAnimation=()=>records.filter(record=>record.node===dialog).at(-1)!
  view.rerender(<CartDrawer {...props} open={false}/>)
  const closing=surfaceAnimation()
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(root.inert).toBe(true)
  view.rerender(<CartDrawer {...props} open/>)
  expect(closing.cancel).toHaveBeenCalledOnce()
  await act(async()=>{closing.finish();await Promise.resolve()})
  expect(screen.getAllByRole('dialog')).toHaveLength(1)
  expect(document.body.style.overflow).toBe('hidden')
  expect(root.inert).toBe(true)
  view.rerender(<CartDrawer {...props} open={false}/>)
  await act(async()=>{surfaceAnimation().finish();await Promise.resolve()})
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.body.style.overflow).toBe('')
  expect(root.inert).toBe(false)
  expect(document.activeElement).toBe(opener)
  view.unmount();root.remove();opener.remove()
})

it('closes directly without travel when reduced motion is requested',()=>{
  const records=controlledAnimations()
  const media=window.matchMedia('(prefers-reduced-motion: reduce)')
  vi.spyOn(window,'matchMedia').mockImplementation(query=>({...media,media:query,matches:query==='(prefers-reduced-motion: reduce)'}))
  const props={items:[],products:[product],settings,pendingOrder:false,setCart:()=>{},...callbacks()}
  const view=render(<CartDrawer {...props} open/>)
  expect(records).toHaveLength(0)
  view.rerender(<CartDrawer {...props} open={false}/>)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(records).toHaveLength(0)
})
