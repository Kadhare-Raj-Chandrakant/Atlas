import { invoke } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'

export type VoiceModelId = 'base' | 'tiny.en'
export type VoiceLanguageId = 'en' | 'auto'

export interface VoiceStatus {
  ready: boolean
  engineInstalled: boolean
  serverAvailable: boolean
  installedModels: string[]
  activeModel: string | null
  platformSupported: boolean
}

export interface VoiceSetupEvent {
  stage: string
  message: string
}

const TARGET_SAMPLE_RATE = 16000
const VOICE_MODEL_STORAGE_KEY = 'atlas-voice-model-v1'
const VOICE_LANG_STORAGE_KEY = 'atlas-voice-lang-v1'

const PHANTOM_EXACT = new Set([
  'you',
  'thank you',
  'thank you.',
  'thanks for watching',
  'thanks for watching.',
  'subscribe',
  'bye',
  'bye.',
  'okay',
  'ok',
  '.',
  '..',
  '...',
  '-',
])

const ECHO_STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'to', 'of', 'in', 'on', 'at', 'for',
  'with', 'by', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'it', 'its', 'that',
  'this', 'there', 'here', 'i', 'me', 'my', 'you', 'your', 'we', 'our', 'they', 'so',
  'just', 'very', 'too', 'as', 'not', 'no', 'yes', 'oh', 'uh', 'um',
])

export function getPreferredVoiceModel(): VoiceModelId {
  if (typeof window === 'undefined') return 'base'
  try {
    const saved = window.localStorage.getItem(VOICE_MODEL_STORAGE_KEY)
    return saved === 'tiny.en' ? 'tiny.en' : 'base'
  } catch {
    return 'base'
  }
}

export function setPreferredVoiceModel(modelId: VoiceModelId): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VOICE_MODEL_STORAGE_KEY, modelId)
  } catch {
    // ignore storage errors
  }
}

export function getPreferredVoiceLanguage(): VoiceLanguageId {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(VOICE_LANG_STORAGE_KEY)
    return saved === 'auto' ? 'auto' : 'en'
  } catch {
    return 'en'
  }
}

export function setPreferredVoiceLanguage(lang: VoiceLanguageId): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VOICE_LANG_STORAGE_KEY, lang)
  } catch {
    // ignore storage errors
  }
}

export async function getVoiceStatus(): Promise<VoiceStatus> {
  return invoke<VoiceStatus>('voice_status')
}

export async function setupVoiceEngine(modelId: VoiceModelId): Promise<VoiceStatus> {
  return invoke<VoiceStatus>('setup_voice_engine', { modelId })
}

export async function startVoiceServer(
  modelId?: VoiceModelId,
  language?: VoiceLanguageId,
): Promise<boolean> {
  return invoke<boolean>('start_voice_server', {
    modelId: modelId ?? getPreferredVoiceModel(),
    language: language ?? getPreferredVoiceLanguage(),
  })
}

export async function stopVoiceServer(): Promise<void> {
  return invoke<void>('stop_voice_server')
}

export async function transcribeAudio(
  wavBytes: Uint8Array,
  modelId?: VoiceModelId,
  language?: VoiceLanguageId,
): Promise<string> {
  return invoke<string>('transcribe_audio', {
    wavBytes: Array.from(wavBytes),
    modelId: modelId ?? getPreferredVoiceModel(),
    language: language ?? getPreferredVoiceLanguage(),
  })
}

export async function onVoiceSetupStatus(
  handler: (event: VoiceSetupEvent) => void,
): Promise<UnlistenFn> {
  return listen<VoiceSetupEvent>('voice-setup-status', (ev) => {
    handler(ev.payload)
  })
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s']/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter(Boolean)
}

/**
 * Returns true if the spoken text closely matches Atlas's most recent reply —
 * e.g., when the user is reading Atlas's response aloud or speaker audio leaks
 * back into the microphone.
 */
export function looksLikeAtlasReply(spoken: string, lastAtlasReply: string): boolean {
  if (!spoken.trim() || !lastAtlasReply.trim()) return false

  const spokenAll = normalizeWords(spoken)
  const atlasAll = normalizeWords(lastAtlasReply)
  if (spokenAll.length < 4 || atlasAll.length < 4) return false

  // Direct 4-word contiguous quote check.
  const atlasJoined = ` ${atlasAll.join(' ')} `
  for (let i = 0; i <= spokenAll.length - 4; i++) {
    const ngram = ` ${spokenAll.slice(i, i + 4).join(' ')} `
    if (atlasJoined.includes(ngram)) return true
  }

  // Content-word overlap check (handles slight Whisper word mismatches while reading).
  const spokenContent = spokenAll.filter((w) => w.length >= 3 && !ECHO_STOPWORDS.has(w))
  if (spokenContent.length < 3) return false
  const atlasSet = new Set(atlasAll)
  let matches = 0
  for (const w of spokenContent) {
    if (atlasSet.has(w)) matches++
  }
  return matches / spokenContent.length >= 0.65
}

