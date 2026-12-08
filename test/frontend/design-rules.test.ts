import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (pattern: RegExp) => readdirSync('src').filter(name => pattern.test(name)).map(name => ({name, text: readFileSync(`src/${name}`, 'utf8')}))

it('offers no arrow-like icon to buttons and links', () => {
  expect(readFileSync('src/ui.tsx', 'utf8')).not.toMatch(/'(?:arrow|refresh|download|logout)[\w-]*'/)
  for (const {name, text} of read(/\.tsx$/)) expect(text.match(/[←-⇿➔-➾⟵-⟿⬅-⬇]/g) ?? [], name).toEqual([])
})
it('keeps text at 12px or more and sized by the browser text setting', () => {
  for (const {name, text} of read(/\.css$/)) {
    expect(text.match(/font-size:\s*[\d.]+px/g) ?? [], name).toEqual([])
    const small = [...text.matchAll(/(?:font-size|--text-\w+):\s*([\d.]+)rem/g)].filter(match => Number(match[1]) > 0 && Number(match[1]) < .75)
    expect(small.map(match => match[0]), name).toEqual([])
  }
})
it('draws no native triangle on a disclosure', () => {
  const css = read(/\.css$/).map(({text}) => text).join('\n')
  for (const name of ['account-saved', 'account-order', 'checkout-discard', 'product-spec-sections']) {
    expect(css, name).toMatch(new RegExp(`\\.${name} summary \\{[^}]*list-style: none`))
    expect(css, name).toContain(`.${name} summary::-webkit-details-marker { display: none; }`)
  }
})
it('shows an invalid car field at 3:1 or more on the dark finder', () => {
  const css = readFileSync('src/commerce-polish.css', 'utf8')
  const colour = (selector: string, property: string) => css.slice(css.indexOf(`${selector} {`)).match(new RegExp(`[ ;]${property}: (#[0-9a-f]{6})`))![1]
  const light = (hex: string) => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255).map(part => part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4).reduce((sum, part, index) => sum + part * [.2126, .7152, .0722][index], .05)
  const border = light(colour('.finder-controls .select-trigger[aria-invalid=true]', 'border-color'))
  for (const around of [colour('.vehicle-finder', 'background'), colour('.finder-controls .select-trigger', 'background')]) expect(border / light(around)).toBeGreaterThan(3)
})
it('hides the connection notice while a dialog covers it and never fades a focused stepper button', () => {
  expect(readFileSync('src/index.css', 'utf8')).toMatch(/^body:has\(:is\(\.modal-backdrop, \.drawer-backdrop\):not\(\[inert\]\)\) \.connection-error \{ visibility: hidden; \}$/m)
  expect(readFileSync('src/cart.css', 'utf8')).not.toMatch(/button\[aria-disabled=true\] \{[^}]*opacity/)
})
it('spells out invisible direction characters in source', () => {
  for (const {name, text} of read(/\.tsx?$/)) expect(/[‪-‮⁦-⁩]/.test(text), name).toBe(false)
})
