import { create } from 'zustand'

export type FontPresetId =
  | 'sans'
  | 'serif'
  | 'mono'
  | 'fountain'
  | 'ballpoint'
  | 'neat-cursive'
  | 'notebook'
  | 'journal'
  | 'sketchbook'

export type PageStyleId =
  | 'obsidian'
  | 'ruled'
  | 'dotted'
  | 'grid'
  | 'margin'
  | 'midnight'
  | 'parchment'

export type InkToneId = 'chalk' | 'cream' | 'amber' | 'indigo' | 'graphite'
export type LineSpacingId = 'compact' | 'normal' | 'relaxed'

export interface FontPreset {
  id: FontPresetId
  label: string
  category: 'standard' | 'handwriting'
  family: string
  description: string
  /** Multiplier applied on top of the base font size so small x-height cursives look balanced. */
  sizeScale: number
  /** How organic variation should be applied without breaking connected cursive strokes. */
  variationMode: 'off' | 'word' | 'char'
  /** Subtle extra line-height bonus for tall ascenders/descenders in handwriting fonts. */
  lineHeightOffset: number
}

export interface PageStylePreset {
  id: PageStyleId
  label: string
  description: string
  /** Whether the page uses a light paper background (flips text/label contrast automatically). */
  isLight: boolean
  /** Whether text sits snapped on horizontal ruled lines. */
  isRuled: boolean
  /** Preview swatch background CSS for the selector cards. */
  swatchBg: string
  /** Preview swatch border color. */
  swatchBorder: string
}

export interface InkTone {
  id: InkToneId
  label: string
  color: string
  headingColor: string
}

export const PAGE_STYLES: PageStylePreset[] = [
  {
    id: 'obsidian',
    label: 'Plain Dark',
    description: 'Calm, borderless dark canvas',
    isLight: false,
    isRuled: false,
    swatchBg: '#171717',
    swatchBorder: '#2e2e2e',
  },
  {
    id: 'ruled',
    label: 'Ruled Notebook',
    description: 'Crisp lines snapped to your text',
    isLight: false,
    isRuled: true,
    swatchBg:
      'repeating-linear-gradient(to bottom, #161618 0px, #161618 9px, rgba(255,255,255,0.12) 9px, rgba(255,255,255,0.12) 10px)',
    swatchBorder: '#333338',
  },
  {
    id: 'dotted',
    label: 'Dot Grid',
    description: 'Subtle bullet-journal dot matrix',
    isLight: false,
    isRuled: false,
    swatchBg:
      'radial-gradient(rgba(255,255,255,0.22) 1px, transparent 1px) 0 0 / 8px 8px, #161618',
    swatchBorder: '#323236',
  },
  {
    id: 'grid',
    label: 'Graph Paper',
    description: 'Fine architectural square grid',
    isLight: false,
    isRuled: false,
    swatchBg:
      'linear-gradient(rgba(255,255,255,0.08) 1px, transparent 1px) 0 0 / 9px 9px, linear-gradient(90deg, rgba(255,255,255,0.08) 1px, transparent 1px) 0 0 / 9px 9px, #15171a',
    swatchBorder: '#31343a',
  },
  {
    id: 'margin',
    label: 'Classic Diary',
    description: 'Ruled lines with left margin rule',
    isLight: false,
    isRuled: true,
    swatchBg:
      'linear-gradient(90deg, transparent 11px, rgba(225,29,72,0.45) 11px, rgba(225,29,72,0.45) 12px, transparent 12px), repeating-linear-gradient(to bottom, #171516 0px, #171516 9px, rgba(255,255,255,0.11) 9px, rgba(255,255,255,0.11) 10px)',
    swatchBorder: '#3a2d30',
  },
  {
    id: 'midnight',
    label: 'Vintage Dark',
    description: 'Warm espresso leather book page',
    isLight: false,
    isRuled: true,
    swatchBg:
      'linear-gradient(90deg, transparent 11px, rgba(212,163,115,0.28) 11px, rgba(212,163,115,0.28) 12px, transparent 12px), repeating-linear-gradient(to bottom, #1d1814 0px, #1d1814 9px, rgba(228,190,137,0.14) 9px, rgba(228,190,137,0.14) 10px)',
    swatchBorder: '#443628',
  },
  {
    id: 'parchment',
    label: 'Cream Paper',
    description: 'Warm antique book page & sepia ink',
    isLight: true,
    isRuled: true,
    swatchBg:
      'linear-gradient(90deg, transparent 11px, rgba(168,78,68,0.32) 11px, rgba(168,78,68,0.32) 12px, transparent 12px), repeating-linear-gradient(to bottom, #f4ecdc 0px, #f4ecdc 9px, rgba(110,86,60,0.18) 9px, rgba(110,86,60,0.18) 10px)',
    swatchBorder: '#cbbca2',
  },
]

