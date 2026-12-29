import { expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import ProductDetail from '../../src/ProductDetail'
import { Mixed } from '../../src/Mixed'
import type { Product } from '../../src/types'

const product:Product={id:1,name:'روغن نمونه',sku:'OIL-BHR-1040-4',brand:'بهران',price:100,oldPrice:125,stock:4,category:'روغن',label:'نمونه',visual:'oil',color:'amber',description:'شرح ساختگی برای بررسی کالا.',vehicles:['پراید','تیبا']}
const props={product,inCart:0,cartFull:false,saved:false,onFavorite:()=>{},onAdd:()=>true,onClose:()=>{},onCart:()=>{}}

it.each([null, 100])('keeps a single phone action outside the scrolling detail when price is %s', price=>{
  render(<ProductDetail {...props} demo={false} checkoutOpen={false} product={{...product,price}} inquiryPhone="02112345678"/>)
  const phone=screen.getByRole('link',{name:'استعلام قیمت'})
  expect(phone.getAttribute('href')).toBe('tel:02112345678')
  expect(phone.closest('.modal-footer')?.textContent).toContain('۰۲۱۱۲۳۴۵۶۷۸')
  expect(screen.queryByRole('button',{name:'افزودن به سبد'})).toBeNull()
  expect(screen.queryByRole('group',{name:'تعداد برای افزودن'})).toBeNull()
  expect(screen.queryByText('موجودی')).toBeNull()
  if(price===null) {
    expect(screen.queryByText('قیمت هر عدد')).toBeNull()
    expect(screen.queryByText(/تومان|تخفیف/)).toBeNull()
  } else {
    expect(screen.getByText('قیمت هر عدد')).toBeTruthy()
    expect(screen.getByText('۲۰٪ تخفیف')).toBeTruthy()
  }
  fireEvent.keyDown(screen.getByRole('button',{name:'بستن'}),{key:'Tab',shiftKey:true})
  expect(document.activeElement).toBe(phone)
  fireEvent.keyDown(phone,{key:'Tab'})
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'بستن'}))
})