const INTERRUPT_WORD_RE =
  /\b(wait|stop|hold\s+on|hang\s+on|hold\s+up|pause|not\s+listening|let\s+me\s+finish|wasn'?t\s+done|not\s+done|not\s+that|not\s+yet|one\s+(?:sec|second|minute|moment)|give\s+me\s+a\s+(?:sec|second|minute|moment)|shut\s+up|cancel|ruko|bas|nahi)\b/i

const REPEATED_NO_RE = /^(?:no|nope|na|nah)(?:[\s,.!]+(?:no|nope|na|nah|wait|stop|hold\s+on))*[\s,.!]*$/i

/** Returns true when the user speaks an interrupt word/phrase to halt Atlas and finish their sentence. */
export function isBargeInCommand(text: string): boolean {
  const cleaned = text.trim()
  if (!cleaned) return false
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length > 12) return false
  if (REPEATED_NO_RE.test(cleaned)) return true
  if (INTERRUPT_WORD_RE.test(cleaned)) {
    // When it's clearly a short stop/wait phrase (<= 8 words) OR starts/ends with wait/stop/no.
    if (words.length <= 8) return true
    if (/\b(?:wait|stop|hold\s+on|hang\s+on|pause|ruko)[.!\s]*$/i.test(cleaned)) return true
    if (/^(?:wait|stop|no|nope|hold\s+on|hang\s+on)\b/i.test(cleaned)) return true
  }
  return false
}

/** Filters Whisper silence hallucinations while keeping real short utterances. */
export function isLikelyPhantom(
  text: string,
  meta: { peakRms: number; durationMs: number },
): boolean {
  const trimmed = text.trim()
  if (!trimmed) return true
  const lower = trimmed.toLowerCase().replace(/[.!?,;:]+$/g, '').trim()
  if (!lower) return true
  // Never filter explicit interrupt words even if spoken quickly or quietly.
  if (isBargeInCommand(trimmed)) return false
  if (PHANTOM_EXACT.has(trimmed.toLowerCase()) || PHANTOM_EXACT.has(lower)) {
    // Only drop common hallucination tokens when audio was quiet or super brief.
    if (meta.peakRms < 0.055 || meta.durationMs < 650) return true
  }
  if (meta.peakRms < 0.015) return true
  return false
}

function resampleLinear(
  input: Float32Array,
  inputRate: number,
  targetRate: number,
): Float32Array {
  if (inputRate === targetRate || input.length === 0) return input
  const ratio = inputRate / targetRate
  const newLength = Math.max(1, Math.round(input.length / ratio))
  const output = new Float32Array(newLength)
  for (let i = 0; i < newLength; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const a = input[idx] ?? 0
    const b = input[Math.min(idx + 1, input.length - 1)] ?? a
    output[i] = a + (b - a) * frac
  }
  return output
}

function encodeWav16kMono(samples: Float32Array): Uint8Array {
  const numSamples = samples.length
  const dataSize = numSamples * 2
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i))
    }
  }

  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, TARGET_SAMPLE_RATE, true)
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)

  let offset = 44
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
    offset += 2
  }

  return new Uint8Array(buffer)
}

function concatChunks(chunks: Float32Array[], maxSamples?: number): Float32Array {
  let total = 0
  for (const c of chunks) total += c.length
  if (total === 0) return new Float32Array(0)

  const merged = new Float32Array(total)
  let offset = 0
  for (const c of chunks) {
    merged.set(c, offset)
    offset += c.length
  }
  if (maxSamples && merged.length > maxSamples) {
    return merged.subarray(merged.length - maxSamples)
  }
  return merged
}

export type LiveVoicePhase = 'listening' | 'speaking' | 'refining' | 'paused'

export interface RealtimeVoiceCallbacks {
  modelId: VoiceModelId
  language: VoiceLanguageId
  getIsPaused: () => boolean
  /** True while Atlas is thinking/replying — enables fast partial checks for instant "wait"/"no" barge-in. */
  getIsUrgent?: () => boolean
  getSilenceCommitMs: () => number
  onLevel: (level: number) => void
  onPhase: (phase: LiveVoicePhase) => void
  onPartial: (text: string) => void
  onFinal: (text: string, meta: { peakRms: number; durationMs: number }) => void
  onError: (message: string) => void
}