export const FONT_PRESETS: FontPreset[] = [
  {
    id: 'sans',
    label: 'Clean Sans',
    category: 'standard',
    family: "'Inter', system-ui, -apple-system, sans-serif",
    description: 'Crisp, modern default',
    sizeScale: 1,
    variationMode: 'off',
    lineHeightOffset: 0,
  },
  {
    id: 'serif',
    label: 'Book Serif',
    category: 'standard',
    family: "'Lora', Georgia, 'Times New Roman', serif",
    description: 'Warm, literary notebook feel',
    sizeScale: 1.04,
    variationMode: 'off',
    lineHeightOffset: 0.05,
  },
  {
    id: 'mono',
    label: 'Typewriter',
    category: 'standard',
    family: "'JetBrains Mono', 'Fira Code', monospace",
    description: 'Focused mechanical draft',
    sizeScale: 0.94,
    variationMode: 'off',
    lineHeightOffset: 0.02,
  },
  {
    id: 'fountain',
    label: 'Fountain Pen',
    category: 'handwriting',
    family: "'La Belle Aurore', cursive",
    description: 'Slanted, delicate cursive flow',
    sizeScale: 1.42,
    variationMode: 'word',
    lineHeightOffset: 0.08,
  },
  {
    id: 'ballpoint',
    label: 'Ballpoint Script',
    category: 'handwriting',
    family: "'Homemade Apple', cursive",
    description: 'Natural, imperfect everyday cursive',
    sizeScale: 0.98,
    variationMode: 'word',
    lineHeightOffset: 0.35,
  },
  {
    id: 'neat-cursive',
    label: 'Neat Cursive',
    category: 'handwriting',
    family: "'Dancing Script', cursive",
    description: 'Smooth, connected classic cursive',
    sizeScale: 1.28,
    variationMode: 'word',
    lineHeightOffset: 0.1,
  },
  {
    id: 'notebook',
    label: 'Casual Notebook',
    category: 'handwriting',
    family: "'Caveat', cursive",
    description: 'Relaxed gel-pen handwriting',
    sizeScale: 1.42,
    variationMode: 'char',
    lineHeightOffset: 0,
  },
  {
    id: 'journal',
    label: 'Everyday Pen',
    category: 'handwriting',
    family: "'Kalam', cursive",
    description: 'Warm, legible semi-cursive print',
    sizeScale: 1.15,
    variationMode: 'word',
    lineHeightOffset: 0.08,
  },
  {
    id: 'sketchbook',
    label: 'Loose Sketchbook',
    category: 'handwriting',
    family: "'Shadows Into Light', cursive",
    description: 'Airy, upright handwritten notes',
    sizeScale: 1.22,
    variationMode: 'char',
    lineHeightOffset: 0.06,
  },
]

export const INK_TONES: InkTone[] = [
  { id: 'chalk', label: 'Chalk', color: '#e5e5e5', headingColor: '#f5f5f5' },
  { id: 'cream', label: 'Warm Cream', color: '#efe3cd', headingColor: '#f7efe0' },
  { id: 'amber', label: 'Amber Ink', color: '#e4be89', headingColor: '#f0d4aa' },
  { id: 'indigo', label: 'Blue-Black', color: '#c4cef3', headingColor: '#dce2fa' },
  { id: 'graphite', label: 'Graphite', color: '#c8c8c8', headingColor: '#e2e2e2' },
]

export const LINE_SPACING_VALUES: Record<LineSpacingId, number> = {
  compact: 1.55,
  normal: 1.8,
  relaxed: 2.15,
}

const STORAGE_KEY = 'atlas-typography-v1'

export interface TypographyPrefs {
  fontId: FontPresetId
  fontSize: number
  lineSpacing: LineSpacingId
  inkTone: InkToneId
  organicHandwriting: boolean
  linedPaper: boolean
  pageStyle: PageStyleId
}

const DEFAULT_PREFS: TypographyPrefs = {
  fontId: 'sans',
  fontSize: 16,
  lineSpacing: 'normal',
  inkTone: 'chalk',
  organicHandwriting: true,
  linedPaper: false,
  pageStyle: 'obsidian',
}

function loadPrefs(): TypographyPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<TypographyPrefs>
    const validFont = FONT_PRESETS.some((f) => f.id === parsed.fontId)
    const validInk = INK_TONES.some((t) => t.id === parsed.inkTone)
    const validSpacing =
      parsed.lineSpacing === 'compact' ||
      parsed.lineSpacing === 'normal' ||
      parsed.lineSpacing === 'relaxed'
    const validPageStyle = PAGE_STYLES.some((p) => p.id === parsed.pageStyle)
    const migratedPageStyle: PageStyleId = validPageStyle
      ? parsed.pageStyle!
      : parsed.linedPaper
        ? 'ruled'
        : 'obsidian'
    const size =
      typeof parsed.fontSize === 'number'
        ? Math.min(30, Math.max(14, Math.round(parsed.fontSize)))
        : DEFAULT_PREFS.fontSize
    return {
      fontId: validFont ? parsed.fontId! : DEFAULT_PREFS.fontId,
      fontSize: size,
      lineSpacing: validSpacing ? parsed.lineSpacing! : DEFAULT_PREFS.lineSpacing,
      inkTone: validInk ? parsed.inkTone! : DEFAULT_PREFS.inkTone,
      organicHandwriting:
        typeof parsed.organicHandwriting === 'boolean'
          ? parsed.organicHandwriting
          : DEFAULT_PREFS.organicHandwriting,
      linedPaper: migratedPageStyle !== 'obsidian' && getPageStyle(migratedPageStyle).isRuled,
      pageStyle: migratedPageStyle,
    }
  } catch {
    return DEFAULT_PREFS
  }
}