it('caps selected quantity at remaining stock and recalculates its total before adding',()=>{
  const add=vi.fn(()=>true)
  const view=render(<ProductDetail {...props} inCart={2} onAdd={add}/>)
  const plus=screen.getByRole('button',{name:'زیاد کردن تعداد'})
  fireEvent.click(plus);fireEvent.click(plus)
  expect((plus as HTMLButtonElement).disabled).toBe(true)
  expect(within(screen.getByRole('group',{name:'تعداد برای افزودن'})).getByText('۲')).toBeTruthy()
  expect(screen.getByText('جمع ۲ عدد')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'افزودن به سبد'}))
  expect(add).toHaveBeenCalledWith(2)
  view.rerender(<ProductDetail {...props} inCart={3} onAdd={add}/>)
  expect(within(screen.getByRole('group',{name:'تعداد برای افزودن'})).getByText('۱')).toBeTruthy()
})
it.each([
  {changed:{product:{...product,stock:0}},label:'ناموجود'},
  {changed:{inCart:4},label:'سقف تعداد در سبد'},
  {changed:{product:{...product,stock:200},inCart:99},label:'سقف تعداد در سبد'},
  {changed:{cartFull:true},label:'سبد پر است'},
])('blocks buying when $label while keeping product information available',({changed,label})=>{
  const add=vi.fn(()=>true);render(<ProductDetail {...props} {...changed} onAdd={add}/>)
  const button=screen.getByRole('button',{name:label}) as HTMLButtonElement
  expect(button.disabled).toBe(true);fireEvent.click(button);expect(add).not.toHaveBeenCalled()
  expect(screen.queryByRole('group',{name:'تعداد برای افزودن'})).toBeNull()
  expect(screen.getByRole('heading',{name:product.name})).toBeTruthy()
})
it('keeps source attribution, shows only valid price reductions, and exposes native vehicle details',()=>{
  const view=render(<ProductDetail {...props}/>)
  expect(screen.getByText('۲۰٪ تخفیف')).toBeTruthy()
  expect(screen.getAllByRole('link').some(link=>link.getAttribute('href')?.includes('commons.wikimedia.org'))).toBe(true)
  const vehicle=screen.getByText('خودروهای سازگار').closest('details')!
  expect(vehicle.open).toBe(false);fireEvent.click(vehicle.querySelector('summary')!);expect(vehicle.open).toBe(true)
  expect(within(vehicle).getByText('پراید')).toBeTruthy()
  view.rerender(<ProductDetail {...props} product={{...product,oldPrice:90}}/>)
  expect(screen.queryByText(/تخفیف/)).toBeNull()
})
it('stacks the large photo above the product and restores its trigger and scroll after Escape',()=>{
  render(<ProductDetail {...props}/>)
  const parent=screen.getByRole('dialog',{name:product.name}) as HTMLElement
  const region=screen.getByRole('region',{name:'تصویر و مشخصات کالا'})
  region.scrollTop=90
  const trigger=screen.getByRole('button',{name:'نمایش تصویر بزرگ کالا'});trigger.focus();fireEvent.click(trigger)
  expect(parent.inert).toBe(true)
  const photo=screen.getByRole('dialog',{name:`تصویر ${product.name}`})
  expect(within(photo).getByRole('img').getAttribute('loading')).toBe('eager')
  fireEvent.keyDown(within(photo).getByRole('button',{name:'بستن'}),{key:'Escape'})
  expect(screen.queryByRole('dialog',{name:`تصویر ${product.name}`})).toBeNull()
  expect(parent.inert).toBe(false);expect(document.activeElement).toBe(trigger);expect(region.scrollTop).toBe(90)
})
it('falls back on a failed photo and disables the image action without blocking purchase',()=>{
  render(<ProductDetail {...props}/>)
  fireEvent.error(screen.getByRole('img'))
  expect(screen.queryByRole('img')).toBeNull()
  expect((screen.getByRole('button',{name:'تصویر بارگذاری نشد'}) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText('تصویر بارگذاری نشد')).toBeTruthy()
  expect(screen.queryByText(/عکس نمونه|10W-40/)).toBeNull()
  expect((screen.getByRole('button',{name:'افزودن به سبد'}) as HTMLButtonElement).disabled).toBe(false)
})
it('has an honest empty-image and unknown-fit state and preserves favorite actions',()=>{
  const favorite=vi.fn()
  const view=render(<ProductDetail {...props} product={{...product,visual:'unknown',sku:'UNKNOWN',vehicles:[]}} onFavorite={favorite}/>)
  expect(screen.queryByRole('button',{name:'نمایش تصویر بزرگ کالا'})).toBeNull()
  expect(screen.getByText('تصویر این کالا در دسترس نیست.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'نشان کالا'}));expect(favorite).toHaveBeenCalledOnce()
  view.rerender(<ProductDetail {...props} saved/>)
  expect(screen.getByRole('button',{name:'نشان کالا'}).getAttribute('aria-pressed')).toBe('true')
})
it('hands off to the cart only after requesting product close',()=>{
  const calls:string[]=[]
  render(<ProductDetail {...props} inCart={1} onClose={()=>calls.push('close')} onCart={()=>calls.push('cart')}/>)
  fireEvent.click(screen.getByRole('button',{name:'دیدن سبد ۱'}))
  expect(calls).toEqual(['close','cart'])
  expect((screen.getByRole('button',{name:'افزودن به سبد'}) as HTMLButtonElement).disabled).toBe(true)
})
it('moves focus to the cart when adding the last unit disables the add button',()=>{
  const view=render(<ProductDetail {...props}/>)
  const add=screen.getByRole('button',{name:'افزودن به سبد'});add.focus();fireEvent.click(add)
  view.rerender(<ProductDetail {...props} inCart={1}/>)
  expect(document.activeElement).not.toBe(screen.getByRole('button',{name:'دیدن سبد ۱'}))
  fireEvent.click(screen.getByRole('button',{name:'به سبد اضافه شد'}))
  view.rerender(<ProductDetail {...props} inCart={4}/>)
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'دیدن سبد ۴'}))
})
it('keeps focus on the quantity when its button reaches the limit',()=>{
  render(<ProductDetail {...props} inCart={2}/>)
  const plus=screen.getByRole('button',{name:'زیاد کردن تعداد'});plus.focus();fireEvent.click(plus)
  expect((plus as HTMLButtonElement).disabled).toBe(true)
  expect(document.activeElement).toBe(screen.getByRole('group',{name:'تعداد برای افزودن'}))
})
it.each([[{...product,stock:200},99,'از هر کالا حداکثر ۹۹ عدد در سبد جا می‌گیرد.'],[product,4,'همه موجودی این کالا در سبد شماست.']] as [Product,number,string][])('names the limit that was reached',(item,inCart,message)=>{
  render(<ProductDetail {...props} product={item} inCart={inCart}/>)
  expect(screen.getByText(message)).toBeTruthy()
})
it('puts the unit inside the total and says once that demo data is a sample',()=>{
  const view=render(<ProductDetail {...props} product={{...product,name:'روغن موتور'}}/>)
  expect(document.querySelector('.product-buy-total strong')!.textContent).toBe('۱۰۰ تومان')
  expect(screen.getByText('قیمت، موجودی و سازگاری این کالا نمونه‌اند.')).toBeTruthy()
  expect(screen.getByRole('dialog').textContent!.match(/نمونه/g)).toHaveLength(2)
  view.rerender(<ProductDetail {...props} demo={false}/>)
  expect(screen.queryByText(/نمونه‌اند/)).toBeNull()
})
it.each([['روغن 10W-40 چهار لیتری',['10W-40']],['کد BOSCH-1-987-432-598 و 5W/30',['BOSCH-1-987-432-598','5W/30']],['سمند EF7',[]]] as [string,string[]][])('isolates the codes in %s',(text,codes)=>{
  const {container}=render(<Mixed text={text}/>)
  expect(container.textContent).toBe(text)
  expect([...container.querySelectorAll('bdi[dir=ltr]')].map(code=>code.textContent)).toEqual(codes)
  for(const code of container.querySelectorAll('bdi'))expect(code.classList.contains('code')).toBe(code.textContent!.length<=18)
})
