import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { AIProvider, AIModel, ChatMessage, GenerationOptions, ModelPullProgress, ProviderId } from '../types'

const DEFAULT_BASE_URL = 'http://localhost:11434'
const REQUEST_TIMEOUT_SECS = 3
const FIRST_TOKEN_TIMEOUT_MS = 6000
const KEEP_ALIVE = '30m'
const STOP_SEQUENCES = ['\nUser:', '\n\nUser:', '\n- **User:**', '\n**User:**']

interface OllamaHttpResponse {
  status: number
  body: string
}

interface OllamaStreamChunk {
  streamId: string
  line: string
}

let streamSeq = 0
function nextStreamId(): string {
  streamSeq += 1
  return `ollama-${Date.now()}-${streamSeq}`
}

function isTimeoutError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return /timed?\s*out|operation timed out|curl:\s*\(28\)|abort/i.test(msg)
}

function stripThinkingBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
}

async function localHttp(
  method: 'GET' | 'POST',
  url: string,
  body?: unknown,
  timeoutSecs = 60,
): Promise<OllamaHttpResponse> {
  return invoke<OllamaHttpResponse>('ollama_http', {
    method,
    url,
    body: body !== undefined ? JSON.stringify(body) : null,
    timeoutSecs,
  })
}

async function localHttpStream(
  url: string,
  body: unknown,
  timeoutSecs: number,
  onLine: (line: string) => void,
  firstByteTimeoutMs?: number,
): Promise<void> {
  const streamId = nextStreamId()
  let gotFirstLine = false
  let stallReject: ((err: Error) => void) | null = null

  const unlisten = await listen<OllamaStreamChunk>('ollama-stream', (ev) => {
    if (ev.payload.streamId !== streamId) return
    gotFirstLine = true
    onLine(ev.payload.line)
  })

  const stallTimer = firstByteTimeoutMs
    ? setTimeout(() => {
        if (!gotFirstLine && stallReject) {
          stallReject(new Error('Ollama stream timed out before first token'))
        }
      }, firstByteTimeoutMs)
    : null

  try {
    const streamPromise = invoke<void>('ollama_http_stream', {
      streamId,
      url,
      body: JSON.stringify(body),
      timeoutSecs,
    })

    if (firstByteTimeoutMs) {
      await Promise.race([
        streamPromise,
        new Promise<never>((_, reject) => {
          stallReject = reject
        }),
      ])
    } else {
      await streamPromise
    }
  } finally {
    if (stallTimer) clearTimeout(stallTimer)
    unlisten()
  }
}

export class OllamaProvider implements AIProvider {
  readonly id: ProviderId = 'ollama'
  readonly name = 'Ollama'
  readonly isLocal = true
  readonly implemented = true

  private baseUrl: string = DEFAULT_BASE_URL
  private selectedModel: string | null = null
  private forceCpu = false

  setBaseUrl(url: string): void {
    this.baseUrl = url
  }

  async initialize(): Promise<void> {
    this.selectedModel = null
  }

  async isAvailable(): Promise<boolean> {
    try {
      const res = await localHttp('GET', `${this.baseUrl}/api/tags`, undefined, REQUEST_TIMEOUT_SECS)
      return res.status >= 200 && res.status < 300
    } catch {
      return false
    }
  }

  async listModels(): Promise<AIModel[]> {
    try {
      const res = await localHttp('GET', `${this.baseUrl}/api/tags`, undefined, REQUEST_TIMEOUT_SECS)
      if (res.status < 200 || res.status >= 300) return []
      const data = JSON.parse(res.body) as { models?: Array<Record<string, unknown>> }
      return (data.models ?? []).map((m) => ({
        name: String(m.name ?? ''),
        size: typeof m.size === 'number' ? m.size : undefined,
        modifiedAt: typeof m.modified_at === 'string' ? m.modified_at : undefined,
        digest: typeof m.digest === 'string' ? m.digest : undefined,
      }))
    } catch {
      return []
    }
  }

  currentModel(): string | null {
    return this.selectedModel
  }

  setModel(model: string | null): void {
    this.selectedModel = model
  }

  private buildOptions(overrides?: GenerationOptions): Record<string, unknown> {
    // 2048 context + 200-token cap + 0.55 temperature + repeat_penalty keeps local chat sharp and loop-free;
    // Ollama reads `stop` inside `options`, NOT only at the top level.
    const opts: Record<string, unknown> = {
      num_ctx: overrides?.numCtx ?? 2048,
      num_predict: overrides?.numPredict ?? 200,
      temperature: overrides?.temperature ?? 0.55,
      repeat_penalty: 1.12,
      stop: STOP_SEQUENCES,
    }
    if (this.forceCpu) opts.num_gpu = 0
    return opts
  }

  async pullModel(
    model: string,
    onProgress: (progress: ModelPullProgress) => void,
  ): Promise<void> {
    let streamError: Error | null = null
    await localHttpStream(
      `${this.baseUrl}/api/pull`,
      { name: model, stream: true },
      3600,
      (line) => {
        try {
          const data = JSON.parse(line) as {
            status?: string
            completed?: number
            total?: number
            error?: string
          }
          if (data.error) {
            streamError = new Error(data.error)
            return
          }
          const total = typeof data.total === 'number' && data.total > 0 ? data.total : undefined
          const completed = typeof data.completed === 'number' ? data.completed : undefined
          const percent =
            total && completed !== undefined
              ? Math.min(100, Math.round((completed / total) * 100))
              : null
          onProgress({
            status: data.status ?? 'Downloading…',
            percent,
            completedBytes: completed,
            totalBytes: total,
          })
        } catch {
          // ignore malformed line
        }
      },
    )
    if (streamError) throw streamError
  }