function persistPrefs(prefs: TypographyPrefs): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function getFontPreset(id: FontPresetId): FontPreset {
  return FONT_PRESETS.find((f) => f.id === id) ?? FONT_PRESETS[0]
}

export function getPageStyle(id: PageStyleId): PageStylePreset {
  return PAGE_STYLES.find((p) => p.id === id) ?? PAGE_STYLES[0]
}

export function getInkTone(id: InkToneId): InkTone {
  return INK_TONES.find((t) => t.id === id) ?? INK_TONES[0]
}

function getParchmentInkColor(toneId: InkToneId): { ink: string; heading: string } {
  switch (toneId) {
    case 'indigo':
      return { ink: '#1e2c54', heading: '#141f3d' }
    case 'amber':
      return { ink: '#4a2e16', heading: '#331e0d' }
    case 'graphite':
      return { ink: '#423f3c', heading: '#292624' }
    default:
      return { ink: '#2c2219', heading: '#1c150f' }
  }
}

export function getComputedEditorTypography(prefs: TypographyPrefs): {
  fontFamily: string
  fontSizePx: number
  lineHeight: number
  lineHeightPx: number
  inkColor: string
  headingColor: string
  isHandwriting: boolean
  isLightPage: boolean
  isRuledPage: boolean
  variationMode: 'off' | 'word' | 'char'
} {
  const preset = getFontPreset(prefs.fontId)
  const page = getPageStyle(prefs.pageStyle)
  const tone = getInkTone(prefs.inkTone)
  const fontSizePx = Math.round(prefs.fontSize * preset.sizeScale * 10) / 10
  const lineHeight =
    Math.round((LINE_SPACING_VALUES[prefs.lineSpacing] + preset.lineHeightOffset) * 100) / 100
  const lineHeightPx = Math.round(fontSizePx * lineHeight)
  const isHandwriting = preset.category === 'handwriting'

  const colors = page.isLight
    ? getParchmentInkColor(prefs.inkTone)
    : { ink: tone.color, heading: tone.headingColor }

  return {
    fontFamily: preset.family,
    fontSizePx,
    lineHeight,
    lineHeightPx,
    inkColor: colors.ink,
    headingColor: colors.heading,
    isHandwriting,
    isLightPage: page.isLight,
    isRuledPage: page.isRuled,
    variationMode:
      isHandwriting && prefs.organicHandwriting ? preset.variationMode : 'off',
  }
}

interface TypographyState extends TypographyPrefs {
  setFontId: (fontId: FontPresetId) => void
  setFontSize: (fontSize: number) => void
  setLineSpacing: (lineSpacing: LineSpacingId) => void
  setInkTone: (inkTone: InkToneId) => void
  setOrganicHandwriting: (enabled: boolean) => void
  setLinedPaper: (enabled: boolean) => void
  setPageStyle: (pageStyle: PageStyleId) => void
  reset: () => void
}

const initial = loadPrefs()

export const useTypographyStore = create<TypographyState>((set, get) => {
  const update = (patch: Partial<TypographyPrefs>) => {
    const next: TypographyPrefs = {
      fontId: get().fontId,
      fontSize: get().fontSize,
      lineSpacing: get().lineSpacing,
      inkTone: get().inkTone,
      organicHandwriting: get().organicHandwriting,
      linedPaper: get().linedPaper,
      pageStyle: get().pageStyle,
      ...patch,
    }
    persistPrefs(next)
    set(next)
  }

  return {
    ...initial,
    setFontId: (fontId) => update({ fontId }),
    setFontSize: (fontSize) =>
      update({ fontSize: Math.min(30, Math.max(14, Math.round(fontSize))) }),
    setLineSpacing: (lineSpacing) => update({ lineSpacing }),
    setInkTone: (inkTone) => update({ inkTone }),
    setOrganicHandwriting: (organicHandwriting) => update({ organicHandwriting }),
    setLinedPaper: (linedPaper) =>
      update({
        linedPaper,
        pageStyle: linedPaper ? 'ruled' : 'obsidian',
      }),
    setPageStyle: (pageStyle) =>
      update({
        pageStyle,
        linedPaper: getPageStyle(pageStyle).isRuled,
      }),
    reset: () => {
      persistPrefs(DEFAULT_PREFS)
      set(DEFAULT_PREFS)
    },
  }
})
