import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import { useEffect, useMemo, useRef } from 'react'
import type { Editor as EditorInstance } from '@tiptap/core'
import { cn } from '@/shared/utils/cn'
import { useCoWriterStore } from '../store'
import { handleTransaction, LivingInk } from '../services/editor-writing-service'
import {
  HandwritingVariation,
  setHandwritingVariationMode,
} from '../services/handwriting-plugin'
import {
  useTypographyStore,
  getComputedEditorTypography,
} from '../store/typography-store'

interface EditorProps {
  content: string
  onUpdate: (html: string, charCount: number) => void
}

function getCharCount(editor: EditorInstance): number {
  return editor.state.doc.textContent.length
}

export function Editor({ content, onUpdate }: EditorProps) {
  const setCoWriterEditor = useCoWriterStore((s) => s.setEditor)
  const mode = useCoWriterStore((s) => s.mode)
  const isWriting = useCoWriterStore((s) => s.isWriting)
  const lastSyncedContentRef = useRef<string | null>(null)

  const fontId = useTypographyStore((s) => s.fontId)
  const fontSize = useTypographyStore((s) => s.fontSize)
  const lineSpacing = useTypographyStore((s) => s.lineSpacing)
  const inkTone = useTypographyStore((s) => s.inkTone)
  const organicHandwriting = useTypographyStore((s) => s.organicHandwriting)
  const linedPaper = useTypographyStore((s) => s.linedPaper)
  const pageStyle = useTypographyStore((s) => s.pageStyle)

  const typography = useMemo(
    () =>
      getComputedEditorTypography({
        fontId,
        fontSize,
        lineSpacing,
        inkTone,
        organicHandwriting,
        linedPaper,
        pageStyle,
      }),
    [fontId, fontSize, lineSpacing, inkTone, organicHandwriting, linedPaper, pageStyle],
  )

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3],
        },
      }),
      TaskList,
      TaskItem.configure({
        nested: true,
      }),
      Placeholder.configure({
        placeholder: 'Start writing...',
      }),
      LivingInk,
      HandwritingVariation,
    ],
    content,
    editorProps: {
      attributes: {
        class: 'prose prose-invert max-w-none focus:outline-none min-h-[50vh]',
      },
    },
    onUpdate: ({ editor }) => {
      const html = editor.getHTML()
      const chars = getCharCount(editor)
      onUpdate(html, chars)
    },
    onTransaction: ({ transaction }) => {
      handleTransaction(transaction)
    },
  })

  useEffect(() => {
    setHandwritingVariationMode(editor ?? null, typography.variationMode)
  }, [editor, typography.variationMode])

  useEffect(() => {
    // Only reset the editor when the underlying entry prop actually changes (e.g.,
    // switching dates) — NEVER merely because mode or isWriting toggled, which
    // would wipe or interrupt Atlas while it writes your story onto the page.
    if (mode === 'conversation' || isWriting) return
    if (editor && content !== lastSyncedContentRef.current) {
      lastSyncedContentRef.current = content
      if (content !== editor.getHTML()) {
        editor.commands.setContent(content, false)
      }
    }
  }, [editor, content, mode, isWriting])

  useEffect(() => {
    setCoWriterEditor(editor ?? null)
    return () => setCoWriterEditor(null)
  }, [editor, setCoWriterEditor])

  if (!editor) {
    return null
  }

  return (
    <EditorContent
      editor={editor}
      className={cn('w-full')}
      style={
        {
          '--editor-font-family': typography.fontFamily,
          '--editor-font-size': `${typography.fontSizePx}px`,
          '--editor-line-height': String(typography.lineHeight),
          '--editor-line-height-px': `${typography.lineHeightPx}px`,
          '--editor-ink-color': typography.inkColor,
          '--editor-heading-color': typography.headingColor,
        } as React.CSSProperties
      }
      aria-label="Journal editor"
      role="textbox"
      aria-multiline="true"
    />
  )
}
