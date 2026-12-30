import { Extension } from '@tiptap/core'
import type { Editor as EditorInstance } from '@tiptap/core'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

export type HandwritingVariationMode = 'off' | 'word' | 'char'

const handwritingKey = new PluginKey<DecorationSet>('handwritingVariation')
const MAX_DECORATED_CHARS = 24000

let currentMode: HandwritingVariationMode = 'off'

export function setHandwritingVariationMode(
  editor: EditorInstance | null,
  mode: HandwritingVariationMode,
): void {
  const changed = currentMode !== mode
  currentMode = mode
  if (editor && changed) {
    const tr = editor.state.tr.setMeta(handwritingKey, { refresh: true })
    editor.view.dispatch(tr)
  }
}

/** Deterministic pseudo-random float in [-1, 1] seeded by position and salt. */
function seededUnit(seed: number, salt: number): number {
  let x = (seed ^ Math.imul(salt, 0x9e3779b1)) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0
  x = (x ^ (x >>> 16)) >>> 0
  return (x / 0xffffffff) * 2 - 1
}

function buildHandwritingDecorations(
  doc: ProseMirrorNode,
  mode: HandwritingVariationMode,
): DecorationSet {
  if (mode === 'off' || doc.textContent.length > MAX_DECORATED_CHARS) {
    return DecorationSet.empty
  }

  const decorations: Decoration[] = []

  doc.descendants((node, pos) => {
    // Never disturb code blocks or conversation turn metadata labels.
    if (node.type.name === 'codeBlock') return false

    if (node.isTextblock) {
      const text = node.textContent.trim()
      if (!text) return false

      // Subtle per-line drift so consecutive lines don't look laser-aligned.
      const lineTilt = seededUnit(pos + 7, 3) * 0.22
      const lineShift = seededUnit(pos + 11, 5) * 1.1
      decorations.push(
        Decoration.node(pos, pos + node.nodeSize, {
          style: `--hw-line-r:${lineTilt.toFixed(2)}deg;--hw-line-y:${lineShift.toFixed(1)}px`,
          class: 'hw-block',
        }),
      )
      return true
    }

    if (!node.isText || !node.text) return true

    // Skip inline code marks so monospace stays sharp.
    if (node.marks.some((m) => m.type.name === 'code')) return false

    const text = node.text
    const len = text.length

    if (mode === 'word') {
      // Connected cursive fonts: vary per word so ligature joins stay unbroken.
      const wordRegex = /\S+/g
      let match: RegExpExecArray | null
      while ((match = wordRegex.exec(text)) !== null) {
        const start = pos + match.index
        const end = start + match[0].length
        const seed = start * 31 + match[0].charCodeAt(0)
        const y = seededUnit(seed, 11) * 1.45
        const r = seededUnit(seed, 17) * 1.25
        const skew = seededUnit(seed, 23) * 1.4
        const op = 0.87 + (seededUnit(seed, 29) + 1) * 0.065
        const ls = seededUnit(seed, 37) * 0.018

        decorations.push(
          Decoration.inline(start, end, {
            class: 'hw-word',
            style: `--hw-y:${y.toFixed(2)}px;--hw-r:${r.toFixed(2)}deg;--hw-sk:${skew.toFixed(2)}deg;--hw-o:${op.toFixed(2)};--hw-ls:${ls.toFixed(3)}em`,
          }),
        )
      }
      return false
    }

    // Semi-cursive / print handwriting: subtle 1–2 char micro-clusters so
    // repeated letters look genuinely drawn by hand without disconnecting flow.
    let i = 0
    while (i < len) {
      if (/\s/.test(text[i])) {
        i += 1
        continue
      }
      const chunkLen = Math.abs(seededUnit(pos + i, 41)) > 0.35 && i + 1 < len && !/\s/.test(text[i + 1]) ? 2 : 1
      const start = pos + i
      const end = start + chunkLen
      const seed = start * 37 + text.charCodeAt(i)
      const y = seededUnit(seed, 13) * 1.35
      const r = seededUnit(seed, 19) * 1.75
      const sc = 0.97 + (seededUnit(seed, 31) + 1) * 0.03
      const op = 0.85 + (seededUnit(seed, 43) + 1) * 0.075

      decorations.push(
        Decoration.inline(start, end, {
          class: 'hw-glyph',
          style: `--hw-y:${y.toFixed(2)}px;--hw-r:${r.toFixed(2)}deg;--hw-sc:${sc.toFixed(3)};--hw-o:${op.toFixed(2)}`,
        }),
      )
      i += chunkLen
    }

    return false
  })

  return DecorationSet.create(doc, decorations)
}

