import { beforeEach,it,expect,vi } from 'vitest'
import { act,render,screen,fireEvent,waitFor,within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import Storefront from '../../src/Storefront'
import { categories,products,vehicles } from '../../server/seed.mjs'
import type { CartItem,Catalog } from '../../src/types'
import * as network from '../../src/api'

const catalog={products:products.map((product:object,index:number)=>({...product,id:index+1})),categories:categories.map((category:{title:string},index:number)=>({...category,id:index+1,count:2})),vehicles,settings:{demo:true,paymentMode:'manual',storeName:'هامان پارت',shippingFee:85000,freeShippingThreshold:2000000}} as Catalog
function show(){render(<Storefront catalog={catalog} cart={[]} setCart={()=>{}} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={()=>{}}/>)}
// The previous test's dialogs leave the browser history in a later task.
beforeEach(()=>waitFor(()=>expect(history.state?.hamanDialogs||0).toBe(0)))
it('shows pre-launch policies and product details without offering checkout or newsletter',()=>{
  const prelaunch={...catalog,settings:{...catalog.settings,demo:false,checkoutOpen:false,shippingMethod:'روش ارسال آزمون',shippingPolicy:'تعرفه و محدوده تأییدشده فروشگاه'}}
  render(<Storefront catalog={prelaunch} cart={[{productId:1,quantity:1}]} setCart={()=>{}} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={()=>{}}/>)
  expect(screen.getByText(/پیش از آغاز فروش/)).toBeTruthy()
  expect(screen.queryByRole('button',{name:/^سبد خرید،|^افزودن به سبد/})).toBeNull()
  expect(screen.queryByRole('button',{name:'ثبت شماره خبرنامه'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'ارسال سفارش'}))
  expect(within(screen.getByRole('dialog')).getByText('تعرفه و محدوده تأییدشده فروشگاه')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'بستن'}))
  fireEvent.click(screen.getByRole('button',{name:`مشخصات ${catalog.products[0].name}`}))
  expect(within(screen.getByRole('dialog')).getByText('ثبت سفارش هنوز فعال نیست.')).toBeTruthy()
  expect(screen.queryByRole('button',{name:'افزودن به سبد'})).toBeNull()
})
it('shows the new brand in the header, footer and about dialog', () => {
  const scroll = vi.fn()
  vi.stubGlobal('scrollTo', scroll)
  show()
  for (const landmark of ['banner', 'contentinfo']) {
    const logo = within(screen.getByRole(landmark)).getByRole('button', { name: 'هامان پارت، بازگشت به بالای صفحه' })
    expect(logo.querySelector('.brand-logo-stripes')).toBeTruthy()
    expect(logo.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(logo.querySelector('svg')?.classList.contains('brand-logo-light')).toBe(landmark === 'contentinfo')
    fireEvent.click(logo)
  }
  expect(scroll).toHaveBeenCalledTimes(2)
  expect(scroll).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
  fireEvent.click(screen.getByRole('button', { name: 'درباره ما' }))
  expect(within(screen.getByRole('dialog')).getByText(/^هامان پارت برای انتخاب/)).toBeTruthy()
})
it('has no management shortcut on the public store and all catalog products have local photos',()=>{show();expect(screen.queryByRole('button',{name:'پنل مدیریت'})).toBeNull();expect(screen.queryByText('ورود به پنل مدیریت')).toBeNull();const images=screen.getAllByRole('img');expect(images).toHaveLength(12);expect(images.every(image=>image.getAttribute('src')?.startsWith('/products/'))).toBe(true)})
it('searches SKU and brand and keeps category matches exact',()=>{show();const search=screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'});fireEvent.change(search,{target:{value:'FLT-SRK'}});expect(screen.getAllByRole('article')).toHaveLength(2);fireEvent.change(search,{target:{value:''}});fireEvent.click(screen.getByRole('button',{name:'لنت و ترمز'}));expect(screen.getAllByRole('article')).toHaveLength(2)})
it('keeps a literal category named همه separate from the all-products filter',()=>{
  const custom={...catalog,categories:[...catalog.categories,{id:99,title:'همه',icon:'oil',count:1}],products:catalog.products.map((product,index)=>index===0?{...product,category:'همه'}:product)}
  render(<Storefront catalog={custom} cart={[]} setCart={()=>{}} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={()=>{}}/>)
  const [all, category]=screen.getAllByRole('button',{name:'همه'})
  fireEvent.click(category)
  expect(screen.getAllByRole('article')).toHaveLength(1)
  fireEvent.click(all)
  expect(screen.getAllByRole('article')).toHaveLength(custom.products.length)
})
it('submits the header search across all products after clearing an old category filter',()=>{
  show();fireEvent.click(screen.getByRole('button',{name:'لنت و ترمز'}))
  fireEvent.change(screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'}),{target:{value:'FLT-SRK'}})
  expect(screen.queryAllByRole('article')).toHaveLength(0)
  fireEvent.submit(screen.getByRole('search',{name:'جست‌وجوی فروشگاه'}))
  expect(screen.getAllByRole('article')).toHaveLength(2)
})
it('keeps code matches on submit and reopens dismissed suggestions on the next tap',async()=>{
  const user=userEvent.setup()
  show()
  const input=screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'})
  await user.type(input,'FLT - SRK')
  expect(screen.getAllByRole('option')).toHaveLength(2)
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(document.activeElement).toBe(input)
  await user.click(input)
  expect(screen.getAllByRole('option')).toHaveLength(2)
  await user.keyboard('{Enter}')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(screen.getAllByRole('article')).toHaveLength(2)
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای فروشگاه'}))
})
it('reveals source and license while preserving the product detail flow',()=>{show();fireEvent.click(screen.getByRole('button',{name:'مشخصات فیلتر هوای سرکان مناسب پژو ۲۰۶ تیپ ۲'}));expect(screen.getByRole('dialog')).toBeTruthy();expect(screen.getByText(/عکس نمونه؛ برند و بسته‌بندی/)).toBeTruthy();expect(screen.getAllByRole('link').some(link=>link.getAttribute('href')?.startsWith('https://commons.wikimedia.org/'))).toBe(true)})
it('counts only distinct saved favorites still in the catalog',()=>{
  localStorage.setItem('autokala.favorites.v1',JSON.stringify([1,1,0,-1,999,'2',null]))
  show()
  fireEvent.click(screen.getByRole('button',{name:'نشان‌شده‌ها (۱)'}))
  expect(screen.getAllByRole('article')).toHaveLength(1)
})
it('refreshes an open product detail when catalog stock changes',()=>{
  const props={cart:[],setCart:()=>{},user:null,onAccount:()=>{},onRefresh:()=>{},notify:()=>{}}
  const {rerender}=render(<Storefront {...props} catalog={catalog}/>)
  fireEvent.click(screen.getByRole('button',{name:`مشخصات ${catalog.products[0].name}`}))
  rerender(<Storefront {...props} catalog={{...catalog,products:catalog.products.map((p,index)=>index? p:{...p,stock:0})}}/>)
  expect((screen.getByRole('button',{name:'ناموجود'}) as HTMLButtonElement).disabled).toBe(true)
})
it('closes the phone menu with Escape and outside press and restores its trigger focus',()=>{
  show()
  fireEvent.click(screen.getByRole('button',{name:'باز کردن فهرست'}))
  const close=screen.getByRole('button',{name:'بستن فهرست'})
  expect(close.getAttribute('aria-expanded')).toBe('true')
  fireEvent.keyDown(document,{key:'Escape'})
  expect(screen.getByRole('button',{name:'باز کردن فهرست'})).toBe(document.activeElement)
  fireEvent.click(screen.getByRole('button',{name:'باز کردن فهرست'}))
  fireEvent.pointerDown(document.body)
  expect(screen.getByRole('button',{name:'باز کردن فهرست'}).getAttribute('aria-expanded')).toBe('false')
})
it('closes the phone menu when keyboard focus moves past it, but not inside it',()=>{
  show();fireEvent.click(screen.getByRole('button',{name:'باز کردن فهرست'}))
  const button=screen.getByRole('button',{name:'بستن فهرست'})
  for(const inside of [screen.getByRole('button',{name:'راهنمای انتخاب قطعه'}),button]){act(()=>inside.focus());expect(button.getAttribute('aria-expanded')).toBe('true')}
  act(()=>screen.getByRole('button',{name:'دیدن کالاها'}).focus());expect(button.getAttribute('aria-expanded')).toBe('false')
})
it('uses Back to dismiss the phone menu and keeps the section jump on a normal selection',async()=>{
  show()
  const trigger=screen.getByRole('button',{name:'باز کردن فهرست'})
  fireEvent.click(trigger)
  await waitFor(()=>expect(history.state?.hamanDialogs).toBe(1))
  await act(async()=>{
    const moved=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}))
    history.back()
    await moved
  })
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger)
  fireEvent.click(trigger)
  await waitFor(()=>expect(history.state?.hamanDialogs).toBe(1))
  fireEvent.click(screen.getByRole('button',{name:'دسته‌بندی‌ها'}))
  await waitFor(()=>expect(history.state?.hamanDialogs||0).toBe(0))
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'دسته‌بندی کالاها'}))
})
it('mentions choosing a car only when the car finder is shown',()=>{
  const view=render(<Storefront {...none} catalog={catalog}/>);expect(screen.getByText(/^خودرو را انتخاب/)).toBeTruthy()
  view.rerender(<Storefront {...none} catalog={{...catalog,products:catalog.products.map(product=>({...product,vehicles:[]}))}}/>)
  expect(screen.queryByText(/خودرو را انتخاب/)).toBeNull();expect(screen.getByText('نام یا کد کالا را جست‌وجو کنید.')).toBeTruthy()
})
it('blocks a fifty-first distinct product before checkout can reject the basket',()=>{
  const expanded={...catalog,products:Array.from({length:51},(_,index)=>({...catalog.products[0],id:index+1,name:`کالای ${index+1}`}))}
  const setCart=vi.fn(),notify=vi.fn()
  render(<Storefront catalog={expanded} cart={expanded.products.slice(0,50).map(product=>({productId:product.id,quantity:1}))} setCart={setCart} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={notify}/>)
  fireEvent.click(screen.getByRole('button',{name:'افزودن به سبد، کالای 51'}))
  expect(setCart).not.toHaveBeenCalled()
  expect(notify).toHaveBeenCalledWith('سبد حداکثر ۵۰ کالای متفاوت می‌پذیرد. ابتدا یک کالا را حذف کنید.')
})
it('keeps later cart additions when recovering an earlier order',async()=>{
  const firstProduct=catalog.products[0],secondProduct=catalog.products[1]
  const original=[{productId:firstProduct.id,quantity:1}]
  const quote={subtotal:firstProduct.price,shipping:0,total:firstProduct.price,items:[{productId:firstProduct.id,name:firstProduct.name,price:firstProduct.price,quantity:1,lineTotal:firstProduct.price}]}
  let orderCalls=0
  vi.spyOn(network,'api').mockImplementation(async path=>{
    if(path==='/quote')return quote as never
    if(path==='/orders'){
      if(++orderCalls===1)throw new Error('پاسخ ثبت نرسید')
      return {order:{id:'AK-RECOVERED',status:'pending_payment',createdAt:new Date().toISOString(),...quote},receiptToken:'d'.repeat(43)} as never
    }
    return {} as never
  })
  const setCart=vi.fn(),props={catalog,setCart,user:null,onAccount:()=>{},onRefresh:()=>{},notify:()=>{}}
  const view=render(<Storefront {...props} cart={original}/>)
  fireEvent.click(screen.getByRole('button',{name:'سبد خرید، ۱ کالا'}))
  fireEvent.click(screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}))
  await screen.findByRole('button',{name:'ثبت سفارش در انتظار پرداخت'})
  await waitFor(()=>expect((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).disabled).toBe(false))
  for(const [name,value] of [['نام و نام خانوادگی','کاربر نمونه'],['موبایل گیرنده','09123456789'],['ایمیل','buyer@example.test'],['کد پستی','1234567890'],['نشانی کامل','نشانی ساختگی برای آزمون، پلاک ۱۲']])fireEvent.change(screen.getByLabelText(name,{exact:true}),{target:{value}})
  fireEvent.submit((screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement).form!)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button',{name:'بازگشت'}))
  const later=[{productId:firstProduct.id,quantity:3},{productId:secondProduct.id,quantity:2}]
  view.rerender(<Storefront {...props} cart={later}/>)
  fireEvent.click(screen.getByRole('button',{name:'سبد خرید، ۵ کالا'}))
  fireEvent.click(screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}))
  fireEvent.submit((screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}) as HTMLButtonElement).form!)
  await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const update=setCart.mock.calls.at(-1)![0]
  expect(update(later)).toEqual([{productId:firstProduct.id,quantity:2},{productId:secondProduct.id,quantity:2}])
})
it.each([{cart:[]},{cart:[{productId:999999,quantity:1}]}] as {cart:CartItem[]}[])('recovers an unresolved order even when the current basket is empty or invalid: $cart',async({cart})=>{
  const product=catalog.products[0]
  const items=[{productId:product.id,quantity:1}]
  const quote={subtotal:product.price,shipping:0,total:product.price,items:[{productId:product.id,name:product.name,price:product.price,quantity:1,lineTotal:product.price}]}
  const body={items,customer:{name:'کاربر نمونه',email:'buyer@example.test',phone:'09123456789',address:'نشانی ساختگی برای آزمون، پلاک ۱۲',postalCode:'1234567890'},note:'',idempotencyKey:'pending-empty-basket-key',expectedTotal:quote.total}
  sessionStorage.setItem('autokala.pending-order.v1',JSON.stringify({body,quote,ownerId:null}))
  const request=vi.spyOn(network,'api').mockResolvedValue({order:{id:'AK-RECOVERED-EMPTY',status:'pending_payment',createdAt:new Date().toISOString(),...quote},receiptToken:'g'.repeat(43)} as never)
  render(<Storefront catalog={catalog} cart={cart} setCart={()=>{}} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={()=>{}}/>)
  fireEvent.click(screen.getByRole('button',{name:`سبد خرید، ${cart.length?'۱':'۰'} کالا`}))
  expect(screen.getByText('نتیجه یک درخواست سفارش هنوز مشخص نیست.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}))
  fireEvent.submit((screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}) as HTMLButtonElement).form!)
  await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request.mock.calls[0][0]).toBe('/orders')
  expect(JSON.parse(request.mock.calls[0][1]!.body as string)).toEqual(body)
})

