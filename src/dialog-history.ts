// Every open dialog owns one history entry, so browser Back closes the topmost dialog instead of leaving the shop.
// history.state records how many dialog entries lie behind the current one; sync() moves it toward the number of open dialogs.
type Hold = {close: () => boolean; leaving: boolean; timer?: ReturnType<typeof setTimeout>}
const KEY = 'hamanDialogs'
const holds: Hold[] = []
let scheduled = false
let traversing: ReturnType<typeof setTimeout> | undefined

const open = () => holds.filter(hold => !hold.leaving)
const depth = () => {const value = history.state?.[KEY];return Number.isSafeInteger(value) && value > 0 ? value as number : 0}
// Waiting for the microtask lets one dialog hand over to another without touching the history.
function schedule() {
  if (scheduled) return
  scheduled = true
  void Promise.resolve().then(() => {scheduled = false;sync()})
}
function sync() {
  // A traversal is asynchronous; its popstate calls back here.
  if (traversing) return
  const wanted = open().length
  let current = depth()
  try {
    if (current < wanted) {
      // Otherwise removing the entry would scroll the page back to where the dialog was opened.
      history.scrollRestoration = 'manual'
      while (current < wanted) history.pushState({...history.state, [KEY]: ++current}, '')
    } else if (current > wanted) {
      // One that never arrives is given up, not repeated: both could land and leave the shop. A leftover entry is reused by the next dialog.
      traversing = setTimeout(() => {traversing = undefined}, 3000)
      history.go(wanted - current)
    } else if (!current) history.scrollRestoration = 'auto'
  } catch { /* Browsers limit how often history may change; the dialog itself still works. */ }
}
function moved() {
  if (traversing) {clearTimeout(traversing);traversing = undefined;sync();return}
  const top = open().at(-1)
  if (top && depth() < open().length && top.close()) {
    // The dialog may still be animating out. One that chose to stay open gets its entry back.
    top.leaving = true
    top.timer = setTimeout(() => {top.leaving = false;sync()}, 400)
  }
  schedule()
}
window.addEventListener('popstate', moved)
// A reload keeps the entries of dialogs that no longer exist.
if (depth()) schedule()

/** Holds a history entry for an open dialog. `close` returns false while the dialog cannot close. */
export function holdHistory(close: () => boolean) {
  const hold: Hold = {close, leaving: false}
  holds.push(hold)
  schedule()
  return () => {
    clearTimeout(hold.timer)
    holds.splice(holds.indexOf(hold), 1)
    schedule()
  }
}
