import { cn } from '@/shared/utils/cn'
import {
  FONT_PRESETS,
  INK_TONES,
  PAGE_STYLES,
  useTypographyStore,
  getComputedEditorTypography,
  type LineSpacingId,
} from '../store/typography-store'
import { splitPreviewWithOrganicStyles } from '../services/handwriting-plugin'

const PREVIEW_TEXT =
  'Met Kabir at Blue Bottle today — the afternoon felt strangely quiet, and his sketchbook was full of new ideas.'

const SPACING_OPTIONS: Array<{ id: LineSpacingId; label: string }> = [
  { id: 'compact', label: 'Compact' },
  { id: 'normal', label: 'Normal' },
  { id: 'relaxed', label: 'Relaxed' },
]

export function TypographySettings() {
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
  const reset = useTypographyStore((s) => s.reset)

  const computed = getComputedEditorTypography({
    fontId,
    fontSize,
    lineSpacing,
    inkTone,
    organicHandwriting,
    linedPaper,
    pageStyle,
  })

  const standardFonts = FONT_PRESETS.filter((f) => f.category === 'standard')
  const handwritingFonts = FONT_PRESETS.filter((f) => f.category === 'handwriting')
  const previewParts = splitPreviewWithOrganicStyles(PREVIEW_TEXT, computed.variationMode)

  return (
    <section className="space-y-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-100">
            Writing Style & Handwriting
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            Choose how your journal looks — clean reading fonts or natural cursive handwriting, all stored offline.
          </p>
        </div>
        <button
          type="button"
          onClick={reset}
          className="shrink-0 rounded-md border border-neutral-800 bg-neutral-900/50 px-2.5 py-1 text-xs text-neutral-400 transition-colors hover:border-neutral-700 hover:text-neutral-200"
        >
          Reset
        </button>
      </header>

      {/* Live Preview */}
      <div
        className={cn(
          'book-page-surface book-preview-card overflow-hidden rounded-xl border',
          `book-page-${pageStyle}`,
          computed.isRuledPage && 'page-ruled',
          computed.isLightPage ? 'border-[#cbbca2]' : 'border-neutral-800 bg-neutral-900/50',
        )}
        style={
          {
            '--editor-line-height-px': `${computed.lineHeightPx}px`,
          } as React.CSSProperties
        }
      >
        <p
          className={cn(
            'px-6 pt-4 text-[10px] font-medium uppercase tracking-wider',
            computed.isLightPage ? 'text-[#75624e]' : 'text-neutral-600',
          )}
        >
          Live Preview
        </p>
        <div
          className={cn(
            'ProseMirror !min-h-[96px] px-6 pb-5 pt-2',
          )}
          style={{
            fontFamily: computed.fontFamily,
            fontSize: `${computed.fontSizePx}px`,
            lineHeight: `${computed.lineHeightPx}px`,
            color: computed.inkColor,
            fontVariantLigatures: 'contextual common-ligatures',
            fontFeatureSettings: "'liga' 1, 'calt' 1",
          }}
        >
          <p>
            {previewParts.map((part, idx) =>
              part.className ? (
                <span key={idx} className={part.className} style={part.style}>
                  {part.text}
                </span>
              ) : (
                part.text
              ),
            )}
          </p>
        </div>
      </div>

      {/* Book Page Styles */}
      <div>
        <h3 className="mb-2 text-sm font-medium text-neutral-300">Book Page Style</h3>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {PAGE_STYLES.map((p) => {
            const active = pageStyle === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPageStyle(p.id)}
                className={cn(
                  'flex flex-col items-start gap-2 rounded-xl border p-2.5 text-left transition-all',
                  active
                    ? 'border-primary-500 bg-primary-900/20 text-neutral-100 ring-1 ring-primary-500/30'
                    : 'border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-700',
                )}
              >
                <span
                  className="h-14 w-full rounded-lg shadow-inner"
                  style={{
                    background: p.swatchBg,
                    border: `1px solid ${p.swatchBorder}`,
                  }}
                />
                <div>
                  <p className="text-xs font-medium leading-tight">{p.label}</p>
                  <p className="mt-0.5 text-[10px] leading-snug text-neutral-500">
                    {p.description}
                  </p>
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {/* Standard Reading Fonts */}
      <div>
        <h3 className="mb-2 text-sm font-medium text-neutral-300">Standard Fonts</h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {standardFonts.map((f) => {
            const active = fontId === f.id
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFontId(f.id)}
                className={cn(
                  'flex flex-col items-start rounded-lg border px-3.5 py-3 text-left transition-colors',
                  active
                    ? 'border-primary-600 bg-primary-900/20 text-neutral-100'
                    : 'border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-700',
                )}
              >
                <span className="text-base font-medium" style={{ fontFamily: f.family }}>
                  {f.label}
                </span>
                <span className="mt-0.5 text-xs text-neutral-500">{f.description}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Handwriting Styles */}
      <div>
        <h3 className="mb-2 text-sm font-medium text-neutral-300">
          Handwriting & Cursive Styles
        </h3>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {handwritingFonts.map((f) => {
            const active = fontId === f.id
            const sampleParts = splitPreviewWithOrganicStyles(
              'A quiet afternoon remembered.',
              organicHandwriting ? f.variationMode : 'off',
            )
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setFontId(f.id)}
                className={cn(
                  'flex flex-col items-start rounded-lg border px-4 py-3 text-left transition-colors',
                  active
                    ? 'border-primary-600 bg-primary-900/20 text-neutral-100'
                    : 'border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-700',
                )}
              >
                <span
                  className="leading-snug"
                  style={{
                    fontFamily: f.family,
                    fontSize: `${Math.round(15 * f.sizeScale)}px`,
                    color: active ? computed.inkColor : '#e5e5e5',
                  }}
                >
                  {sampleParts.map((part, idx) =>
                    part.className ? (
                      <span key={idx} className={part.className} style={part.style}>
                        {part.text}
                      </span>
                    ) : (
                      part.text
                    ),
                  )}
                </span>
                <span className="mt-1 text-xs font-medium text-neutral-400">{f.label}</span>
                <span className="text-[11px] text-neutral-600">{f.description}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Size / Spacing / Ink */}
      <div className="grid grid-cols-1 gap-5 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 sm:grid-cols-3">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label htmlFor="atlas-font-size" className="text-xs font-medium text-neutral-300">
              Font Size
            </label>
            <span className="text-xs tabular-nums text-neutral-500">{fontSize}px</span>
          </div>
          <input
            id="atlas-font-size"
            type="range"
            min={14}
            max={30}
            step={1}
            value={fontSize}
            onChange={(e) => setFontSize(Number(e.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-800 accent-primary-500"
          />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-neutral-300">Line Spacing</p>
          <div className="flex rounded-lg border border-neutral-800 bg-neutral-950/60 p-0.5">
            {SPACING_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLineSpacing(opt.id)}
                className={cn(
                  'flex-1 rounded-md py-1 text-xs transition-colors',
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
          <p className="mb-2 text-xs font-medium text-neutral-300">Ink Tone</p>
          <div className="flex items-center gap-2 pt-0.5">
            {INK_TONES.map((tone) => (
              <button
                key={tone.id}
                type="button"
                title={tone.label}
                aria-label={`Ink color: ${tone.label}`}
                onClick={() => setInkTone(tone.id)}
                className={cn(
                  'h-6 w-6 rounded-full border transition-transform hover:scale-110',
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

      {/* Organic realism switch */}
      <div>
        <label className="flex cursor-pointer items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3 text-sm text-neutral-300">
          <div>
            <p className="font-medium text-neutral-200">Natural handwriting variation</p>
            <p className="text-xs text-neutral-500">
              Subtle baseline drift, tilt & ink pressure so letters aren&apos;t identical
            </p>
          </div>
          <input
            type="checkbox"
            checked={organicHandwriting}
            onChange={(e) => setOrganicHandwriting(e.target.checked)}
            className="ml-3 h-4 w-4 shrink-0 cursor-pointer rounded accent-primary-500"
          />
        </label>
      </div>
    </section>
  )
}
