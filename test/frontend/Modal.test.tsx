import { StrictMode,useState } from 'react'
import { afterEach,describe,it,expect,vi } from 'vitest'
import { act,render,screen,fireEvent,waitFor } from '@testing-library/react'
import { Modal } from '../../src/Modal'

it('isolates the background and restores focus, scroll and inert state on close',()=>{
  const root=document.createElement('div');root.id='root';document.body.append(root)
  const opener=document.createElement('button');opener.textContent='باز کن';document.body.append(opener);opener.focus()
  const close=vi.fn()
  const {unmount}=render(<Modal title="آزمون" onClose={close}><button>آخر</button></Modal>,{container:root})
  expect(root.inert).toBe(true);expect(document.body.style.overflow).toBe('hidden');expect(document.activeElement).toBe(screen.getByRole('button',{name:'بستن'}))
  const last=screen.getByRole('button',{name:'آخر'});last.focus();fireEvent.keyDown(last,{key:'Tab'});expect(document.activeElement).toBe(screen.getByRole('button',{name:'بستن'}))
  fireEvent.keyDown(document.activeElement!,{key:'Escape'});expect(close).toHaveBeenCalledOnce()
  unmount();expect(root.inert).toBe(false);expect(document.body.style.overflow).toBe('');expect(document.activeElement).toBe(opener);root.remove();opener.remove()
})
it.each([[1009,true],[1024,false]])('keeps the place of a scrollbar only while a dialog hides it (page width %i of 1024)',(width,kept)=>{
  vi.spyOn(Element.prototype,'clientWidth','get').mockReturnValue(width)
  const first=render(<Modal title="اول" onClose={()=>{}}>اول</Modal>),html=document.documentElement;expect(html.hasAttribute('data-scrollbar')).toBe(kept)
  vi.restoreAllMocks();const second=render(<Modal title="دوم" onClose={()=>{}}>دوم</Modal>);first.unmount();expect(html.hasAttribute('data-scrollbar')).toBe(kept)
  second.unmount();expect(html.hasAttribute('data-scrollbar')).toBe(false)
})
it('keeps scroll locked when stacked dialogs close in either order',()=>{
  const first=render(<Modal title="اول" onClose={()=>{}}>اول</Modal>)
  const second=render(<Modal title="دوم" onClose={()=>{}}>دوم</Modal>)
  first.unmount();expect(document.body.style.overflow).toBe('hidden')
  second.unmount();expect(document.body.style.overflow).toBe('')
})
it('does not let a prevented menu Escape close its parent modal',()=>{
  const close=vi.fn();render(<Modal title="آزمون" onClose={close}><button onKeyDown={event=>event.preventDefault()}>فهرست</button></Modal>)
  fireEvent.keyDown(screen.getByRole('button',{name:'فهرست'}),{key:'Escape'});expect(close).not.toHaveBeenCalled()
})
it('keeps footer purchase actions inside the focus cycle',()=>{
  render(<Modal title="کالا" onClose={()=>{}} footer={<button>افزودن به سبد</button>}><p>شرح کالا</p></Modal>)
  const purchase=screen.getByRole('button',{name:'افزودن به سبد'});purchase.focus()
  fireEvent.keyDown(purchase,{key:'Tab'})
  expect(document.activeElement).toBe(screen.getByRole('button',{name:'بستن'}))
})
it('makes the lower dialog inert and restores its focus after the top one closes',()=>{
  const closeFirst=vi.fn(),closeSecond=vi.fn()
  render(<Modal title="اول" onClose={closeFirst}><button>ادامه</button></Modal>)
  const opener=screen.getByRole('button',{name:'ادامه'});opener.focus()
  const second=render(<Modal title="دوم" onClose={closeSecond}>دوم</Modal>)
  expect(screen.getByRole('dialog',{name:'اول'}).inert).toBe(true)
  fireEvent.keyDown(screen.getAllByRole('button',{name:'بستن'}).at(-1)!,{key:'Escape'})
  expect(closeSecond).toHaveBeenCalledOnce();expect(closeFirst).not.toHaveBeenCalled()
  second.unmount()
  expect(screen.getByRole('dialog',{name:'اول'}).inert).toBe(false)
  expect(document.activeElement).toBe(opener)
})
it('keeps a dialog open when a press starts on its panel and ends on the scrim',()=>{
  const close=vi.fn();render(<Modal title="آزمون" onClose={close}>متن</Modal>)
  const dialog=screen.getByRole('dialog'),backdrop=dialog.parentElement!
  fireEvent.pointerDown(dialog);fireEvent.click(backdrop);expect(close).not.toHaveBeenCalled()
  fireEvent.pointerDown(backdrop);fireEvent.click(backdrop);expect(close).toHaveBeenCalledOnce()
})
it('reclaims body Tab when a pending dialog has no enabled controls',()=>{
  const view=(busy:boolean)=><Modal title="در حال ثبت" onClose={()=>{}} closeDisabled={busy}><fieldset disabled={busy}><input aria-label="نام"/><button>ثبت</button></fieldset></Modal>
  const {rerender}=render(view(false))
  const close=screen.getByRole('button',{name:'بستن'})
  rerender(view(true));close.blur()
  const event=new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})
  document.body.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(screen.getByRole('dialog'))
})
it('visits section toggles and skips the content of closed sections while cycling focus',()=>{
  render(<Modal title="کالا" onClose={()=>{}}><button>نشان</button><details open><summary>مشخصات</summary><a href="#code">کد</a></details><details><summary>خودروها</summary><a href="#list">فهرست</a></details></Modal>)
  const close=screen.getByRole('button',{name:'بستن'}),vehicles=screen.getByText('خودروها')
  vi.spyOn(vehicles,'focus')
  fireEvent.keyDown(close,{key:'Tab',shiftKey:true})
  expect(vehicles.focus).toHaveBeenCalledOnce()
  screen.getByText('کد').focus();expect(fireEvent.keyDown(document.activeElement!,{key:'Tab'})).toBe(true)
})
it('can name a dialog differently from its heading and keep it open on a scrim press',()=>{
  const close=vi.fn();render(<Modal title="جزئیات کالا" label="روغن موتور" dismissOnBackdrop={false} onClose={close}>متن</Modal>)
  const dialog=screen.getByRole('dialog',{name:'روغن موتور'}),backdrop=dialog.parentElement!
  expect(screen.getByRole('heading',{name:'جزئیات کالا'})).toBeTruthy()
  fireEvent.pointerDown(backdrop);fireEvent.click(backdrop);expect(close).not.toHaveBeenCalled()
  fireEvent.keyDown(dialog,{key:'Escape'});expect(close).toHaveBeenCalledOnce()
})
it('returns focus to the pressed control in browsers that do not focus buttons on click',()=>{
  render(<button>باز کن</button>)
  const opener=screen.getByRole('button',{name:'باز کن'});fireEvent.click(opener)
  expect(document.activeElement).toBe(document.body)
  const dialog=render(<Modal title="آزمون" onClose={()=>{}}>متن</Modal>)
  dialog.unmount();expect(document.activeElement).toBe(opener)
})