/**
 * Hands-free real-time offline voice session:
 * - Self-calibrating VAD with pre-roll buffer (never clips first syllable)
 * - Streams rolling partial transcriptions every ~750ms via warm whisper-server
 * - Auto-commits utterances on natural silence pauses (no Stop click needed)
 * - Single in-flight request guard prevents backlog/lag on CPU
 */
export class RealtimeVoiceSession {
  private opts: RealtimeVoiceCallbacks
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private source: MediaStreamAudioSourceNode | null = null
  private processor: ScriptProcessorNode | null = null
  private sink: GainNode | null = null

  private active = false
  private inputSampleRate = 48000
  private noiseFloor = 0.006
  private noiseSamples = 0

  private preRoll: Float32Array[] = []
  private preRollSamples = 0

  private utteranceChunks: Float32Array[] = []
  private utteranceSamples = 0
  private utterancePeakRms = 0
  private utteranceStartedAt = 0
  private lastSpeechAt = 0
  private speaking = false

  private lastPartialAt = 0
  private lastPartialSamples = 0
  private inFlight = false
  private pendingCommit = false
  private sessionEpoch = 0
  private loopTimer: ReturnType<typeof setInterval> | null = null

  constructor(opts: RealtimeVoiceCallbacks) {
    this.opts = opts
  }

