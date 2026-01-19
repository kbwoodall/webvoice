import { useEffect, useRef, useState } from 'react'
import './App.css'

// Simple voice component with 60s cap, optional file save, and TTS playback
function VoiceRecorder({ maxDurationMs = 60_000 }: { maxDurationMs?: number }) {
  const [isRecording, setIsRecording] = useState(false)
  const [timeLeftMs, setTimeLeftMs] = useState(maxDurationMs)
  const [error, setError] = useState<string | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [mimeType, setMimeType] = useState<string>('')
  const [autoSaveToFile, setAutoSaveToFile] = useState<boolean>(false)
  const [fileName, setFileName] = useState<string>('recording.webm')
  const [resultText, setResultText] = useState<string>('Hello! This is a test of speaking back results.')

  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<BlobPart[]>([])
  const timerRef = useRef<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    return () => {
      // cleanup on unmount
      stopRecordingInternal(false)
      if (audioUrl) URL.revokeObjectURL(audioUrl)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startRecording = async () => {
    setError(null)
    setAudioUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev)
      return null
    })
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
      ]
      const supportedType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
      const mr = new MediaRecorder(stream, supportedType ? { mimeType: supportedType } : undefined)
      setMimeType(supportedType || mr.mimeType)

      chunksRef.current = []
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType })
        const url = URL.createObjectURL(blob)
        setAudioUrl(url)
        if (autoSaveToFile) {
          doDownload(blob)
        }
      }

      mediaRecorderRef.current = mr
      mr.start()
      setIsRecording(true)
      setTimeLeftMs(maxDurationMs)

      // countdown and auto-stop
      const startedAt = Date.now()
      timerRef.current = window.setInterval(() => {
        const elapsed = Date.now() - startedAt
        const remaining = Math.max(0, maxDurationMs - elapsed)
        setTimeLeftMs(remaining)
        if (remaining <= 0) {
          stopRecordingInternal(true)
        }
      }, 100)
    } catch (err: any) {
      console.error(err)
      setError(err?.message || 'Failed to start recording')
      stopRecordingInternal(false)
    }
  }

  const stopRecordingInternal = (fromTimer: boolean) => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    const mr = mediaRecorderRef.current
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop()
      } catch {}
    }
    mediaRecorderRef.current = null
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
    if (!fromTimer) setTimeLeftMs(0)
    setIsRecording(false)
  }

  const stopRecording = () => stopRecordingInternal(false)

  const doDownload = (blob?: Blob) => {
    const b = blob || (audioUrl ? undefined : undefined)
    let finalBlob = b
    if (!finalBlob) {
      // rebuild blob from chunks if available
      if (chunksRef.current.length > 0) {
        finalBlob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' })
      }
    }
    if (!finalBlob && audioUrl) {
      // fetch the blob back from object URL
      fetch(audioUrl)
        .then((r) => r.blob())
        .then((bl) => triggerDownload(bl))
      return
    }
    if (finalBlob) triggerDownload(finalBlob)
  }

  const triggerDownload = (blob: Blob) => {
    const a = document.createElement('a')
    const url = URL.createObjectURL(blob)
    a.href = url
    a.download = sanitizeFileName(fileName) || defaultFileName()
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const defaultFileName = () => {
    const ts = new Date().toISOString().replace(/[:.]/g, '-')
    const ext = (mimeType.includes('ogg') && 'ogg') || (mimeType.includes('mp4') && 'm4a') || 'webm'
    return `recording-${ts}.${ext}`
  }

  const sanitizeFileName = (name: string) => name.replace(/[^a-zA-Z0-9._-]/g, '_')

  const speakResults = () => {
    try {
      const synth = window.speechSynthesis
      if (!synth) {
        setError('Speech Synthesis not supported in this browser')
        return
      }
      // cancel any ongoing speech
      synth.cancel()
      const utter = new SpeechSynthesisUtterance(resultText || 'No results provided')
      utter.rate = 1
      utter.pitch = 1
      utter.volume = 1
      synth.speak(utter)
    } catch (e: any) {
      setError(e?.message || 'Failed to speak results')
    }
  }

  const downloadResults = () => {
    try {
      const blob = new Blob([resultText || ''], { type: 'text/plain' })
      const a = document.createElement('a')
      const url = URL.createObjectURL(blob)
      a.href = url
      const ts = new Date().toISOString().replace(/[:.]/g, '-')
      a.download = sanitizeFileName(`results-${ts}.txt`)
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (e: any) {
      setError(e?.message || 'Failed to download results')
    }
  }

  const playAudio = async () => {
    try {
      if (!audioUrl || !audioRef.current) return
      // reset to start on each click
      audioRef.current.currentTime = 0
      await audioRef.current.play()
    } catch (e: any) {
      console.error(e)
      setError(e?.message || 'Unable to play audio')
    }
  }

  const secondsLeft = Math.ceil(timeLeftMs / 1000)

  return (
    <div className="voice-recorder">
      <h2>Voice Recorder (60s max)</h2>
      <div className="controls">
        {!isRecording ? (
          <button className="primary" onClick={startRecording}>Start Recording</button>
        ) : (
          <button className="danger" onClick={stopRecording}>Stop</button>
        )}
        <div className={`timer ${secondsLeft <= 5 ? 'warn' : ''}`}>{secondsLeft}s</div>
      </div>

      <div className="save-row">
        <label>
          <input
            type="checkbox"
            checked={autoSaveToFile}
            onChange={(e) => setAutoSaveToFile(e.target.checked)}
          />
          Auto-save to file when done
        </label>
        <input
          type="text"
          value={fileName}
          onChange={(e) => setFileName(e.target.value)}
          placeholder="recording.webm"
          className="filename"
          disabled={!autoSaveToFile}
        />
        <button onClick={() => doDownload()} disabled={!audioUrl}>Download</button>
      </div>

      {audioUrl && (
        <div className="playback">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <audio controls src={audioUrl} ref={audioRef} />
            <button onClick={playAudio} disabled={!audioUrl}>Play</button>
          </div>
          <div className="hint">MIME: {mimeType || 'default'}</div>
        </div>
      )}

      <div className="tts">
        <h3>Speak Back Results</h3>
        <textarea
          value={resultText}
          onChange={(e) => setResultText(e.target.value)}
          rows={3}
          placeholder="Type results to speak back..."
        />
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button onClick={speakResults} disabled={!resultText}>Speak</button>
          <button onClick={() => downloadResults()} disabled={!resultText}>Download</button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
    </div>
  )
}

function App() {
  return (
    <div className="app">
      <h1>Web Voice</h1>
      <VoiceRecorder maxDurationMs={60_000} />
      <p className="read-the-docs">Microphone permission is required. Recording stops automatically at 60 seconds.</p>
    </div>
  )
}

export default App
