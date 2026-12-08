import { describe,it,expect,vi } from 'vitest'
import { act,renderHook } from '@testing-library/react'
import { sanitizeCart,loadCart,saveCart,useCart,useFavorites,CART_KEY,FAVORITES_KEY } from '../../src/storage'

describe('cart persistence boundary',()=>{
  it('rejects corrupt entries and merges duplicates without exceeding server limits',()=>{
    expect(sanitizeCart([null,5,{}, {productId:-1,quantity:1},{productId:1,quantity:'2'},{productId:1,quantity:2},{productId:1,quantity:98},{productId:2,quantity:0},{productId:3,quantity:1.5},{productId:2147483648,quantity:1}])).toEqual([{productId:1,quantity:99}])
    expect(sanitizeCart(Array.from({length:80},(_,index)=>({productId:index+1,quantity:1})))).toHaveLength(50)
  })
  it('recovers from broken JSON and non-array storage',()=>{for(const data of ['{','null','{}','4']){localStorage.setItem(CART_KEY,data);expect(loadCart()).toEqual([])}})
  it('round trips valid quantities and sanitizes writes',()=>{saveCart([{productId:2,quantity:3},{productId:2,quantity:1}]);expect(loadCart()).toEqual([{productId:2,quantity:4}])})
  it('keeps the page usable when storage is blocked',()=>{vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw new Error('blocked')});vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('blocked')});expect(loadCart()).toEqual([]);expect(()=>saveCart([{productId:1,quantity:1}])).not.toThrow()})
})

describe('state shared between tabs',()=>{
  const otherTab=(key:string,value:unknown)=>act(()=>{localStorage.setItem(key,JSON.stringify(value));window.dispatchEvent(new StorageEvent('storage',{key}))})
  it('adopts another tab\'s cart without writing it back, then adds to it',()=>{
    const {result}=renderHook(useCart)
    const write=vi.spyOn(Storage.prototype,'setItem')
    otherTab(CART_KEY,[{productId:2,quantity:1},{productId:-1,quantity:1}])
    expect(result.current[0]).toEqual([{productId:2,quantity:1}]);expect(write).toHaveBeenCalledOnce()
    act(()=>result.current[1](cart=>[...cart,{productId:3,quantity:1}]))
    expect(loadCart()).toEqual([{productId:2,quantity:1},{productId:3,quantity:1}])
    otherTab(CART_KEY,[]);expect(result.current[0]).toEqual([])
  })
  it('ignores other keys and catches up when a frozen tab is shown again',()=>{
    const {result}=renderHook(useCart)
    localStorage.setItem(CART_KEY,'[{"productId":5,"quantity":2}]')
    act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:'autokala.receipts.v1'}))});expect(result.current[0]).toEqual([])
    act(()=>{window.dispatchEvent(new Event('pageshow'))});expect(result.current[0]).toEqual([{productId:5,quantity:2}])
  })
  it('keeps items on screen when this browser cannot save them',()=>{
    const {result}=renderHook(useCart)
    vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw new Error('full')})
    act(()=>result.current[1]([{productId:1,quantity:1}]))
    act(()=>{window.dispatchEvent(new Event('pageshow'))});expect(result.current[0]).toEqual([{productId:1,quantity:1}])
  })
  it('shares favorites and drops damaged entries',()=>{
    localStorage.setItem(FAVORITES_KEY,'[1,1,"2",-3]')
    const {result}=renderHook(useFavorites);expect(result.current[0]).toEqual([1])
    otherTab(FAVORITES_KEY,[1,4]);expect(result.current[0]).toEqual([1,4])
    act(()=>result.current[1](ids=>ids.filter(id=>id!==1)));expect(localStorage.getItem(FAVORITES_KEY)).toBe('[4]')
  })
})
