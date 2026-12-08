import { useEffect, useLayoutEffect, useState, type RefObject } from 'react'

const easing = 'cubic-bezier(0.23, 1, 0.32, 1)'
const shifted = 'translateY(12px) scale(.98)'
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const byKeyboard = () => document.documentElement.dataset.input === 'keyboard'

/** Puts an inert copy in place of a surface that is being removed, so it can fade while the page is already usable. */
function ghostOf(node: HTMLElement) {
  const ghost = node.cloneNode(true) as HTMLElement
  const source = [node, ...node.querySelectorAll<HTMLElement>('*')]
  const copy = [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]
  ghost.inert = true
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.pointerEvents = 'none'
  copy.forEach((element, index) => {
    for (const name of ['id', 'role', 'aria-modal']) element.removeAttribute(name)
    // Entrance effects would otherwise play again in the copy.
    element.style.animation = element.style.transition = 'none'
    if (element.matches('textarea,select,input:not([type=file],[type=password])')) (element as HTMLInputElement).value = (source[index] as HTMLInputElement).value
  })
  const scrolled = source.map(element => element.scrollTop)
  node.before(ghost)
  scrolled.forEach((top, index) => {if (top) copy[index].scrollTop = top})
  return ghost
}

/** Fades out a surface that is about to be removed, from wherever it currently is. A dialog passes its panel, the surface's only child. */
export function fadeOut(surface: HTMLElement, panel?: HTMLElement, entering = false) {
  // Keyboard actions finish at once, except that a half-shown dialog still fades from its current position.
  if (!surface.animate || !surface.isConnected || (byKeyboard() && !entering)) return
  const still = reducedMotion() || byKeyboard()
  const opacity = getComputedStyle(surface).opacity
  const style = panel && getComputedStyle(panel)
  const from = style && {opacity: style.opacity, transform: style.transform}
  const ghost = ghostOf(surface)
  const exit = ghost.animate([{opacity}, {opacity: 0}], {duration: still ? 120 : 180, easing, fill: 'forwards'})
  if (from) ghost.firstElementChild?.animate([from, still ? from : {opacity: 0, transform: shifted}], {duration: 180, easing, fill: 'forwards'})
  const remove = () => ghost.remove()
  void exit.finished.then(remove, remove)
}

/** Plays a dialog's entrance and returns its exit, to run just before the dialog is removed. */
export function dialogMotion(panel: HTMLElement) {
  const backdrop = panel.parentElement!
  const entrance: Animation[] = []
  if (backdrop.animate && !byKeyboard()) {
    const reduced = reducedMotion()
    entrance.push(backdrop.animate([{opacity: 0}, {opacity: 1}], {duration: reduced ? 120 : 220, easing}))
    if (!reduced) entrance.push(panel.animate([{opacity: 0, transform: shifted}, {opacity: 1, transform: 'none'}], {duration: 250, easing}))
  }
  return () => fadeOut(backdrop, panel, entrance.some(animation => animation.playState === 'running'))
}

/** Modal animates itself; this adds the busy guard, the closing state and, for a step shown inside the dialog, its reveal. */
export function useDialogMotion(surface: RefObject<HTMLDivElement | null>, busy: boolean, onClose: () => void, revealSelector?: string) {
  const [closing, setClosing] = useState(false)
  useLayoutEffect(() => {
    const target = revealSelector ? surface.current?.querySelector<HTMLElement>(revealSelector) : null
    if (!target) return
    target.scrollTop = 0
    target.querySelector<HTMLElement>('[role=status]')?.focus({preventScroll: true})
    if (!target.animate || byKeyboard()) return
    const reduced = reducedMotion()
    const reveal = target.animate([reduced ? {opacity: 0} : {opacity: 0, transform: 'translateY(10px)'}, {opacity: 1, transform: 'none'}], {duration: reduced ? 120 : 250, easing})
    return () => reveal.cancel()
  }, [surface, revealSelector])
  // The dialog normally unmounts at once. If its owner keeps it open, it must become usable again.
  useEffect(() => {
    if (!closing) return
    const timer = setTimeout(() => setClosing(false), 400)
    return () => clearTimeout(timer)
  }, [closing])
  return {closing, requestClose: () => {if (!busy && !closing) {setClosing(true);onClose()}}}
}