it('adds the requested detail quantity atomically and rejects a late stock overflow',()=>{
  const item={...catalog.products[0],stock:4}
  const setCart=vi.fn()
  render(<Storefront catalog={{...catalog,products:[item]}} cart={[{productId:item.id,quantity:1}]} setCart={setCart} user={null} onAccount={()=>{}} onRefresh={()=>{}} notify={()=>{}}/>)
  fireEvent.click(screen.getByRole('button',{name:`مشخصات ${item.name}`}))
  const detail=within(screen.getByRole('dialog',{name:item.name}))
  fireEvent.click(detail.getByRole('button',{name:'زیاد کردن تعداد'}))
  fireEvent.click(detail.getByRole('button',{name:'افزودن به سبد'}))
  const update=setCart.mock.calls[0][0]
  expect(update([{productId:item.id,quantity:1}])).toEqual([{productId:item.id,quantity:3}])
  const changed=[{productId:item.id,quantity:3}]
  expect(update(changed)).toBe(changed)
})

const cards=()=>screen.getAllByRole('article').map(card=>within(card).getByRole('heading').textContent)
const none={cart:[] as CartItem[],setCart:()=>{},user:null,onAccount:()=>{},onRefresh:()=>{},notify:()=>{}}
async function choose(user:ReturnType<typeof userEvent.setup>,label:string,option:string){
  screen.getByRole('combobox',{name:label}).focus()
  await user.keyboard('{ArrowDown}')
  await user.click(await screen.findByRole('option',{name:option}))
  await waitFor(()=>expect(screen.queryByRole('listbox')).toBeNull())
}
it.each([['10W40',1],['۱۰w-۴۰',1],['fltsrk206',1],['FLT SRK 206',1],['برفپاککن',2],['برف پاک کن',2],['شیشهپاککن',1],['نظافت',2],['فیلترها',2],['فیلتـر هوا',1],['لنت،',2],['تیبا',5],['بنز',0]])('search for %s finds %i products',(query,count)=>{
  show();fireEvent.change(screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'}),{target:{value:query}})
  expect(screen.queryAllByRole('article')).toHaveLength(count)
})
it('filters by the chosen vehicle and forgets the choice when its filter is cleared',async()=>{
  const user=userEvent.setup();show()
  await choose(user,'برند خودرو','ایران خودرو');await choose(user,'مدل خودرو','پژو ۲۰۶ تیپ ۲')
  fireEvent.click(screen.getByRole('button',{name:'نمایش قطعات'}))
  expect(cards()).toEqual(catalog.products.filter(product=>product.vehicles.includes('پژو ۲۰۶ تیپ ۲')).map(product=>product.name))
  expect(screen.getByRole('status').textContent).toBe('۵ کالا برای پژو ۲۰۶ تیپ ۲')
  const clear=screen.getByRole('button',{name:'حذف فیلتر خودرو'});clear.focus();fireEvent.click(clear)
  expect(screen.getAllByRole('article')).toHaveLength(12)
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای فروشگاه'}))
  expect(screen.getByRole('combobox',{name:'برند خودرو'}).textContent).toBe('برند خودرو')
  expect(screen.getByRole('combobox',{name:'مدل خودرو'}).textContent).toBe('ابتدا برند')
})
it('sorts by price in both directions',async()=>{
  const user=userEvent.setup();show()
  const byPrice=[...catalog.products].sort((a,b)=>(a.price??0)-(b.price??0)).map(product=>product.name)
  await choose(user,'مرتب‌سازی کالاها','ارزان‌تر');expect(cards()).toEqual(byPrice)
  await choose(user,'مرتب‌سازی کالاها','گران‌تر');expect(cards()).toEqual([...byPrice].reverse())
})
it('offers name sorting instead of ineffective price options when every price is hidden',async()=>{
  const user=userEvent.setup()
  const inquiry={...catalog,settings:{...catalog.settings,inquiryMode:true,checkoutOpen:false},products:catalog.products.map(p=>({...p,price:null,oldPrice:null}))}
  render(<Storefront {...none} catalog={inquiry}/>)
  screen.getByRole('combobox',{name:'مرتب‌سازی کالاها'}).focus()
  await user.keyboard('{ArrowDown}')
  const list=await screen.findByRole('listbox')
  expect(within(list).queryByRole('option',{name:/ارزان‌تر|گران‌تر/})).toBeNull()
  await user.click(within(list).getByRole('option',{name:'نام کالا'}))
  const names=catalog.products.map(product=>product.name)
  expect(cards()).toEqual(names.sort(new Intl.Collator('fa',{numeric:true}).compare))
})
it('clears search suggestions with one press and keeps the selected category',async()=>{
  const user=userEvent.setup()
  show()
  await user.click(screen.getByRole('button',{name:'فیلترها'}))
  const input=screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'})
  await user.type(input,'206')
  expect(screen.getByRole('listbox')).toBeTruthy()
  await user.click(screen.getByRole('button',{name:'پاک کردن جست‌وجو'}))
  expect(document.activeElement).toBe(input)
  expect(input.getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(cards()).toEqual(catalog.products.filter(p=>p.category==='فیلترها').map(p=>p.name))
})
it('keeps the highlighted suggestion in view when moving past the end of the list',()=>{
  show()
  const input=screen.getByRole('combobox',{name:'جست‌وجو در فروشگاه'})
  fireEvent.change(input,{target:{value:'پژو'}})
  const options=screen.getAllByRole('option')
  const last=options[options.length-1]
  const scroll=vi.spyOn(last,'scrollIntoView')
  fireEvent.keyDown(input,{key:'ArrowUp'})
  expect(input.getAttribute('aria-activedescendant')).toBe(last.id)
  expect(scroll).toHaveBeenCalledWith(expect.objectContaining({block:'nearest'}))
  fireEvent.keyDown(input,{key:'Enter'})
  fireEvent.submit(screen.getByRole('search'))
  expect(screen.getByRole('dialog')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'بستن'}))
})
it('lists only reduced products and returns focus to the catalog when that filter is cleared',()=>{
  show();fireEvent.click(screen.getByRole('button',{name:'کالاهای تخفیف‌دار'}))
  expect(cards()).toEqual(catalog.products.filter(product=>product.oldPrice).map(product=>product.name))
  const clear=screen.getByRole('button',{name:'حذف فیلتر تخفیف'});clear.focus();fireEvent.click(clear)
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای فروشگاه'}))
  expect(screen.getAllByRole('article')).toHaveLength(12)
})
it('saves favourites, keeps ones it cannot show, and follows another tab',()=>{
  localStorage.setItem('autokala.favorites.v1','[999]');show()
  const heart=screen.getByRole('button',{name:`نشان کردن ${catalog.products[1].name}`})
  expect(heart.getAttribute('aria-pressed')).toBe('false');fireEvent.click(heart)
  expect(heart.getAttribute('aria-label')).toBe(`نشان کردن ${catalog.products[1].name}`);expect(heart.getAttribute('aria-pressed')).toBe('true')
  expect(JSON.parse(localStorage.getItem('autokala.favorites.v1')!)).toEqual([999,2])
  localStorage.setItem('autokala.favorites.v1','[2,3]')
  act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:'autokala.favorites.v1'}))})
  expect(screen.getByRole('button',{name:'نشان‌شده‌ها (۲)'})).toBeTruthy()
})
it('keeps focus in the favourites list as cards leave it, then says how to save one',()=>{
  localStorage.setItem('autokala.favorites.v1','[1,2]');show()
  fireEvent.click(screen.getByRole('button',{name:'نشان‌شده‌ها (۲)'}))
  fireEvent.click(screen.getByRole('button',{name:`نشان کردن ${catalog.products[0].name}`}))
  const last=screen.getByRole('button',{name:`نشان کردن ${catalog.products[1].name}`})
  expect(document.activeElement).toBe(last);fireEvent.click(last)
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای نشان‌شده'}))
  expect(screen.getByText(/^هنوز کالایی نشان نکرده‌اید/)).toBeTruthy()
})
it('returns focus to the catalog when the card behind a closing product is gone',()=>{
  localStorage.setItem('autokala.favorites.v1','[1]');show()
  fireEvent.click(screen.getByRole('button',{name:'نشان‌شده‌ها (۱)'}))
  const open=screen.getByRole('button',{name:`مشخصات ${catalog.products[0].name}`});open.focus();fireEvent.click(open)
  fireEvent.click(screen.getByRole('button',{name:'نشان کالا'}))
  fireEvent.click(screen.getByRole('button',{name:'بستن'}))
  expect(document.activeElement).toBe(screen.getByRole('heading',{name:'کالاهای نشان‌شده'}))
})
it.each([{stock:300,quantity:99,message:'از هر کالا حداکثر ۹۹ عدد در سبد جا می‌گیرد.'},{stock:5,quantity:5,message:'بیش از موجودی کالا نمی‌توان به سبد افزود.'}])('says which limit blocked adding at stock $stock',({stock,quantity,message})=>{
  const item={...catalog.products[0],stock},notify=vi.fn(),setCart=vi.fn()
  render(<Storefront {...none} catalog={{...catalog,products:[item]}} cart={[{productId:item.id,quantity}]} setCart={setCart} notify={notify}/>)
  fireEvent.click(screen.getByRole('button',{name:`افزودن به سبد، ${item.name}`}))
  expect(notify).toHaveBeenCalledExactlyOnceWith(message);expect(setCart).not.toHaveBeenCalled()
})
it('collapses an empty pre-launch shop to one truthful message',()=>{
  const {container}=render(<Storefront {...none} catalog={{...catalog,products:[],settings:{...catalog.settings,demo:false,checkoutOpen:false}}}/>)
  expect(screen.getByText('کاتالوگ فروشگاه در حال تکمیل است.')).toBeTruthy()
  expect(container.querySelector('#categories,#products,.catalog-toolbar,.vehicle-finder')).toBeNull()
  expect(container.textContent).not.toMatch(/۰ کالا|در انتظار تنظیم/)
  for(const name of ['دیدن کالاها','همه کالاها','دسته‌بندی‌ها','کالاهای تخفیف‌دار','جست‌وجو'])expect(screen.queryByRole('button',{name})).toBeNull()
  expect(screen.queryByRole('link',{name:'رفتن به کالاها'})).toBeNull()
})
it('lets a filled pre-launch catalog be browsed and says that ordering is closed',()=>{
  render(<Storefront {...none} catalog={{...catalog,categories:[...catalog.categories,{id:90,title:'دسته بی‌کالا',icon:'oil',count:0}],settings:{...catalog.settings,demo:false,checkoutOpen:false}}}/>)
  expect(screen.getAllByRole('article')).toHaveLength(12)
  expect(screen.getByText(/^ثبت سفارش هنوز آغاز نشده است/)).toBeTruthy()
  expect(screen.queryByRole('button',{name:/دسته بی‌کالا/})).toBeNull()
})
it('names each card action with its visible words and draws no arrow in a button or link',()=>{
  const {container}=render(<Storefront {...none} catalog={catalog}/>)
  for(const button of container.querySelectorAll('.product-card .action-button'))expect(button.getAttribute('aria-label')).toContain(button.querySelector('.action-idle')!.textContent)
  expect(container.querySelector(':is(button:not([role=combobox]),a) :is([data-icon=arrow],[data-icon=chevron],[data-icon=refresh],[data-icon=download],[data-icon=logout])')).toBeNull()
  for(const button of screen.getAllByRole('button'))expect(button.getAttribute('aria-label')||button.textContent).toBeTruthy()
})
it('states once on the page that the demo catalog is a sample',()=>{
  const {container}=render(<Storefront {...none} catalog={{...catalog,products:catalog.products.map(product=>({...product,brand:'سرکان'}))}}/>)
  expect(container.textContent!.match(/نمونه/g)).toHaveLength(1)
  expect(screen.getByText('قیمت، موجودی، سازگاری و عکس کالاها نمونه‌اند.')).toBeTruthy()
})
it('sends the newsletter number, confirms it and keeps focus',async()=>{
  const request=vi.spyOn(network,'api').mockRejectedValueOnce(new Error('درخواست‌ها زیاد است.')).mockResolvedValue({} as never)
  show()
  fireEvent.change(screen.getByRole('textbox',{name:'موبایل خبرنامه'}),{target:{value:'09123456789'}})
  fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button',{name:'ثبت شماره خبرنامه'}))
  expect((await screen.findByRole('alert')).textContent).toBe('درخواست‌ها زیاد است.')
  expect(document.activeElement).toBe(screen.getByRole('textbox',{name:'موبایل خبرنامه'}))
  fireEvent.click(screen.getByRole('button',{name:'ثبت شماره خبرنامه'}))
  const note=await screen.findByText(/^شماره شما ثبت شد/)
  expect(document.activeElement).toBe(note)
  expect(request.mock.calls.map(([path,options])=>[path,JSON.parse(options!.body as string)])).toEqual(Array(2).fill(['/subscribe',{phone:'09123456789',consent:true}]))
})
it('shows an unresolved order on the page until its result is known',async()=>{
  const product=catalog.products[0],items=[{productId:product.id,quantity:1}]
  const quote={subtotal:product.price,shipping:0,total:product.price,items:[{productId:product.id,name:product.name,price:product.price,quantity:1,lineTotal:product.price}]}
  sessionStorage.setItem('autokala.pending-order.v1',JSON.stringify({body:{items,customer:{name:'کاربر نمونه',email:'buyer@example.test',phone:'09123456789',address:'نشانی ساختگی برای آزمون، پلاک ۱۲',postalCode:'1234567890'},note:'',idempotencyKey:'pending-notice-key-1',expectedTotal:quote.total},quote,ownerId:null}))
  vi.spyOn(network,'api').mockResolvedValue({order:{id:'AK-NOTICE',status:'pending_payment',createdAt:new Date().toISOString(),...quote},receiptToken:'n'.repeat(43)} as never)
  show()
  expect(screen.getByText('نتیجه آخرین سفارش شما هنوز مشخص نیست.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'بررسی سفارش'}))
  fireEvent.submit((screen.getByRole('button',{name:'دریافت نتیجه سفارش قبلی'}) as HTMLButtonElement).form!)
  await waitFor(()=>expect(screen.queryByText('نتیجه آخرین سفارش شما هنوز مشخص نیست.')).toBeNull())
  fireEvent.click(screen.getByRole('button',{name:'بستن'}))
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'سبد خرید، ۰ کالا'}))
})
it('re-reads the catalog when checkout meets a stock conflict, so the cart can be corrected',async()=>{
  const item=catalog.products[0]
  vi.spyOn(network,'api').mockRejectedValue(new network.ApiError('موجودی کافی نیست.',409,'stock_conflict'))
  function Shop(){
    const [current,setCurrent]=useState(catalog)
    return <Storefront {...none} catalog={current} cart={[{productId:item.id,quantity:3}]} onRefresh={()=>setCurrent({...catalog,products:catalog.products.map(product=>product.id===item.id?{...product,stock:1}:product)})}/>
  }
  render(<Shop/>)
  fireEvent.click(screen.getByRole('button',{name:'سبد خرید، ۳ کالا'}))
  fireEvent.click(screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}))
  const checkout=await screen.findByRole('dialog',{name:'تکمیل سفارش'})
  await within(checkout).findByRole('alert')
  fireEvent.click(within(checkout).getByRole('button',{name:/سبد/}))
  expect(await screen.findByText(/موجودی فعلی: ۱ عدد/)).toBeTruthy()
  expect((screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}) as HTMLButtonElement).disabled).toBe(true)
})
it('follows a basket that another tab changes during checkout, but not its own completed order',async()=>{
  const line=(id:number,quantity:number)=>({productId:id,quantity}),price=(id:number)=>catalog.products[id-1].price!
  const quoteOf=(items:CartItem[])=>{const lines=items.map(item=>({...item,name:catalog.products[item.productId-1].name,price:price(item.productId),lineTotal:price(item.productId)*item.quantity})),subtotal=lines.reduce((sum,item)=>sum+item.lineTotal,0);return {items:lines,subtotal,shipping:0,total:subtotal}}
  const request=vi.spyOn(network,'api').mockImplementation(async(path,options)=>{const {items}=JSON.parse(options!.body as string);return (path==='/quote'?quoteOf(items):{order:{id:'AK-TWO-TABS',status:'pending_payment',createdAt:new Date().toISOString(),...quoteOf(items)}}) as never})
  const notify=vi.fn(),props={...none,catalog,notify},view=render(<Storefront {...props} cart={[line(1,1),line(2,2)]}/>)
  const quotes=()=>request.mock.calls.filter(([path])=>path==='/quote').map(([,options])=>JSON.parse(options!.body as string).items)
  const submit=()=>screen.getByRole('button',{name:'ثبت سفارش در انتظار پرداخت'}) as HTMLButtonElement
  fireEvent.click(screen.getByRole('button',{name:'سبد خرید، ۳ کالا'}));fireEvent.click(screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}))
  await waitFor(()=>expect(submit().disabled).toBe(false))
  view.rerender(<Storefront {...props} cart={[line(1,1),line(2,2),line(3,1)]}/>);expect(quotes()).toHaveLength(1);expect(notify).not.toHaveBeenCalled()
  view.rerender(<Storefront {...props} cart={[line(2,2)]}/>);await waitFor(()=>expect(submit().disabled).toBe(false))
  expect(quotes()[1]).toEqual([line(2,2)]);expect(notify).toHaveBeenCalledExactlyOnceWith('سبد خرید در صفحه دیگری تغییر کرد.')
  view.rerender(<Storefront {...props} cart={[]}/>);expect(submit().disabled).toBe(true);expect(within(screen.getByRole('dialog')).getByText('سبد خرید خالی است.')).toBeTruthy()
  view.rerender(<Storefront {...props} cart={[]}/>);notify.mockClear()
  fireEvent.click(screen.getByRole('button',{name:'بازگشت'}));view.rerender(<Storefront {...props} cart={[line(1,1)]}/>)
  fireEvent.click(screen.getByRole('button',{name:'سبد خرید، ۱ کالا'}));fireEvent.click(screen.getByRole('button',{name:'تکمیل مشخصات و ثبت سفارش'}))
  await waitFor(()=>expect(submit().disabled).toBe(false))
  for(const [name,value] of [['نام و نام خانوادگی','کاربر نمونه'],['موبایل گیرنده','09123456789'],['ایمیل','buyer@example.test'],['کد پستی','1234567890'],['نشانی کامل','نشانی ساختگی برای آزمون، پلاک ۱۲']])fireEvent.change(screen.getByLabelText(name,{exact:true}),{target:{value}})
  fireEvent.submit(submit().form!);await screen.findByText('سفارش ثبت شد. پرداخت هنوز انجام نشده است.')
  const asked=quotes().length;view.rerender(<Storefront {...props} cart={[]}/>);expect(quotes()).toHaveLength(asked);expect(notify).not.toHaveBeenCalled()
})