describe('browser Back',()=>{
  const depth=()=>history.state?.hamanDialogs??0
  const settled=(count:number)=>waitFor(()=>expect(depth()).toBe(count))
  const back=(steps=1)=>act(async()=>{const moved=new Promise(resolve=>window.addEventListener('popstate',resolve,{once:true}));history.go(-steps);await moved})
  function Shop({busy=false,stay=false}:{busy?:boolean;stay?:boolean}) {
    const [open,setOpen]=useState<string[]>([])
    const close=(name:string)=>{if(!stay)setOpen(current=>current.filter(value=>value!==name))}
    return <><button onClick={()=>setOpen(['کالا'])}>کالا باز شود</button>{open.map(name=><Modal key={name} title={name} closeDisabled={busy} onClose={()=>close(name)}>
      <button onClick={()=>setOpen(current=>[...current,'تصویر'])}>تصویر باز شود</button><button onClick={()=>setOpen(['سبد'])}>رفتن به سبد</button>
    </Modal>)}</>
  }
  const names=()=>screen.queryAllByRole('dialog',{hidden:true}).map(dialog=>dialog.getAttribute('aria-label'))
  const press=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  afterEach(async()=>{vi.useRealTimers();await settled(0)})

  it('closes only the topmost dialog each time and stays on the page',async()=>{
    render(<StrictMode><Shop/></StrictMode>)
    press('کالا باز شود');await settled(1)
    press('تصویر باز شود');await settled(2)
    await back();expect(names()).toEqual(['کالا']);expect(depth()).toBe(1)
    await back();expect(names()).toEqual([]);expect(depth()).toBe(0)
  })
  it('removes the entry when a dialog closes any other way',async()=>{
    render(<Shop/>);const before=history.length
    press('کالا باز شود');await settled(1)
    fireEvent.keyDown(screen.getByRole('dialog'),{key:'Escape'})
    expect(names()).toEqual([]);await settled(0)
    press('کالا باز شود');await settled(1)
    expect(history.length).toBeLessThanOrEqual(before+1)
    press('بستن');await settled(0)
  })
  it('keeps one entry when a dialog hands over to another in the same update',async()=>{
    render(<Shop/>);press('کالا باز شود');await settled(1)
    const traverse=vi.spyOn(history,'go'),push=vi.spyOn(history,'pushState')
    press('رفتن به سبد');await act(async()=>{})
    expect(names()).toEqual(['سبد']);expect(traverse).not.toHaveBeenCalled();expect(push).not.toHaveBeenCalled()
    await back();expect(names()).toEqual([])
  })
  it('puts the entry back when a busy dialog refuses to close',async()=>{
    const view=render(<Shop/>);press('کالا باز شود');await settled(1)
    view.rerender(<Shop busy/>);await back()
    await settled(1);expect(names()).toEqual(['کالا'])
    view.rerender(<Shop/>);await back();expect(names()).toEqual([])
  })
  it('puts the entry back when closing leaves the dialog open',async()=>{
    const view=render(<Shop stay/>);press('کالا باز شود');await settled(1)
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});await back();expect(depth()).toBe(0)
    act(()=>vi.advanceTimersByTime(400));vi.useRealTimers()
    expect(depth()).toBe(1);expect(names()).toEqual(['کالا'])
    view.rerender(<Shop/>);await back();expect(names()).toEqual([])
  })
  it('ignores Forward into an entry whose dialog is already closed',async()=>{
    render(<Shop/>);press('کالا باز شود');await settled(1)
    await back();await back(-1);await settled(0);expect(names()).toEqual([])
  })
})

