import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { CartItem } from './types'

export const CART_KEY = 'autokala.cart.v1'
export function sanitizeCart(value: unknown): CartItem[] {
  if(!Array.isArray(value))return []
  const combined=new Map<number,number>()
  for(const item of value)if(item && typeof item==='object' && Number.isSafeInteger(item.productId) && item.productId>0 && item.productId<=2147483647 && Number.isSafeInteger(item.quantity) && item.quantity>0 && item.quantity<=99)combined.set(item.productId,Math.min(99,(combined.get(item.productId)||0)+item.quantity))
  return [...combined].slice(0,50).map(([productId,quantity])=>({productId,quantity}))
}
export function loadCart(): CartItem[] {try{return sanitizeCart(JSON.parse(localStorage.getItem(CART_KEY)||'[]'))}catch{return []}}
export function saveCart(cart:CartItem[]): void {try{localStorage.setItem(CART_KEY,JSON.stringify(sanitizeCart(cart)))}catch{/* Private browsing can disable persistent storage. */}}

export const FAVORITES_KEY = 'autokala.favorites.v1'
export function loadFavorites(): number[] {try{const value:unknown=JSON.parse(localStorage.getItem(FAVORITES_KEY)||'[]');return Array.isArray(value)?[...new Set<number>(value.filter((id:unknown):id is number=>Number.isSafeInteger(id)&&Number(id)>0&&Number(id)<=2147483647))]:[]}catch{return []}}
export function saveFavorites(favorites:number[]): void {try{localStorage.setItem(FAVORITES_KEY,JSON.stringify(favorites))}catch{/* Favorites still work for the current visit. */}}

/** State kept in localStorage and shared by every open tab of the shop. */
function useStored<T>(key:string,load:()=>T,save:(value:T)=>void):[T,Dispatch<SetStateAction<T>>]{
  const text=()=>{try{return localStorage.getItem(key)}catch{return undefined}}
  const [value,setValue]=useState(load)
  const known=useRef<string|null|undefined>(undefined)
  const received=useRef<T|undefined>(undefined)
  useEffect(()=>{
    if(value!==received.current)save(value)
    known.current=text()
  },[value])
  useEffect(()=>{
    // Comparing with the last stored text keeps the items on screen when this tab could not save them.
    const refresh=()=>{if(text()===known.current)return;known.current=text();received.current=load();setValue(received.current)}
    const changed=(event:StorageEvent)=>{if(event.key===key||event.key===null)refresh()}
    window.addEventListener('storage',changed);window.addEventListener('pageshow',refresh);document.addEventListener('visibilitychange',refresh)
    return()=>{window.removeEventListener('storage',changed);window.removeEventListener('pageshow',refresh);document.removeEventListener('visibilitychange',refresh)}
  },[])
  return [value,setValue]
}
export const useCart = () => useStored(CART_KEY,loadCart,saveCart)
export const useFavorites = () => useStored(FAVORITES_KEY,loadFavorites,saveFavorites)
