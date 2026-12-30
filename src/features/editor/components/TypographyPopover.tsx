import { useState, useRef, useEffect } from 'react'
import { cn } from '@/shared/utils/cn'
import {
  FONT_PRESETS,
  INK_TONES,
  PAGE_STYLES,
  useTypographyStore,
  getComputedEditorTypography,
  type LineSpacingId,
} from '../store/typography-store'

const SPACING_OPTIONS: Array<{ id: LineSpacingId; label: string }> = [
  { id: 'compact', label: 'Tight' },
  { id: 'normal', label: 'Normal' },
  { id: 'relaxed', label: 'Airy' },
]

export function TypographyPopover() {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  const fontId = useTypographyStore((s) => s.fontId)
  const fontSize = useTypographyStore((s) => s.fontSize)
  const lineSpacing = useTypographyStore((s) => s.lineSpacing)
  const inkTone = useTypographyStore((s) => s.inkTone)
  const organicHandwriting = useTypographyStore((s) => s.organicHandwriting)
  const linedPaper = useTypographyStore((s) => s.linedPaper)
  const pageStyle = useTypographyStore((s) => s.pageStyle)

  const setFontId = useTypographyStore((s) => s.setFontId)
  const setFontSize = useTypographyStore((s) => s.setFontSize)
  const setLineSpacing = useTypographyStore((s) => s.setLineSpacing)
  const setInkTone = useTypographyStore((s) => s.setInkTone)
  const setOrganicHandwriting = useTypographyStore((s) => s.setOrganicHandwriting)
  const setPageStyle = useTypographyStore((s) => s.setPageStyle)

  const computed = getComputedEditorTypography({
    fontId,
    fontSize,
    lineSpacing,
    inkTone,
    organicHandwriting,
    linedPaper,
    pageStyle,
  })

  useEffect(() => {
    if (!open) return
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const standardFonts = FONT_PRESETS.filter((f) => f.category === 'standard')
  const handwritingFonts = FONT_PRESETS.filter((f) => f.category === 'handwriting')

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Writing style and font settings"
        aria-expanded={open}
        title="Font style & handwriting"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
          open
            ? 'border-primary-500/60 bg-primary-950/60 text-primary-200'
            : 'border-neutral-800 bg-neutral-900/70 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200',
        )}
      >
        <span className="font-serif text-sm leading-none tracking-tight">Aa</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Writing style"
          className="absolute bottom-10 right-0 z-50 max-h-[78vh] w-80 overflow-y-auto rounded-xl border border-neutral-800 bg-neutral-950/95 p-4 shadow-2xl backdrop-blur-xl"
        >
          <div className="space-y-4">
            {/* Standard fonts */}
            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                Reading Fonts
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {standardFonts.map((f) => {
                  const active = fontId === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontId(f.id)}
                      className={cn(
                        'rounded-lg border px-2 py-2 text-center text-xs transition-colors',
                        active
                          ? 'border-primary-500 bg-primary-950/50 text-neutral-100'
                          : 'border-neutral-800 bg-neutral-900/60 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200',
                      )}
                      style={{ fontFamily: f.family }}
                    >
                      {f.label.replace('Clean ', '').replace('Book ', '')}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Handwriting & cursive choices */}
            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                Handwriting & Cursive
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {handwritingFonts.map((f) => {
                  const active = fontId === f.id
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontId(f.id)}
                      className={cn(
                        'flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-colors',
                        active
                          ? 'border-primary-500 bg-primary-950/50 text-neutral-100'
                          : 'border-neutral-800 bg-neutral-900/60 text-neutral-300 hover:border-neutral-700',
                      )}
                    >
                      <span
                        className="w-full truncate leading-snug"
                        style={{
                          fontFamily: f.family,
                          fontSize: `${Math.round(14 * f.sizeScale)}px`,
                        }}
                      >
                        Hello, today
                      </span>
                      <span className="mt-0.5 text-[10px] text-neutral-500">
                        {f.label}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Size slider */}
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Size
                </span>
                <span className="text-xs tabular-nums text-neutral-400">{fontSize}px</span>
              </div>
              <input
                type="range"
                min={14}
                max={30}
                step={1}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-800 accent-primary-500"
              />
            </div>

            {/* Line spacing & Ink tone */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Spacing
                </p>
                <div className="flex rounded-lg border border-neutral-800 bg-neutral-900/60 p-0.5">
                  {SPACING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setLineSpacing(opt.id)}
                      className={cn(
                        'flex-1 rounded-md py-1 text-[11px] transition-colors',
                        lineSpacing === opt.id
                          ? 'bg-neutral-800 text-neutral-100'
                          : 'text-neutral-500 hover:text-neutral-300',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Ink
                </p>
                <div className="flex items-center gap-1.5 pt-1">
                  {INK_TONES.map((tone) => (
                    <button
                      key={tone.id}
                      type="button"
                      title={tone.label}
                      aria-label={`Ink color: ${tone.label}`}
                      onClick={() => setInkTone(tone.id)}
                      className={cn(
                        'h-5 w-5 rounded-full border transition-transform hover:scale-110',
                        inkTone === tone.id
                          ? 'border-primary-400 ring-2 ring-primary-500/40'
                          : 'border-neutral-700',
                      )}
                      style={{ backgroundColor: tone.color }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Book page style swatches */}
            <div className="border-t border-neutral-800/80 pt-3">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                Book Page
              </p>
              <div className="grid grid-cols-4 gap-1.5">
                {PAGE_STYLES.map((p) => {
                  const active = pageStyle === p.id
                  return (
                    <button
                      key={p.id}
                      type="button"
                      title={`${p.label} — ${p.description}`}
                      onClick={() => setPageStyle(p.id)}
                      className={cn(
                        'flex flex-col items-center gap-1 rounded-lg border p-1 transition-all',
                        active
                          ? 'border-primary-500 ring-1 ring-primary-500/40'
                          : 'border-neutral-800 hover:border-neutral-700',
                      )}
                    >
                      <span
                        className="h-7 w-full rounded"
                        style={{
                          background: p.swatchBg,
                          border: `1px solid ${p.swatchBorder}`,
                        }}
                      />
                      <span className="w-full truncate text-center text-[9px] text-neutral-400">
                        {p.label.replace(' Notebook', '').replace(' Paper', '')}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Handwriting realism toggle */}
            <div className="border-t border-neutral-800/80 pt-3">
              <label className="flex cursor-pointer items-center justify-between text-xs text-neutral-300">
                <span>
                  Natural handwriting variation
                  {!computed.isHandwriting && (
                    <span className="ml-1 text-[10px] text-neutral-600">(pick cursive)</span>
                  )}
                </span>
                <input
                  type="checkbox"
                  checked={organicHandwriting}
                  onChange={(e) => setOrganicHandwriting(e.target.checked)}
                  className="h-3.5 w-3.5 cursor-pointer rounded accent-primary-500"
                />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
