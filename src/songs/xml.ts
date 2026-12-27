/**
 * Minimal XML reader for MusicXML: elements, attributes, text, CDATA, comments,
 * processing instructions, DOCTYPE and the standard + numeric entities. No namespaces
 * or DTD expansion (MusicXML doesn't need them). Works in Node and the browser alike.
 */
export type XmlEl = { name: string; attrs: Record<string, string>; children: XmlEl[]; text: string }

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
      : (ENTITIES[e] ?? m),
  )

export function parseXml(src: string): XmlEl {
  const root: XmlEl = { name: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlEl[] = [root]
  let i = 0
  const n = src.length
  while (i < n) {
    const lt = src.indexOf('<', i)
    if (lt < 0) break
    if (lt > i) stack[stack.length - 1].text += decode(src.slice(i, lt))
    if (src.startsWith('<!--', lt)) {
      i = src.indexOf('-->', lt) + 3
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt)
      stack[stack.length - 1].text += src.slice(lt + 9, end)
      i = end + 3
    } else if (src.startsWith('<?', lt)) {
      i = src.indexOf('?>', lt) + 2
    } else if (src.startsWith('<!', lt)) {
      // DOCTYPE, possibly with an internal subset in [...]
      let depth = 0
      let j = lt
      for (; j < n; j++) {
        if (src[j] === '[') depth++
        else if (src[j] === ']') depth--
        else if (src[j] === '>' && depth === 0) break
      }
      i = j + 1
    } else if (src[lt + 1] === '/') {
      const gt = src.indexOf('>', lt)
      const name = src.slice(lt + 2, gt).trim()
      const top = stack.pop()
      if (!top || top.name !== name) throw new Error(`XML: unexpected </${name}>`)
      i = gt + 1
    } else {
      // Find the end of the tag, respecting quoted attribute values
      let j = lt + 1
      let quote = ''
      for (; j < n; j++) {
        const c = src[j]
        if (quote) {
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") quote = c
        else if (c === '>') break
      }
      const selfClosing = src[j - 1] === '/'
      const body = src.slice(lt + 1, selfClosing ? j - 1 : j)
      const nameEnd = body.search(/[\s/]|$/)
      const el: XmlEl = { name: body.slice(0, nameEnd), attrs: {}, children: [], text: '' }
      const attrRe = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g
      let m: RegExpExecArray | null
      while ((m = attrRe.exec(body.slice(nameEnd)))) el.attrs[m[1]] = decode(m[3] ?? m[4] ?? '')
      stack[stack.length - 1].children.push(el)
      if (!selfClosing) stack.push(el)
      i = j + 1
    }
  }
  if (stack.length !== 1) throw new Error(`XML: unclosed <${stack[stack.length - 1].name}>`)
  return root
}

// --- small query helpers ---

export const child = (el: XmlEl | undefined, name: string) => el?.children.find((c) => c.name === name)
export const children = (el: XmlEl | undefined, name: string) => el?.children.filter((c) => c.name === name) ?? []
export const textOf = (el: XmlEl | undefined, name: string) => child(el, name)?.text.trim()
export const numOf = (el: XmlEl | undefined, name: string) => {
  const t = textOf(el, name)
  return t === undefined || t === '' ? undefined : Number(t)
}
/** Depth-first search for descendants by name. */
export function find(el: XmlEl | undefined, name: string): XmlEl[] {
  const out: XmlEl[] = []
  const walk = (e: XmlEl) => {
    for (const c of e.children) {
      if (c.name === name) out.push(c)
      walk(c)
    }
  }
  if (el) walk(el)
  return out
}
