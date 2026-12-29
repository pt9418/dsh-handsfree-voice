/**
 * Continuous voice conversation for the DSH Web composer.
 *
 * Browser-only plugin: a VAD-segmented microphone capture feeds the existing
 * speech Remote, the transcript is inserted and submitted through the public
 * composer action face, and finalized assistant replies are read aloud
 * through the existing readAloud Remote. Speaking during playback stops it.
 */
window.__ModuleLoader__.load({
  id: 'dsh-handsfree-voice',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'continuous-voice'
    const DICT = {
      zh: {
        idle: '连续语音',
        hint: '免按键语音对话：说完自动发送，回复完成后自动朗读；戴上耳机效果更好。',
        'phase.starting': '正在开启…',
        'phase.listening': '正在聆听…',
        'phase.capturing': '正在聆听…',
        'phase.transcribing': '正在识别…',
        'phase.reading': '正在朗读…',
        'phase.paused': '已暂停',
        'phase.idle': '连续语音',
        live: '连续语音：{phase}',
        'live.readingHint': '（开口说话可打断）',
        'error.permission': '麦克风权限被拒绝',
        'error.device': '没有可用的麦克风',
        'error.unavailable': '当前浏览器不支持语音录制',
        'error.capture': '录音失败，请重试',
        'error.speechUnavailable': '语音识别服务尚未就绪：请登录 DeepSeek 账号或配置 API Key，以使用云端识别',
        'error.speechAuth': '语音识别未登录或 API Key 无效',
        'error.speechQuota': '语音识别额度不足',
        'error.speechFailed': '语音识别失败：{message}',
        'error.insertFailed': '无法写入输入框，请稍后再试',
        'error.locked': '输入框当前不可用（可能有待处理的确认），本次语音未发送',
        'error.noInput': '输入框不可用',
        'error.readAuth': '朗读服务尚未就绪：请登录 DeepSeek 账号或配置 API Key',
        'error.readQuota': '朗读额度不足',
        'error.readFailed': '朗读失败：{message}',
        'notice.sent': '已发送，等待回复',
        'notice.empty': '没有听清，请再说一遍',
        'notice.noText': '这条回复没有可朗读的文字',
      },
      en: {
        idle: 'Continuous voice',
        hint: 'Hands-free voice conversation: speech is sent after you pause and completed replies are read aloud. Headphones improve reliability.',
        'phase.starting': 'Starting…',
        'phase.listening': 'Listening…',
        'phase.capturing': 'Listening…',
        'phase.transcribing': 'Transcribing…',
        'phase.reading': 'Reading aloud…',
        'phase.paused': 'Paused',
        'phase.idle': 'Continuous voice',
        live: 'Continuous voice: {phase}',
        'live.readingHint': ' (speak to interrupt)',
        'error.permission': 'Microphone permission was denied',
        'error.device': 'No microphone is available',
        'error.unavailable': 'This browser cannot record audio',
        'error.capture': 'Recording failed; please try again',
        'error.speechUnavailable': 'Speech recognition is not ready: sign in to a DeepSeek account or configure an API key to use cloud recognition',
        'error.speechAuth': 'Speech recognition is not signed in or its API key is invalid',
        'error.speechQuota': 'Speech recognition quota is exhausted',
        'error.speechFailed': 'Speech recognition failed: {message}',
        'error.insertFailed': 'The transcript could not be inserted into the composer',
        'error.locked': 'The composer is unavailable (a confirmation may be pending); this utterance was not sent',
        'error.noInput': 'The composer is unavailable',
        'error.readAuth': 'Read aloud is not ready: sign in to a DeepSeek account or configure an API key',
        'error.readQuota': 'Read aloud quota is exhausted',
        'error.readFailed': 'Read aloud failed: {message}',
        'notice.sent': 'Sent; waiting for the reply',
        'notice.empty': 'Nothing was recognized; please speak again',
        'notice.noText': 'This reply has no text to read',
      },
    }

    const SILENCE_MS = 850
    const TICK_MS = 80
    const SPEECH_FRAMES = 2
    const CALIBRATION_MS = 700
    const MIN_BARGE = 0.02
    const BARGE_FACTOR = 1.5
    const READ_DRAIN_POLL_MS = 100

    function truncate(text, max) {
      const value = String(text == null ? '' : text)
      return value.length > max ? value.slice(0, max - 1) + '…' : value
    }

    function messageOf(error) {
      if (error && typeof error === 'object') {
        if (typeof error.message === 'string' && error.message !== '') return error.message
        if (error.error && typeof error.error.message === 'string') return error.error.message
        try { return JSON.stringify(error) } catch (ignored) { return String(error) }
      }
      return String(error)
    }

    function unwrap(result) {
      if (result && typeof result.ok === 'boolean') {
        if (!result.ok) throw result.error instanceof Error ? result.error : Object.assign(new Error(messageOf(result.error)), result.error)
        return result.value
      }
      return result
    }

    function micErrorInfo(error) {
      const name = error && error.name
      if (name === 'NotAllowedError' || name === 'SecurityError') return { key: 'error.permission' }
      if (name === 'NotFoundError' || name === 'OverconstrainedError') return { key: 'error.device' }
      if (name === 'NotSupportedError') return { key: 'error.unavailable' }
      return { key: 'error.capture' }
    }

    function speechErrorInfo(error) {
      if (error && error.__cvUnavailable === true) return { key: 'error.speechUnavailable' }
      const details = error && error.details
      const code = (details && details.code) || (error && error.code)
      if (code === 'sign-in-required' || code === 'api-key-invalid') return { key: 'error.speechAuth' }
      if (code === 'quota-exceeded') return { key: 'error.speechQuota' }
      return { key: 'error.speechFailed', params: { message: truncate(messageOf(error), 120) } }
    }

    function readErrorInfo(error) {
      const details = error && error.details
      const code = (details && details.code) || (error && error.code)
      const message = messageOf(error)
      if (code === 'quota-exceeded') return { key: 'error.readQuota' }
      if (code === 'sign-in-required' || code === 'service-unavailable'
        || /provider is unavailable|not signed in|sign-in|api key/i.test(message)) {
        return { key: 'error.readAuth' }
      }
      return { key: 'error.readFailed', params: { message: truncate(message, 120) } }
    }

    function pcmBytes(base64) {
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
      return bytes
    }

    /** Encode mono floating-point samples as the 16 kHz PCM16 WAV the speech Remote accepts. */
    function encodeWave(samples) {
      const bytes = new Uint8Array(44 + samples.length * 2)
      const view = new DataView(bytes.buffer)
      const text = (at, value) => { for (let i = 0; i < value.length; i++) bytes[at + i] = value.charCodeAt(i) }
      text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
      view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
      view.setUint32(24, 16000, true); view.setUint32(28, 32000, true)
      view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data')
      view.setUint32(40, samples.length * 2, true)
      for (let i = 0; i < samples.length; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]))
        view.setInt16(44 + i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
      }
      return bytes
    }

    function audioBase64(bytes) {
      let text = ''
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
      return btoa(text)
    }

    /** Gapless PCM playback on an AudioContext created under the enable click. */
    function createPlayer(context) {
      const playing = new Set()
      let end = 0
      return {
        enqueue(pcm, sampleRate) {
          const frames = pcm.byteLength >> 1
          if (frames <= 0) return
          const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength)
          const buffer = context.createBuffer(1, frames, sampleRate)
          const channel = buffer.getChannelData(0)
          for (let index = 0; index < frames; index++) channel[index] = view.getInt16(index * 2, true) / 32768
          const source = context.createBufferSource()
          source.buffer = buffer
          source.connect(context.destination)
          const start = Math.max(end, context.currentTime + 0.03)
          source.start(start)
          end = start + buffer.duration
          playing.add(source)
          source.addEventListener('ended', () => { playing.delete(source) }, { once: true })
        },
        bufferedSeconds() { return Math.max(0, end - context.currentTime) },
        stop() {
          for (const source of playing) {
            try { source.stop() } catch (ignored) { /* already ended */ }
          }
          playing.clear()
          end = context.currentTime
        },
      }
    }

    class VoiceSession {
      constructor(sessionId, speech, readAloud) {
        this.sessionId = sessionId
        this.speech = speech
        this.readAloud = readAloud
        this.listeners = new Set()
        this.state = { enabled: false, phase: 'idle', error: null, notice: null }
        this.inputActions = null
        this.locked = false
        this.audioCtx = null
        this.stream = null
        this.source = null
        this.analyser = null
        this.samples = null
        this.timer = null
        this.recording = null
        this.speechFrames = 0
        this.silenceSince = 0
        this.calibrating = false
        this.calibrationStart = 0
        this.calibration = []
        this.noiseFloor = 0.01
        this.threshold = 0.015
        this.busy = false
        this.abort = null
        this.readAbort = null
        this.player = null
        this.reading = false
        this.lastTurnId = null
        this.baselineMessageId = null
        this.maxDurationSeconds = 120
        this.visibilityHandler = null
        this.disposed = false
      }

      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      }

      patch(patch) {
        this.state = { ...this.state, ...patch }
        for (const listener of [...this.listeners]) {
          try { listener() } catch (error) { console.error('[continuous-voice] listener failed', error) }
        }
      }

      setInput(inputActions, locked) {
        this.inputActions = inputActions
        this.locked = locked
      }

      async start(baselineMessageId) {
        if (this.state.enabled) return
        this.baselineMessageId = baselineMessageId || null
        this.patch({ enabled: true, phase: 'starting', error: null, notice: null })
        const AudioCtor = window.AudioContext || window.webkitAudioContext
        if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function'
          || typeof MediaRecorder === 'undefined' || typeof AudioCtor === 'undefined') {
          this.patch({ enabled: false, phase: 'idle', error: { key: 'error.unavailable' } })
          return
        }
        try {
          await this.acquire()
          await this.announceReadiness()
        } catch (error) {
          this.releaseCapture()
          this.stopReading()
          if (this.audioCtx) {
            const context = this.audioCtx
            this.audioCtx = null
            try { void context.close() } catch (ignored) { /* noop */ }
          }
          this.patch({ enabled: false, phase: 'idle', error: micErrorInfo(error) })
        }
      }

      async announceReadiness() {
        if (!this.state.enabled) return
        try {
          const catalog = unwrap(await this.speech.catalog())
          if (!this.state.enabled) return
          this.maxDurationSeconds = catalog.maxDurationSeconds || this.maxDurationSeconds
          const provider = catalog.providers.find((candidate) => candidate.id === catalog.selection.providerId)
          const usable = provider && (provider.preparation.phase === 'ready'
            || provider.preparation.phase === 'standby' || provider.preparation.phase === 'waking')
          if (!usable) this.patch({ error: { key: 'error.speechUnavailable' } })
        } catch (error) {
          if (this.state.enabled) this.patch({ error: speechErrorInfo(error) })
        }
      }

      stop() {
        const wasEnabled = this.state.enabled
        if (this.abort) { try { this.abort.abort() } catch (ignored) { /* noop */ } this.abort = null }
        this.busy = false
        this.releaseCapture()
        this.stopReading()
        if (this.visibilityHandler) {
          document.removeEventListener('visibilitychange', this.visibilityHandler)
          this.visibilityHandler = null
        }
        if (this.audioCtx) {
          const context = this.audioCtx
          this.audioCtx = null
          try { void context.close() } catch (ignored) { /* noop */ }
        }
        this.lastTurnId = null
        this.patch({ enabled: false, phase: 'idle', error: null, notice: null })
        if (wasEnabled) { /* state already published */ }
      }

      destroy() {
        this.disposed = true
        this.stop()
        this.listeners.clear()
      }

      installVisibility() {
        if (this.visibilityHandler) return
        this.visibilityHandler = () => {
          if (!this.state.enabled || this.disposed) return
          if (document.hidden) {
            this.releaseCapture()
            this.patch({ phase: this.reading ? 'reading' : 'paused' })
          } else if (!this.stream) {
            this.acquire().catch((error) => {
              this.patch({ error: micErrorInfo(error) })
            })
          }
        }
        document.addEventListener('visibilitychange', this.visibilityHandler)
      }

      async acquire() {
        if (!this.state.enabled) return
        const AudioCtor = window.AudioContext || window.webkitAudioContext
        if (!this.audioCtx || this.audioCtx.state === 'closed') this.audioCtx = new AudioCtor()
        if (this.audioCtx.state === 'suspended') {
          try { await this.audioCtx.resume() } catch (ignored) { /* playback may still work after a gesture */ }
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
          video: false,
        })
        if (!this.state.enabled || this.disposed) {
          for (const track of stream.getTracks()) track.stop()
          return
        }
        this.stream = stream
        this.source = this.audioCtx.createMediaStreamSource(stream)
        const analyser = this.audioCtx.createAnalyser()
        analyser.fftSize = 2048
        analyser.smoothingTimeConstant = 0.3
        this.source.connect(analyser)
        this.analyser = analyser
        this.samples = new Float32Array(analyser.fftSize)
        this.noiseFloor = 0.01
        this.threshold = 0.015
        this.calibrating = true
        this.calibration = []
        this.calibrationStart = performance.now()
        this.speechFrames = 0
        this.silenceSince = 0
        if (this.timer !== null) clearInterval(this.timer)
        this.timer = setInterval(() => { this.tick() }, TICK_MS)
        for (const track of stream.getAudioTracks()) {
          track.addEventListener('ended', () => {
            if (!this.state.enabled || this.disposed) return
            this.stop()
            this.patch({ error: { key: 'error.capture' } })
          }, { once: true })
        }
        this.installVisibility()
        this.patch({ phase: this.reading ? 'reading' : 'listening', error: null })
      }

      releaseCapture() {
        if (this.timer !== null) { clearInterval(this.timer); this.timer = null }
        const recording = this.recording
        this.recording = null
        if (recording) {
          recording.cancelled = true
          try { if (recording.recorder.state !== 'inactive') recording.recorder.stop() } catch (ignored) { /* noop */ }
        }
        this.analyser = null
        this.source = null
        this.samples = null
        this.speechFrames = 0
        this.silenceSince = 0
        if (this.stream) {
          for (const track of this.stream.getTracks()) track.stop()
          this.stream = null
        }
      }

      tick() {
        if (!this.analyser || !this.state.enabled || this.disposed || document.hidden) return
        this.analyser.getFloatTimeDomainData(this.samples)
        let sum = 0
        for (let index = 0; index < this.samples.length; index++) {
          const sample = this.samples[index]
          sum += sample * sample
        }
        const rms = Math.sqrt(sum / this.samples.length)
        const now = performance.now()
        if (this.calibrating) {
          this.calibration.push(rms)
          if (now - this.calibrationStart >= CALIBRATION_MS && this.calibration.length >= 4) {
            const sorted = this.calibration.slice().sort((left, right) => left - right)
            const noise = sorted[Math.floor(sorted.length * 0.25)] || 0.005
            this.noiseFloor = noise
            this.threshold = Math.min(0.06, Math.max(0.008, noise * 2.5 + 0.004))
            this.calibrating = false
            this.calibration = []
          }
          return
        }
        if (this.busy) { this.speechFrames = 0; return }
        if (!this.recording && !this.reading && rms < this.threshold) {
          this.noiseFloor = this.noiseFloor * 0.98 + rms * 0.02
          this.threshold = Math.min(0.06, Math.max(0.008, this.noiseFloor * 2.5 + 0.004))
        }
        const loudThreshold = this.reading ? Math.max(this.threshold * BARGE_FACTOR, MIN_BARGE) : this.threshold
        const loud = rms > loudThreshold
        if (this.recording) {
          if (loud) {
            this.silenceSince = 0
          } else if (this.silenceSince === 0) {
            this.silenceSince = now
          }
          const elapsed = now - this.recording.startedAt
          const maxMs = Math.max(5000, this.maxDurationSeconds * 1000)
          if (elapsed > maxMs || (this.silenceSince !== 0 && now - this.silenceSince >= SILENCE_MS)) {
            void this.endUtterance()
          }
          return
        }
        if (loud) {
          this.speechFrames += 1
          if (this.speechFrames >= SPEECH_FRAMES) {
            this.speechFrames = 0
            this.beginUtterance()
          }
        } else {
          this.speechFrames = 0
        }
      }

      beginUtterance() {
        if (!this.state.enabled || this.busy || this.recording) return
        if (this.reading) this.stopReading()
        if (!this.stream) return
        let recorder
        try { recorder = new MediaRecorder(this.stream) } catch (error) {
          this.patch({ error: { key: 'error.unavailable' } })
          return
        }
        const recording = {
          recorder,
          chunks: [],
          span: this.inputActions ? this.inputActions.captureInsertion() : null,
          startedAt: performance.now(),
          cancelled: false,
        }
        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) recording.chunks.push(event.data)
        }
        recorder.onerror = () => {
          if (this.recording === recording) {
            this.recording = null
            this.patch({ error: { key: 'error.capture' } })
          }
        }
        try { recorder.start() } catch (error) {
          this.patch({ error: { key: 'error.capture' } })
          return
        }
        this.recording = recording
        this.silenceSince = 0
        this.patch({ phase: 'capturing', error: null, notice: null })
      }

      stopRecorder(recording) {
        return new Promise((resolve, reject) => {
          const recorder = recording.recorder
          if (recorder.state === 'inactive') {
            resolve(new Blob(recording.chunks, { type: recorder.mimeType || 'audio/webm' }))
            return
          }
          recorder.onstop = () => resolve(new Blob(recording.chunks, { type: recorder.mimeType || 'audio/webm' }))
          recorder.onerror = () => reject(new Error('recorder failed'))
          try { recorder.stop() } catch (error) { reject(error) }
        })
      }

      async blobToWave(blob) {
        const context = this.audioCtx
        if (!context) throw new Error('audio context is closed')
        const decoded = await context.decodeAudioData(await blob.arrayBuffer())
        const seconds = Math.min(decoded.duration, this.maxDurationSeconds)
        const frames = Math.max(1, Math.floor(seconds * 16000))
        const OfflineCtor = window.OfflineAudioContext || window.webkitOfflineAudioContext
        const offline = new OfflineCtor(1, frames, 16000)
        const source = offline.createBufferSource()
        source.buffer = decoded
        source.connect(offline.destination)
        source.start()
        const rendered = await offline.startRendering()
        return encodeWave(rendered.getChannelData(0))
      }

      insertDraft(text, span) {
        const input = this.inputActions
        if (!input) return false
        try {
          if (span && input.insertText(text, span)) return true
          return input.insertText(text, input.captureInsertion())
        } catch (error) {
          console.error('[continuous-voice] insert failed', error)
          return false
        }
      }

      async endUtterance() {
        const recording = this.recording
        if (!recording || recording.cancelled) return
        this.recording = null
        this.silenceSince = 0
        this.busy = true
        this.patch({ phase: 'transcribing', error: null })
        const abort = new AbortController()
        this.abort = abort
        try {
          const blob = await this.stopRecorder(recording)
          if (!this.state.enabled || abort.signal.aborted) return
          if (blob.size === 0) {
            this.patch({ notice: { key: 'notice.empty' } })
            return
          }
          const wave = await this.blobToWave(blob)
          if (!this.state.enabled || abort.signal.aborted) return
          const catalog = unwrap(await this.speech.catalog())
          if (!this.state.enabled || abort.signal.aborted) return
          this.maxDurationSeconds = catalog.maxDurationSeconds || this.maxDurationSeconds
          const provider = catalog.providers.find((candidate) => candidate.id === catalog.selection.providerId)
          const usable = provider && (provider.preparation.phase === 'ready'
            || provider.preparation.phase === 'standby' || provider.preparation.phase === 'waking')
          if (!usable) {
            const error = new Error('speech provider is not ready')
            error.__cvUnavailable = true
            throw error
          }
          const result = unwrap(await this.speech.transcribe({
            audioBase64: audioBase64(wave),
            providerId: catalog.selection.providerId,
            language: catalog.selection.language,
          }, abort.signal))
          if (!this.state.enabled || abort.signal.aborted) return
          const text = result && typeof result.text === 'string' ? result.text.trim() : ''
          if (!text) {
            this.patch({ notice: { key: 'notice.empty' } })
            return
          }
          if (this.locked) {
            this.patch({ error: { key: 'error.locked' } })
            return
          }
          if (!this.insertDraft(text, recording.span)) {
            this.patch({ error: { key: 'error.insertFailed' } })
            return
          }
          this.inputActions.submit()
          this.patch({ phase: 'listening', notice: { key: 'notice.sent' } })
        } catch (error) {
          if (abort.signal.aborted || !this.state.enabled) return
          this.patch({ error: speechErrorInfo(error) })
        } finally {
          if (this.abort === abort) this.abort = null
          this.busy = false
          if (this.state.enabled) this.patch({ phase: this.reading ? 'reading' : 'listening' })
        }
      }

      onTurnComplete(messageId) {
        if (!this.state.enabled || this.disposed) return
        if (messageId === this.lastTurnId) return
        this.lastTurnId = messageId
        if (messageId === this.baselineMessageId) return
        if (this.busy || this.recording) return
        void this.readMessage(messageId)
      }

      waitBuffered(ms, signal) {
        return new Promise((resolve) => {
          const check = () => {
            if (signal.aborted || !this.player || !this.reading) { resolve(); return }
            if (this.player.bufferedSeconds() * 1000 <= ms) { resolve(); return }
            setTimeout(check, READ_DRAIN_POLL_MS)
          }
          check()
        })
      }

      waitDrained(signal) {
        return new Promise((resolve) => {
          const check = () => {
            if (signal.aborted || !this.player) { resolve(); return }
            if (this.player.bufferedSeconds() <= 0.02) { resolve(); return }
            setTimeout(check, READ_DRAIN_POLL_MS)
          }
          check()
        })
      }

      stopReading() {
        if (this.readAbort) {
          try { this.readAbort.abort() } catch (ignored) { /* noop */ }
          this.readAbort = null
        }
        if (this.player) {
          this.player.stop()
          this.player = null
        }
        if (this.reading) {
          this.reading = false
          if (this.state.enabled && !this.busy) this.patch({ phase: 'listening' })
        }
      }

      async readMessage(messageId) {
        if (!this.state.enabled || this.disposed) return
        this.stopReading()
        const target = { sessionId: this.sessionId, messageId }
        const signal = new AbortController()
        this.readAbort = signal
        this.reading = true
        this.player = createPlayer(this.audioCtx)
        try {
          if (this.audioCtx.state === 'suspended') {
            try { await this.audioCtx.resume() } catch (ignored) { /* playback waits for a gesture */ }
          }
          const plan = unwrap(await this.readAloud.plan(target, signal.signal))
          if (signal.signal.aborted || !this.player) return
          if (!plan.segments || plan.segments.length === 0) {
            this.patch({ notice: { key: 'notice.noText' } })
            return
          }
          this.patch({ phase: 'reading', error: null, notice: null })
          for (const segment of plan.segments) {
            await this.waitBuffered(plan.dispatchBelowMs, signal.signal)
            if (signal.signal.aborted || !this.player) return
            const request = {
              sessionId: this.sessionId,
              messageId,
              seq: plan.seq,
              voice: plan.voice,
              start: segment.start,
              end: segment.end,
            }
            for await (const frame of this.readAloud.synthesize(request, signal.signal)) {
              if (signal.signal.aborted || !this.player) return
              if (frame && typeof frame.pcm === 'string') {
                this.player.enqueue(pcmBytes(frame.pcm), plan.sampleRate)
              }
            }
          }
          await this.waitDrained(signal.signal)
        } catch (error) {
          if (!signal.signal.aborted && this.state.enabled && !this.disposed) {
            this.patch({ notice: readErrorInfo(error) })
          }
        } finally {
          if (this.readAbort === signal) {
            this.readAbort = null
            this.reading = false
            if (this.player) {
              this.player.stop()
              this.player = null
            }
            if (this.state.enabled && !this.busy) this.patch({ phase: 'listening' })
          }
        }
      }
    }

    /**
     * The closing assistant message id of the newest completed turn in the loaded
     * window. Completed turns are materialized as `turn-tail` nodes.
     */
    function latestClosingMessageId(snapshot) {
      try {
        const order = snapshot.order
        if (!order || order.length === 0) return null
        for (let index = order.length - 1; index >= 0; index--) {
          const node = snapshot.nodes.get(order[index])
          if (!node || node.kind !== 'turn-tail' || !node.data) continue
          const closing = node.data.closing
          return closing && closing.finalNode ? closing.finalNode.messageId : null
        }
        return null
      } catch (error) {
        return null
      }
    }

    function MicIcon() {
      return h('svg', {
        viewBox: '0 0 16 16',
        width: 14,
        height: 14,
        'aria-hidden': true,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        style: { flex: 'none' },
      },
        h('rect', { x: 6, y: 2, width: 4, height: 7, rx: 2, fill: 'currentColor', stroke: 'none' }),
        h('path', { d: 'M4 7.5a4 4 0 0 0 8 0' }),
        h('path', { d: 'M8 11.5v2' }),
        h('path', { d: 'M5.5 13.5h5' }),
      )
    }

    return {
      inject: ['remote', 'slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'zh', DICT.zh), 'continuous-voice: zh dictionary')
        ctx.effect(() => ctx.locale.register(NS, 'en', DICT.en), 'continuous-voice: en dictionary')

        ctx.inject(['remote:speech', 'remote:readAloud', 'slots'], (scope) => {
          const controllers = new Map()
          const getController = (sessionId) => {
            let controller = controllers.get(sessionId)
            if (!controller) {
              controller = new VoiceSession(sessionId, scope.remote.speech, scope.remote.readAloud)
              controllers.set(sessionId, controller)
            }
            return controller
          }
          scope.effect(() => () => {
            for (const controller of controllers.values()) controller.destroy()
            controllers.clear()
          }, 'continuous-voice: session controllers')

          function useVoiceState(controller) {
            const [, force] = React.useReducer((value) => value + 1, 0)
            React.useEffect(() => {
              if (!controller) return undefined
              return controller.subscribe(force)
            }, [controller])
            return controller ? controller.state : null
          }

          function VoiceToggle({ sessionId, inputActions, locked, useChat, t }) {
            const controller = React.useMemo(() => getController(sessionId), [sessionId])
            const state = useVoiceState(controller)
            const latestClosingId = useChat((snapshot) => latestClosingMessageId(snapshot))
            React.useEffect(() => {
              controller.setInput(inputActions, locked)
            }, [controller, inputActions, locked])
            React.useEffect(() => () => {
              const current = controllers.get(sessionId)
              if (current) current.stop()
            }, [sessionId])
            if (!state) return null
            const enabled = state.enabled
            const label = enabled ? t('phase.' + state.phase) : t('idle')
            return h('button', {
              type: 'button',
              'aria-pressed': enabled,
              title: t('hint'),
              onClick: () => { if (enabled) controller.stop(); else void controller.start(latestClosingId) },
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 28,
                padding: '0 8px',
                border: 'none',
                borderRadius: 'var(--dsw-radius-sm)',
                cursor: 'pointer',
                font: 'inherit',
                fontSize: 13,
                whiteSpace: 'nowrap',
                background: enabled ? 'var(--dsw-alias-state-business-tertiary)' : 'transparent',
                color: enabled ? 'var(--dsw-alias-label-primary-bluish)' : 'var(--dsw-alias-label-secondary)',
              },
            },
              h(MicIcon, { key: 'icon' }),
              h('span', { key: 'label' }, label),
            )
          }

          function VoiceStatus({ sessionId, t }) {
            const controller = React.useMemo(() => getController(sessionId), [sessionId])
            const state = useVoiceState(controller)
            if (!state) return null
            const children = []
            if (state.enabled) {
              const phase = t('phase.' + state.phase)
              children.push(h('span', { key: 'live' }, t('live', { phase }) + (state.phase === 'reading' ? t('live.readingHint') : '')))
            }
            if (state.error) {
              children.push(h('span', { key: 'error', style: { color: 'var(--dsw-alias-state-error-primary)' } },
                t(state.error.key, state.error.params)))
            }
            if (state.notice) {
              children.push(h('span', { key: 'notice' }, t(state.notice.key, state.notice.params)))
            }
            if (children.length === 0) return null
            return h('div', {
              role: 'status',
              'aria-live': 'polite',
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                maxWidth: '100%',
                padding: '2px 10px',
                borderRadius: 999,
                background: 'var(--dsw-alias-interactive-bg-hover)',
                color: 'var(--dsw-alias-label-secondary)',
                fontSize: 12,
                lineHeight: '18px',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              },
            }, children)
          }

          function AutoReadWatcher({ sessionId, messageId, useChat }) {
            const isLatest = useChat((snapshot) => latestClosingMessageId(snapshot) === messageId)
            React.useEffect(() => {
              if (!isLatest) return
              const controller = getController(sessionId)
              controller.onTurnComplete(messageId)
            }, [isLatest, messageId, sessionId])
            return null
          }

          scope.slots.inject('conversation.input.left', () => scope.slots.register({
            name: 'conversation.input.left',
            id: 'continuous-voice',
            order: 35,
            locale: NS,
          }, VoiceToggle))

          scope.slots.inject('conversation.composer.dock', () => scope.slots.register({
            name: 'conversation.composer.dock',
            id: 'continuous-voice-status',
            order: 6,
            locale: NS,
          }, VoiceStatus))

          scope.slots.inject('conversation.chat.assistant-actions', () => scope.slots.register({
            name: 'conversation.chat.assistant-actions',
            id: 'continuous-voice-autoread',
            order: 30,
          }, AutoReadWatcher))
        })
      },
    }
  },
})