describe('dialog motion',()=>{
  const originalAnimate=Object.getOwnPropertyDescriptor(Element.prototype,'animate')
  afterEach(()=>{
    if(originalAnimate)Object.defineProperty(Element.prototype,'animate',originalAnimate)
    else delete (Element.prototype as Partial<Element>).animate
    delete document.documentElement.dataset.input
  })
  function animations(){
    const records:{node:Element;frames:Keyframe[];finish:()=>void}[]=[]
    Object.defineProperty(Element.prototype,'animate',{configurable:true,value(this:Element,frames:Keyframe[]){
      let finish!:()=>void
      const finished=new Promise<void>(resolve=>{finish=resolve})
      records.push({node:this,frames,finish});return {playState:'running',cancel(){},finished}
    }})
    return records
  }
  it('fades panel and backdrop in, then fades an inert copy while the page is already usable',async()=>{
    const records=animations()
    const root=document.createElement('div');root.id='root';document.body.append(root)
    const view=render(<Modal title="آزمون" onClose={()=>{}}><textarea id="note" aria-label="یادداشت" defaultValue=""/></Modal>,{container:root})
    const dialog=screen.getByRole('dialog'),backdrop=dialog.parentElement!
    expect(records.map(record=>record.node)).toEqual([backdrop,dialog])
    fireEvent.change(screen.getByRole('textbox'),{target:{value:'تماس عصر'}})
    view.unmount()
    expect(root.inert).toBe(false);expect(document.body.style.overflow).toBe('')
    expect(document.querySelector('[role=dialog]')).toBeNull();expect(document.getElementById('note')).toBeNull()
    const ghost=document.querySelector<HTMLElement>('.modal-backdrop')!
    expect(ghost).not.toBe(backdrop);expect(ghost.inert).toBe(true);expect(ghost.getAttribute('aria-hidden')).toBe('true')
    expect(ghost.querySelector('textarea')!.value).toBe('تماس عصر')
    records.find(record=>record.node===ghost)!.finish()
    await waitFor(()=>expect(document.querySelector('.modal-backdrop')).toBeNull())
    root.remove()
  })
  it('leaves from its current position when closed by keyboard during the entrance',()=>{
    const records=animations();const view=render(<Modal title="آزمون" onClose={()=>{}}>متن</Modal>)
    const {parentElement}=screen.getByRole('dialog')
    parentElement!.style.opacity='.4';document.documentElement.dataset.input='keyboard';view.unmount()
    const ghost=document.querySelector('.modal-backdrop')!
    expect(records.find(record=>record.node===ghost)!.frames).toEqual([{opacity:'0.4'},{opacity:0}])
    ghost.remove()
  })
  it('only changes opacity under reduced motion and stays still for keyboard use',()=>{
    const records=animations()
    vi.spyOn(window,'matchMedia').mockImplementation(query=>({matches:query==='(prefers-reduced-motion: reduce)'}) as MediaQueryList)
    const view=render(<Modal title="آزمون" onClose={()=>{}}>متن</Modal>);view.unmount()
    expect(records.length).toBeGreaterThan(1)
    for(const {frames} of records)expect(frames[0].transform).toBe(frames[1].transform)
    document.querySelector('.modal-backdrop')!.remove();records.length=0
    document.documentElement.dataset.input='keyboard'
    render(<Modal title="آزمون" onClose={()=>{}}>متن</Modal>).unmount()
    expect(records).toHaveLength(0);expect(document.querySelector('.modal-backdrop')).toBeNull()
  })
})
