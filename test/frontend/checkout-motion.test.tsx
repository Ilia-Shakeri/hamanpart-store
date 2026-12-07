import { afterEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, act } from '@testing-library/react'
import { useRef } from 'react'
import { useCheckoutMotion } from '../../src/checkout-motion'

const original = Object.getOwnPropertyDescriptor(Element.prototype, 'animate')
afterEach(() => {
  vi.useRealTimers()
  if (original) Object.defineProperty(Element.prototype, 'animate', original)
  else delete (Element.prototype as Partial<Element>).animate
  delete document.documentElement.dataset.input
})
function Surface({busy=false, close}: {busy?:boolean;close:()=>void}) {
  const node=useRef<HTMLDivElement>(null)
  const {closing,requestClose}=useCheckoutMotion(node,false,busy,close)
  return <div ref={node}><button onClick={requestClose}>close</button><span>{closing?'closing':'open'}</span></div>
}
it('closes once without waiting for motion and unlocks if its owner keeps it open',()=>{
  vi.useFakeTimers()
  const close=vi.fn();render(<Surface close={close}/>)
  fireEvent.click(screen.getByText('close'));fireEvent.click(screen.getByText('close'))
  expect(close).toHaveBeenCalledOnce();expect(screen.getByText('closing')).toBeTruthy()
  act(()=>vi.advanceTimersByTime(400))
  expect(screen.getByText('open')).toBeTruthy()
  fireEvent.click(screen.getByText('close'));expect(close).toHaveBeenCalledTimes(2)
})
it.each([['full',true],['reduced',false]])('reveals the receipt from its top with focus, using %s motion',(_mode,travels)=>{
  const animate=vi.fn(()=>({cancel:vi.fn()}));Object.defineProperty(Element.prototype,'animate',{configurable:true,value:animate})
  if(!travels)vi.mocked(window.matchMedia).mockReturnValue({matches:true} as MediaQueryList)
  function Receipt(){const node=useRef<HTMLDivElement>(null);useCheckoutMotion(node,true,false,()=>{});return <div ref={node}><div className="checkout-receipt"><p role="status" tabIndex={-1}>ثبت شد</p></div></div>}
  render(<Receipt/>)
  expect(document.activeElement).toBe(screen.getByRole('status'))
  const [frames]=animate.mock.calls[0] as unknown as [Keyframe[]]
  expect('transform' in frames[0]).toBe(travels)
})
it.each(['keyboard','reduced'])('skips movement for %s and blocks close while submitting',mode=>{
  const animate=vi.fn();Object.defineProperty(Element.prototype,'animate',{configurable:true,value:animate})
  if(mode==='keyboard')document.documentElement.dataset.input='keyboard'
  else vi.mocked(window.matchMedia).mockReturnValue({matches:true} as MediaQueryList)
  const close=vi.fn();const view=render(<Surface busy close={close}/>)
  fireEvent.click(screen.getByText('close'));expect(close).not.toHaveBeenCalled()
  view.rerender(<Surface close={close}/>);fireEvent.click(screen.getByText('close'))
  expect(close).toHaveBeenCalledOnce();expect(animate).not.toHaveBeenCalled()
})
