import type { AIProvider, AIModel, ChatMessage, ProviderId } from '../types'

const DEFAULT_BASE_URL = 'http://localhost:11434'
const REQUEST_TIMEOUT_MS = 2500
const FIRST_TOKEN_TIMEOUT_MS = 6000
const KEEP_ALIVE = '30m'
const STOP_SEQUENCES = ['\nUser:', '\n\nUser:']

function withTimeout(ms: number): { controller: AbortController; clear: () => void } {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  return { controller, clear: () => clearTimeout(timer) }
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
    const { controller, clear } = withTimeout(REQUEST_TIMEOUT_MS)
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: controller.signal })
      return res.ok
    } catch {
      return false
    } finally {
      clear()
    }
  }

  async listModels(): Promise<AIModel[]> {
    const { controller, clear } = withTimeout(REQUEST_TIMEOUT_MS)
    try {
      const res = await fetch(`${this.baseUrl}/api/tags`, { signal: controller.signal })
      if (!res.ok) return []
      const data = (await res.json()) as { models?: Array<Record<string, unknown>> }
      const models: AIModel[] = (data.models ?? []).map((m) => ({
        name: String(m.name ?? ''),
        size: typeof m.size === 'number' ? m.size : undefined,
        modifiedAt: typeof m.modified_at === 'string' ? m.modified_at : undefined,
        digest: typeof m.digest === 'string' ? m.digest : undefined,
      }))
      return models
    } catch {
      return []
    } finally {
      clear()
    }
  }

  currentModel(): string | null {
    return this.selectedModel
  }

  setModel(model: string | null): void {
    this.selectedModel = model
  }

  private buildOptions(): Record<string, unknown> {
    return this.forceCpu
      ? { num_ctx: 4096, temperature: 0.7, num_gpu: 0 }
      : { num_ctx: 4096, temperature: 0.7 }
  }

  async warmUp(model?: string): Promise<void> {
    const target = model ?? this.selectedModel
    if (!target) return
    const load = async (useCpu: boolean): Promise<void> => {
      if (useCpu) this.forceCpu = true
      const { controller, clear } = withTimeout(useCpu ? 45000 : FIRST_TOKEN_TIMEOUT_MS)
      try {
        // Minimal 1-token ping loads the model into RAM/VRAM and catches GPU hangs before turn 1.
        await fetch(`${this.baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: target,
            prompt: 'hi',
            stream: false,
            keep_alive: KEEP_ALIVE,
            options: { ...this.buildOptions(), num_predict: 1 },
          }),
        })
      } finally {
        clear()
      }
    }

    try {
      await load(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && err instanceof Error && err.name === 'AbortError') {
        console.warn('Ollama GPU warm-up stalled; switching to CPU (num_gpu: 0).')
        await load(true).catch(() => {})
      }
    }
  }

  async generate(prompt: string, model?: string): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''
    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const { controller, clear } = withTimeout(useCpu ? 60000 : FIRST_TOKEN_TIMEOUT_MS)
      try {
        const res = await fetch(`${this.baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: target,
            prompt,
            stream: false,
            keep_alive: KEEP_ALIVE,
            options: this.buildOptions(),
            stop: STOP_SEQUENCES,
          }),
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          throw new Error(`Ollama returned ${res.status}${text ? `: ${text}` : ''}`)
        }
        const data = (await res.json()) as { response?: string; error?: string }
        if (data.error) throw new Error(data.error)
        return data.response ?? ''
      } finally {
        clear()
      }
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && err instanceof Error && err.name === 'AbortError') {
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
  ): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''

    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const controller = new AbortController()
      let gotFirstByte = false
      const totalTimer = setTimeout(() => controller.abort(), 120000)
      const firstByteTimer = !useCpu
        ? setTimeout(() => {
            if (!gotFirstByte) controller.abort()
          }, FIRST_TOKEN_TIMEOUT_MS)
        : null
      try {
        const res = await fetch(`${this.baseUrl}/api/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            model: target,
            prompt,
            stream: true,
            keep_alive: KEEP_ALIVE,
            options: this.buildOptions(),
            stop: STOP_SEQUENCES,
          }),
        })
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '')
          throw new Error(`Ollama stream failed (${res.status})${text ? `: ${text}` : ''}`)
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let lineBuffer = ''
        let full = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (!gotFirstByte && value && value.length > 0) {
            gotFirstByte = true
            if (firstByteTimer) clearTimeout(firstByteTimer)
          }
          lineBuffer += decoder.decode(value, { stream: true })
          const lines = lineBuffer.split('\n')
          lineBuffer = lines.pop() ?? ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed) continue
            try {
              const data = JSON.parse(trimmed) as {
                response?: string
                done?: boolean
                error?: string
              }
              if (data.error) throw new Error(data.error)
              if (data.response) {
                full += data.response
                onToken(data.response)
              }
              if (data.done) return full
            } catch (err) {
              if (err instanceof Error && !(err instanceof SyntaxError)) throw err
            }
          }
        }
        const tail = lineBuffer.trim()
        if (tail) {
          try {
            const data = JSON.parse(tail) as { response?: string }
            if (data.response) {
              full += data.response
              onToken(data.response)
            }
          } catch {
            // ignore trailing incomplete JSON
          }
        }
        return full
      } finally {
        clearTimeout(totalTimer)
        if (firstByteTimer) clearTimeout(firstByteTimer)
      }
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && err instanceof Error && err.name === 'AbortError') {
        console.warn('Ollama GPU stream stalled; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }

  async chat(messages: ChatMessage[], model?: string): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''
    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const { controller, clear } = withTimeout(useCpu ? 60000 : FIRST_TOKEN_TIMEOUT_MS)
      try {
        const body: Record<string, unknown> = {
          model: target,
          messages,
          stream: false,
          keep_alive: KEEP_ALIVE,
          options: this.buildOptions(),
        }
        if (/qwen3/i.test(target)) body.think = false
        const res = await fetch(`${this.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(body),
        })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          throw new Error(`Ollama chat returned ${res.status}${text ? `: ${text}` : ''}`)
        }
        const data = (await res.json()) as {
          message?: { content?: string }
          error?: string
        }
        if (data.error) throw new Error(data.error)
        return data.message?.content ?? ''
      } finally {
        clear()
      }
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && err instanceof Error && err.name === 'AbortError') {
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
  ): Promise<string> {
    const target = model ?? this.selectedModel
    if (!target) return ''

    const run = async (useCpu: boolean): Promise<string> => {
      if (useCpu) this.forceCpu = true
      const controller = new AbortController()
      let gotFirstByte = false
      const totalTimer = setTimeout(() => controller.abort(), 120000)
      const firstByteTimer = !useCpu
        ? setTimeout(() => {
            if (!gotFirstByte) controller.abort()
          }, FIRST_TOKEN_TIMEOUT_MS)
        : null
      try {
        const body: Record<string, unknown> = {
          model: target,
          messages,
          stream: true,
          keep_alive: KEEP_ALIVE,
          options: this.buildOptions(),
        }
        if (/qwen3/i.test(target)) body.think = false
        const res = await fetch(`${this.baseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify(body),
        })
        if (!res.ok || !res.body) {
          const text = await res.text().catch(() => '')
          throw new Error(`Ollama chat stream failed (${res.status})${text ? `: ${text}` : ''}`)
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let lineBuffer = ''
        let full = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (!gotFirstByte && value && value.length > 0) {
            gotFirstByte = true
            if (firstByteTimer) clearTimeout(firstByteTimer)
          }
          lineBuffer += decoder.decode(value, { stream: true })
          const lines = lineBuffer.split('\n')
          lineBuffer = lines.pop() ?? ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (!trimmed) continue
            try {
              const data = JSON.parse(trimmed) as {
                message?: { content?: string }
                done?: boolean
                error?: string
              }
              if (data.error) throw new Error(data.error)
              const delta = data.message?.content
              if (delta) {
                full += delta
                onToken(delta)
              }
              if (data.done) return full
            } catch (err) {
              if (err instanceof Error && !(err instanceof SyntaxError)) throw err
            }
          }
        }
        const tail = lineBuffer.trim()
        if (tail) {
          try {
            const data = JSON.parse(tail) as { message?: { content?: string } }
            const delta = data.message?.content
            if (delta) {
              full += delta
              onToken(delta)
            }
          } catch {
            // ignore trailing incomplete JSON
          }
        }
        return full
      } finally {
        clearTimeout(totalTimer)
        if (firstByteTimer) clearTimeout(firstByteTimer)
      }
    }

    try {
      return await run(this.forceCpu)
    } catch (err) {
      if (!this.forceCpu && err instanceof Error && err.name === 'AbortError') {
        console.warn('Ollama GPU chat stream stalled; retrying on CPU (num_gpu: 0).')
        return run(true)
      }
      throw err
    }
  }
}