  async warmUp(model?: string): Promise<void> {
    const target = model ?? this.selectedModel
    if (!target) return
    const load = async (useCpu: boolean): Promise<void> => {
      if (useCpu) this.forceCpu = true
      await localHttp(
        'POST',
        `${this.baseUrl}/api/generate`,
        {
          model: target,
          prompt: 'hi',
          stream: false,
          keep_alive: KEEP_ALIVE,
          options: { ...this.buildOptions(), num_predict: 1 },
        },
        useCpu ? 45 : Math.ceil(FIRST_TOKEN_TIMEOUT_MS / 1000),
      )
    }

    try {
      await load(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && isTimeoutError(err)) {
        console.warn('Ollama GPU warm-up stalled; switching to CPU (num_gpu: 0).')
        await load(true).catch(() => {})
      }
    }
  }

  async generate(prompt: string, model?: string, options?: GenerationOptions): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''
    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const res = await localHttp(
        'POST',
        `${this.baseUrl}/api/generate`,
        {
          model: target,
          prompt,
          stream: false,
          keep_alive: KEEP_ALIVE,
          options: this.buildOptions(options),
          stop: STOP_SEQUENCES,
        },
        useCpu ? 120 : Math.ceil(FIRST_TOKEN_TIMEOUT_MS / 1000),
      )
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Ollama returned ${res.status}${res.body ? `: ${res.body}` : ''}`)
      }
      const data = JSON.parse(res.body) as { response?: string; error?: string }
      if (data.error) throw new Error(data.error)
      return data.response ?? ''
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && isTimeoutError(err)) {
        console.warn('Ollama GPU request timed out; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }

  async streamGenerate(
    prompt: string,
    model: string | undefined,
    onToken: (token: string) => void,
    options?: GenerationOptions,
  ): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''

    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      let full = ''
      let streamError: Error | null = null
      await localHttpStream(
        `${this.baseUrl}/api/generate`,
        {
          model: target,
          prompt,
          stream: true,
          keep_alive: KEEP_ALIVE,
          options: this.buildOptions(options),
          stop: STOP_SEQUENCES,
        },
        120,
        (line) => {
          try {
            const data = JSON.parse(line) as { response?: string; error?: string }
            if (data.error) {
              streamError = new Error(data.error)
              return
            }
            if (data.response) {
              full += data.response
              onToken(data.response)
            }
          } catch {
            // ignore malformed line
          }
        },
        useCpu ? undefined : FIRST_TOKEN_TIMEOUT_MS,
      )
      if (streamError) throw streamError
      return full
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && isTimeoutError(err)) {
        console.warn('Ollama GPU stream stalled; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }

  async chat(messages: ChatMessage[], model?: string, options?: GenerationOptions): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''
    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const body: Record<string, unknown> = {
        model: target,
        messages,
        stream: false,
        keep_alive: KEEP_ALIVE,
        options: this.buildOptions(options),
      }
      if (/qwen3/i.test(target)) body.think = false
      const res = await localHttp(
        'POST',
        `${this.baseUrl}/api/chat`,
        body,
        useCpu ? 120 : Math.ceil(FIRST_TOKEN_TIMEOUT_MS / 1000),
      )
      if (res.status < 200 || res.status >= 300) {
        throw new Error(`Ollama chat returned ${res.status}${res.body ? `: ${res.body}` : ''}`)
      }
      const data = JSON.parse(res.body) as { message?: { content?: string }; error?: string }
      if (data.error) throw new Error(data.error)
      return stripThinkingBlocks(data.message?.content ?? '')
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && isTimeoutError(err)) {
        console.warn('Ollama GPU chat timed out; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }

  async streamChat(
    messages: ChatMessage[],
    model: string | undefined,
    onToken: (token: string) => void,
    options?: GenerationOptions,
  ): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''

    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const body: Record<string, unknown> = {
        model: target,
        messages,
        stream: true,
        keep_alive: KEEP_ALIVE,
        options: this.buildOptions(options),
      }
      if (/qwen3/i.test(target)) body.think = false
      let full = ''
      let streamError: Error | null = null
      await localHttpStream(
        `${this.baseUrl}/api/chat`,
        body,
        120,
        (line) => {
          try {
            const data = JSON.parse(line) as { message?: { content?: string }; error?: string }
            if (data.error) {
              streamError = new Error(data.error)
              return
            }
            const delta = data.message?.content
            if (delta) {
              full += delta
              onToken(delta)
            }
          } catch {
            // ignore malformed line
          }
        },
        useCpu ? undefined : FIRST_TOKEN_TIMEOUT_MS,
      )
      if (streamError) throw streamError
      return full
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && isTimeoutError(err)) {
        console.warn('Ollama GPU chat stream stalled; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }
}