const handwritingPlugin = new Plugin<DecorationSet>({
  key: handwritingKey,
  state: {
    init(_, state) {
      return buildHandwritingDecorations(state.doc, currentMode)
    },
    apply(tr, old, _oldState, newState) {
      const meta = tr.getMeta(handwritingKey) as { refresh?: boolean } | undefined
      if (meta?.refresh || tr.docChanged) {
        return buildHandwritingDecorations(newState.doc, currentMode)
      }
      return old
    },
  },
  props: {
    decorations(state) {
      return handwritingKey.getState(state)
    },
  },
})

export const HandwritingVariation = Extension.create({
  name: 'handwritingVariation',
  addProseMirrorPlugins() {
    return [handwritingPlugin]
  },
})

/** Pure helper for the Settings preview card so users see real organic variation before switching. */
export function splitPreviewWithOrganicStyles(
  text: string,
  mode: HandwritingVariationMode,
): Array<{ text: string; style?: React.CSSProperties; className?: string }> {
  if (mode === 'off') return [{ text }]

  if (mode === 'word') {
    const parts = text.split(/(\s+)/)
    let cursor = 0
    return parts.map((part) => {
      cursor += part.length
      if (!part.trim()) return { text: part }
      const seed = cursor * 31 + part.charCodeAt(0)
      const y = seededUnit(seed, 11) * 1.45
      const r = seededUnit(seed, 17) * 1.25
      const skew = seededUnit(seed, 23) * 1.4
      const op = 0.87 + (seededUnit(seed, 29) + 1) * 0.065
      const ls = seededUnit(seed, 37) * 0.018
      return {
        text: part,
        className: 'hw-word',
        style: {
          '--hw-y': `${y.toFixed(2)}px`,
          '--hw-r': `${r.toFixed(2)}deg`,
          '--hw-sk': `${skew.toFixed(2)}deg`,
          '--hw-o': op.toFixed(2),
          '--hw-ls': `${ls.toFixed(3)}em`,
        } as React.CSSProperties,
      }
    })
  }

  const out: Array<{ text: string; style?: React.CSSProperties; className?: string }> = []
  let i = 0
  while (i < text.length) {
    if (/\s/.test(text[i])) {
      out.push({ text: text[i] })
      i += 1
      continue
    }
    const chunkLen =
      Math.abs(seededUnit(i, 41)) > 0.35 && i + 1 < text.length && !/\s/.test(text[i + 1]) ? 2 : 1
    const chunk = text.slice(i, i + chunkLen)
    const seed = i * 37 + chunk.charCodeAt(0)
    const y = seededUnit(seed, 13) * 1.35
    const r = seededUnit(seed, 19) * 1.75
    const sc = 0.97 + (seededUnit(seed, 31) + 1) * 0.03
    const op = 0.85 + (seededUnit(seed, 43) + 1) * 0.075
    out.push({
      text: chunk,
      className: 'hw-glyph',
      style: {
        '--hw-y': `${y.toFixed(2)}px`,
        '--hw-r': `${r.toFixed(2)}deg`,
        '--hw-sc': sc.toFixed(3),
        '--hw-o': op.toFixed(2),
      } as React.CSSProperties,
    })
    i += chunkLen
  }
  return out
}
