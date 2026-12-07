import { useLayoutEffect, useState } from 'react'
import { api } from './api'

// Chromium gives a failed stylesheet a sheet whose rules cannot be read.
const unstyled = (link: HTMLLinkElement) => {try {return !link.sheet?.cssRules.length} catch {return true}}
// The bundler asks for a stylesheet only once, so one that failed has to be requested again before its screen can be shown.
const restyle = () => Promise.all([...document.querySelectorAll<HTMLLinkElement>('link[rel=stylesheet]')].filter(unstyled).map(link => new Promise((resolve, reject) => {
  const again = link.cloneNode() as HTMLLinkElement
  again.onload = resolve
  again.onerror = reject
  link.replaceWith(again)
})))

/** Wraps a dynamic import. Safari can keep answering with a remembered failure, and a deployment removes the files an old tab asks for, so a repeated failure reloads the page once the server answers. */
export function retryable<T>(load: () => Promise<T>) {
  let failed = false
  return () => (failed ? restyle().then(load) : load()).catch(async failure => {
    if (failed) await api('/context').then(() => window.location.reload())
    failed = true
    throw failure
  })
}

/** Loads a code-split screen into state once it is wanted. React.lazy never retries a failed import and holds a loaded one behind its fallback for about 300 ms. */
export function useScreen<T>(load: () => Promise<T>, wanted: boolean) {
  const [screen, setScreen] = useState<{value: T} | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useLayoutEffect(() => {
    if (!wanted || screen) return
    let active = true
    setFailed(false)
    load().then(value => {if (active) setScreen({value})}, () => {if (active) setFailed(true)})
    return () => {active = false}
  }, [wanted, attempt])
  return {screen: screen?.value, failed, retry: () => setAttempt(value => value + 1)}
}
