import { afterEach, beforeEach, vi } from 'vitest'
import { cleanup } from '@testing-library/react'

class ResizeObserverStub { observe(){} unobserve(){} disconnect(){} }
globalThis.ResizeObserver=ResizeObserverStub
if(!window.PointerEvent)Object.defineProperty(window,'PointerEvent',{value:MouseEvent,configurable:true})
Element.prototype.scrollIntoView=()=>{}
Element.prototype.hasPointerCapture=()=>false
Element.prototype.setPointerCapture=()=>{}
Element.prototype.releasePointerCapture=()=>{}
// A fresh stub for every test: restoreMocks does not undo an override placed on a vi.fn().
beforeEach(()=>{window.matchMedia=vi.fn((query:string):MediaQueryList=>({matches:false,media:query,onchange:null,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){},dispatchEvent(){return false}}))})
afterEach(()=>{cleanup();localStorage.clear();sessionStorage.clear();document.body.style.overflow='';delete document.documentElement.dataset.input;vi.unstubAllGlobals()})