  async start(): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access is not available in this window.')
    }

    this.active = true
    this.sessionEpoch += 1
    this.resetUtterance()
    this.preRoll = []
    this.preRollSamples = 0
    this.noiseFloor = 0.006
    this.noiseSamples = 0

    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    this.context = new AudioCtx()
    if (this.context.state === 'suspended') {
      await this.context.resume()
    }
    this.inputSampleRate = this.context.sampleRate

    this.source = this.context.createMediaStreamSource(this.stream)
    this.processor = this.context.createScriptProcessor(4096, 1, 1)
    this.sink = this.context.createGain()
    this.sink.gain.value = 0

    this.processor.onaudioprocess = (event) => {
      if (!this.active) return
      const input = event.inputBuffer.getChannelData(0)
      const frame = new Float32Array(input.length)
      frame.set(input)

      let sum = 0
      for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i]
      const rms = Math.sqrt(sum / frame.length)
      const normalizedLevel = Math.min(1, rms * 6)
      this.opts.onLevel(normalizedLevel)

      // While Atlas is replying, don't capture new speech turns.
      if (this.opts.getIsPaused()) {
        if (this.speaking) {
          this.resetUtterance()
        }
        this.opts.onPhase('paused')
        return
      }

      const now = performance.now()
      const maxPreRoll = Math.round(this.inputSampleRate * 0.45)

      if (!this.speaking) {
        // Slowly adapt ambient room noise floor during quiet moments.
        if (this.noiseSamples < 12) {
          this.noiseFloor = this.noiseSamples === 0 ? rms : this.noiseFloor * 0.7 + rms * 0.3
          this.noiseSamples += 1
        } else if (rms < this.noiseFloor * 1.9) {
          this.noiseFloor = this.noiseFloor * 0.96 + rms * 0.04
        }

        // Maintain rolling ~450ms pre-roll buffer so first syllable isn't clipped.
        this.preRoll.push(frame)
        this.preRollSamples += frame.length
        while (this.preRollSamples > maxPreRoll && this.preRoll.length > 1) {
          const dropped = this.preRoll.shift()
          if (dropped) this.preRollSamples -= dropped.length
        }

        const threshold = Math.max(0.015, Math.min(0.06, this.noiseFloor * 2.9))
        if (rms > threshold) {
          this.speaking = true
          this.utteranceChunks = [...this.preRoll]
          this.utteranceSamples = this.preRollSamples
          this.utterancePeakRms = rms
          this.utteranceStartedAt = now
          this.lastSpeechAt = now
          this.lastPartialAt = now
          this.lastPartialSamples = 0
          this.opts.onPhase('speaking')
        }
        return
      }

      // Currently inside an active spoken utterance.
      this.utteranceChunks.push(frame)
      this.utteranceSamples += frame.length
      if (rms > this.utterancePeakRms) this.utterancePeakRms = rms

      const holdThreshold = Math.max(0.012, Math.min(0.045, this.noiseFloor * 2.1))
      if (rms > holdThreshold) {
        this.lastSpeechAt = now
      }
    }

    this.source.connect(this.processor)
    this.processor.connect(this.sink)
    this.sink.connect(this.context.destination)

    this.opts.onPhase('listening')
    this.loopTimer = setInterval(() => void this.tick(), 100)
  }

  private async tick(): Promise<void> {
    if (!this.active) return
    if (this.opts.getIsPaused()) {
      this.opts.onPhase('paused')
      return
    }
    if (!this.speaking || this.inFlight) return

    const now = performance.now()
    const utteranceMs = now - this.utteranceStartedAt
    const silenceMs = now - this.lastSpeechAt
    const commitSilenceMs = this.opts.getSilenceCommitMs()

    // Commit when the speaker pauses naturally OR when an utterance hits 11s
    // (rolling cleanly into a new segment so latency stays crisp).
    const shouldCommit =
      this.pendingCommit || silenceMs >= commitSilenceMs || utteranceMs >= 11000

    if (shouldCommit) {
      await this.runTranscribe(true)
      return
    }

    // Check partials faster while Atlas is replying so "wait"/"no"/"stop" cuts in quickly;
    // keep a calmer ~850ms rhythm during normal speaking so live typing never feels frantic.
    const urgent = this.opts.getIsUrgent?.() ?? false
    const minPartialSamples = Math.round(this.inputSampleRate * (urgent ? 0.28 : 0.45))
    const minNewSamples = Math.round(this.inputSampleRate * (urgent ? 0.16 : 0.28))
    const partialIntervalMs = urgent ? 300 : 850
    if (
      this.utteranceSamples >= minPartialSamples &&
      this.utteranceSamples - this.lastPartialSamples >= minNewSamples &&
      now - this.lastPartialAt >= partialIntervalMs
    ) {
      await this.runTranscribe(false)
    }
  }

  private async runTranscribe(isFinal: boolean): Promise<void> {
    if (!this.active || this.inFlight) return
    const epoch = this.sessionEpoch
    const maxSamples = Math.round(this.inputSampleRate * 11.5)
    const merged = concatChunks(this.utteranceChunks, maxSamples)
    if (merged.length < Math.round(this.inputSampleRate * 0.25)) {
      if (isFinal) {
        this.resetUtterance()
        this.opts.onPhase('listening')
      }
      return
    }

    const peakRms = this.utterancePeakRms
    const durationMs = Math.round((merged.length / this.inputSampleRate) * 1000)

    if (isFinal) {
      // Reset immediately so the very next word the user speaks starts a fresh buffer.
      this.pendingCommit = false
      this.resetUtterance()
      this.opts.onPhase('refining')
    } else {
      this.lastPartialAt = performance.now()
      this.lastPartialSamples = this.utteranceSamples
    }

    this.inFlight = true
    try {
      const resampled = resampleLinear(merged, this.inputSampleRate, TARGET_SAMPLE_RATE)
      const wav = encodeWav16kMono(resampled)
      const text = await transcribeAudio(wav, this.opts.modelId, this.opts.language)

      if (!this.active || epoch !== this.sessionEpoch) return

      if (isFinal) {
        if (!isLikelyPhantom(text, { peakRms, durationMs })) {
          this.opts.onFinal(text, { peakRms, durationMs })
        }
        this.opts.onPhase(this.opts.getIsPaused() ? 'paused' : 'listening')
      } else if (isBargeInCommand(text) || !isLikelyPhantom(text, { peakRms, durationMs })) {
        this.opts.onPartial(text)
      }
    } catch (err) {
      if (this.active && epoch === this.sessionEpoch) {
        this.opts.onError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      this.inFlight = false
    }
  }

  private resetUtterance(): void {
    this.speaking = false
    this.utteranceChunks = []
    this.utteranceSamples = 0
    this.utterancePeakRms = 0
    this.utteranceStartedAt = 0
    this.lastSpeechAt = 0
    this.lastPartialAt = 0
    this.lastPartialSamples = 0
    this.pendingCommit = false
  }

  async stop(): Promise<void> {
    this.active = false
    this.sessionEpoch += 1
    if (this.loopTimer) {
      clearInterval(this.loopTimer)
      this.loopTimer = null
    }
    this.resetUtterance()
    this.preRoll = []
    this.preRollSamples = 0

    if (this.processor) {
      this.processor.onaudioprocess = null
      try {
        this.processor.disconnect()
      } catch {
        // ignore
      }
      this.processor = null
    }
    if (this.source) {
      try {
        this.source.disconnect()
      } catch {
        // ignore
      }
      this.source = null
    }
    if (this.sink) {
      try {
        this.sink.disconnect()
      } catch {
        // ignore
      }
      this.sink = null
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop()
      this.stream = null
    }
    if (this.context) {
      try {
        await this.context.close()
      } catch {
        // ignore
      }
      this.context = null
    }
  }
}
