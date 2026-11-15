import React, { useEffect, useRef, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Camera,
  RotateCcw,
  RefreshCw,
  AlertTriangle,
  VideoOff,
  Loader2,
  Lock,
  ExternalLink,
  User,
} from 'lucide-react'
import { drawDiagonalWatermark, getDefaultWatermarkText } from '@/lib/watermark'

interface EmbeddedCameraCaptureProps {
  /** URL de prévia da foto já escolhida (captura anterior ou foto arquivada por CPF). */
  previewUrl?: string | null
  /** Texto do rótulo do bloco (ex.: "Registro Fotográfico" / "Foto"). */
  label?: string
  /** Prefixo do nome do arquivo gerado pela captura. */
  fileNamePrefix?: string
  /** Marca d'água queimada na imagem capturada. */
  watermarkText?: string
  /** Chamado quando a foto final é confirmada (Capturar). */
  onPhotoChange: (file: File | null) => void
  /** Texto explicativo opcional exibido sob os controles. */
  hint?: string
}

type CameraError = {
  title: string
  message: string
  kind: 'permission' | 'iframe' | 'nocamera' | 'busy' | 'nostream' | 'other'
} | null

/**
 * Captura de foto EMBUTIDA (sem janela sobreposta): vídeo ao vivo direto no card,
 * botões Capturar/Refazer abaixo (sem upload — decisão do usuário). A permissão
 * de câmera negada mostra instrução clara no próprio card (cadeado da barra de endereço).
 */
export const EmbeddedCameraCapture: React.FC<EmbeddedCameraCaptureProps> = ({
  previewUrl = null,
  label = 'Registro Fotográfico',
  fileNamePrefix = 'foto_acesso',
  watermarkText,
  onPhotoChange,
  hint,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const frameTimerRef = useRef<number | null>(null)
  const [live, setLive] = useState(false) // câmera ativa, vídeo ao vivo
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<CameraError>(null)
  const [confirming, setConfirming] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(previewUrl)

  useEffect(() => {
    setPreview(previewUrl)
  }, [previewUrl])

  const stopStream = useCallback(() => {
    if (frameTimerRef.current !== null) {
      window.clearTimeout(frameTimerRef.current)
      frameTimerRef.current = null
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop()
        } catch {
          // ignore
        }
      })
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
  }, [])

  // Liga o stream ao elemento <video> (idempotente). Usado pelo callback ref,
  // pelo useEffect de reforço e logo após obter o stream.
  const attachStreamToVideo = useCallback((video: HTMLVideoElement | null) => {
    if (!video || !streamRef.current) return
    if (video.srcObject !== streamRef.current) video.srcObject = streamRef.current
    const p = video.play()
    if (p && typeof p.catch === 'function')
      p.catch(() => {
        /* autoplay já garantido pela interação */
      })
  }, [])

  // Callback ref: sempre que o <video> é (re)montado pelo React, recebe o stream.
  const setVideoRef = useCallback(
    (el: HTMLVideoElement | null) => {
      videoRef.current = el
      attachStreamToVideo(el)
    },
    [attachStreamToVideo],
  )

  // Vídeo travado: encerra o stream e mostra erro claro (com Tentar novamente).
  const failNoFrame = useCallback(() => {
    stopStream()
    setError({
      title: 'Câmera sem imagem',
      message:
        'A câmera foi aberta mas não transmite imagem — feche outros aplicativos que usem a câmera e verifique o obturador físico da webcam.',
      kind: 'nostream',
    })
  }, [stopStream])

  // Após ~3s, se o vídeo não tiver frame (readyState < 2 ou sem largura), falha.
  const scheduleFrameCheck = useCallback(
    (stream: MediaStream) => {
      if (frameTimerRef.current !== null) window.clearTimeout(frameTimerRef.current)
      frameTimerRef.current = window.setTimeout(() => {
        frameTimerRef.current = null
        if (streamRef.current !== stream) return
        const v = videoRef.current
        if (!v || v.readyState < 2 || v.videoWidth === 0) failNoFrame()
      }, 3000)
    },
    [failNoFrame],
  )

  const isInIframe = () => {
    try {
      return window.self !== window.top
    } catch {
      return true
    }
  }

  const startCamera = useCallback(async () => {
    stopStream()
    setConfirming(null)
    setError(null)
    setLoading(true)
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setError({
          title: 'Navegador sem suporte à câmera',
          message:
            'Este navegador não permite acesso direto à câmera. Atualize-o ou tente em outro aparelho.',
          kind: 'other',
        })
        return
      }
      let stream: MediaStream
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        })
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: true })
      }
      streamRef.current = stream
      // Track encerrada pelo sistema/driver: mostra o erro em vez de tela preta.
      stream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', () => {
          if (streamRef.current === stream) failNoFrame()
        })
      })
      setLive(true)
      // Se o <video> já existe (ex.: retry a partir do erro), liga agora; senão o
      // callback ref liga quando ele for montado.
      attachStreamToVideo(videoRef.current)
      scheduleFrameCheck(stream)
    } catch (err) {
      const e = err as DOMException
      const msg = String(e?.message || '')
      if (e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError') {
        if (isInIframe()) {
          setError({
            title: 'Câmera bloqueada no painel embutido',
            message:
              'A página está embutida em um painel (iframe) que bloqueia a câmera. Abra o sistema direto na aba do navegador.',
            kind: 'iframe',
          })
        } else {
          setError({
            title: 'Permissão de câmera negada',
            message:
              'Clique no cadeado ao lado do endereço do site (barra de endereço do navegador) e altere a permissão da Câmera para "Permitir", depois tente novamente.',
            kind: 'permission',
          })
        }
      } else if (e?.name === 'NotFoundError' || e?.name === 'DevicesNotFoundError') {
        setError({
          title: 'Nenhuma câmera encontrada',
          message: 'Nenhuma webcam foi detectada no aparelho.',
          kind: 'nocamera',
        })
      } else if (e?.name === 'NotReadableError' || e?.name === 'TrackStartError') {
        setError({
          title: 'Câmera ocupada',
          message: 'A câmera está em uso por outro aplicativo ou aba. Feche-o e tente novamente.',
          kind: 'busy',
        })
      } else if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('policy')) {
        // Só classifica como "painel embutido" quando a página REALMENTE está em
        // iframe; fora de iframe, permissão negada é a instrução do cadeado.
        if (isInIframe()) {
          setError({
            title: 'Câmera bloqueada no painel embutido',
            message:
              'O painel embutido (iframe) bloqueou a permissão de câmera. Abra o sistema direto na aba do navegador.',
            kind: 'iframe',
          })
        } else {
          setError({
            title: 'Permissão de câmera negada',
            message:
              'Clique no cadeado ao lado do endereço do site (barra de endereço do navegador) e altere a permissão da Câmera para "Permitir", depois tente novamente.',
            kind: 'permission',
          })
        }
      } else {
        // Diagnóstico fiel: mostra o nome do erro (e.name) junto à mensagem.
        setError({
          title: 'Câmera não disponível',
          message: `${e?.name || 'Erro'}${msg ? `: ${msg}` : ' — não foi possível acessar a câmera do dispositivo.'}`,
          kind: 'other',
        })
      }
    } finally {
      setLoading(false)
    }
  }, [stopStream, failNoFrame, scheduleFrameCheck, attachStreamToVideo])

  // Reforço: religa o stream quando `live` muda (o callback ref é o caminho principal).
  useEffect(() => {
    if (live) attachStreamToVideo(videoRef.current)
  }, [live, attachStreamToVideo])

  // Encerra o stream (e o timer de checagem) só ao desmontar
  useEffect(() => stopStream, [stopStream])

  const handleCaptureFrame = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError({
        title: 'Câmera iniciando',
        message: 'A câmera ainda não transmitiu o vídeo. Aguarde um instante e tente de novo.',
        kind: 'other',
      })
      return
    }
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setError({
        title: 'Erro de processamento',
        message: 'Não foi possível gerar a imagem no canvas do navegador.',
        kind: 'other',
      })
      return
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const wm = watermarkText || getDefaultWatermarkText()
    drawDiagonalWatermark(ctx, canvas.width, canvas.height, wm)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const arr = dataUrl.split(',')
    const mimeMatch = arr[0].match(/:(.*?);/)
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg'
    const bstr = atob(arr[1])
    let n = bstr.length
    const u8arr = new Uint8Array(n)
    while (n--) u8arr[n] = bstr.charCodeAt(n)
    const blob = new Blob([u8arr], { type: mime })
    const timestamp = Date.now()
    const file = new File([blob], `${fileNamePrefix}_${timestamp}.jpg`, {
      type: mime,
      lastModified: timestamp,
    })
    // Congela a prévia: encerra a câmera e mostra o frame capturado
    stopStream()
    setLive(false)
    setConfirming(file)
    if (preview) URL.revokeObjectURL(preview)
    setPreview(dataUrl)
  }

  const handleConfirm = () => {
    if (confirming) onPhotoChange(confirming)
    setConfirming(null)
    setLive(false)
  }

  const handleRetake = () => {
    if (preview && confirming) {
      // descarta o frame congelado e volta ao vídeo ao vivo
      setPreview(previewUrl ?? null)
      setConfirming(null)
      startCamera()
      return
    }
    setPreview(previewUrl ?? null)
    setConfirming(null)
    setLive(false)
  }

  return (
    <div className="space-y-2">
      <Label className="text-xs font-bold text-slate-700">{label}</Label>

      {/* Área de vídeo/preview — embutida no card, sem modal */}
      <div className="relative rounded-lg overflow-hidden border border-slate-300 bg-slate-950 aspect-[4/3] flex items-center justify-center">
        {live && !error ? (
          <>
            <video
              ref={setVideoRef}
              playsInline
              muted
              autoPlay
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-4 border-2 border-dashed border-white/40 rounded-lg flex items-center justify-center">
              <span className="text-[11px] text-white/80 bg-black/40 px-2.5 py-1 rounded-full backdrop-blur-sm">
                Enquadre a pessoa aqui
              </span>
            </div>
          </>
        ) : confirming ? (
          <div className="relative w-full h-full">
            <img src={preview || ''} alt="Foto capturada" className="w-full h-full object-cover" />
            <div className="absolute bottom-0 left-0 right-0 bg-slate-900/85 text-white px-2 py-1.5 text-[11px] text-center">
              Prévia da captura — confirme ou refaça
            </div>
          </div>
        ) : preview && !live ? (
          <img src={preview} alt="Prévia da foto" className="w-full h-full object-cover" />
        ) : error ? (
          <div className="absolute inset-0 bg-slate-900/95 flex flex-col items-center justify-center text-white gap-2.5 p-4 text-center overflow-y-auto">
            <div
              className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                error.kind === 'permission' || error.kind === 'iframe'
                  ? 'bg-amber-500/20 text-amber-300'
                  : 'bg-red-500/20 text-red-400'
              }`}
            >
              {error.kind === 'permission' || error.kind === 'iframe' ? (
                <Lock className="h-5 w-5" />
              ) : error.kind === 'nocamera' ? (
                <VideoOff className="h-5 w-5" />
              ) : (
                <AlertTriangle className="h-5 w-5" />
              )}
            </div>
            <div className="space-y-1 max-w-sm">
              <h4
                className={`text-xs font-bold ${
                  error.kind === 'permission' || error.kind === 'iframe'
                    ? 'text-amber-300'
                    : 'text-red-300'
                }`}
              >
                {error.title}
              </h4>
              <p className="text-[11px] text-slate-300 leading-relaxed">{error.message}</p>
            </div>
            {error.kind === 'permission' && (
              <div className="w-full max-w-sm bg-amber-950/60 border border-amber-500/40 rounded-lg p-2 text-left text-[11px] text-amber-100 space-y-1">
                <p className="font-bold">Como liberar:</p>
                <p className="leading-snug">
                  Clique no <span className="font-bold">cadeado 🔒</span> da barra de endereço do
                  navegador, abra <span className="font-bold">Permissões</span> e mude{' '}
                  <span className="font-bold">Câmera</span> para <b>Permitir</b>. Depois clique em
                  Tentar novamente.
                </p>
              </div>
            )}
            {error.kind === 'nostream' && (
              <div className="w-full max-w-sm bg-red-950/60 border border-red-500/40 rounded-lg p-2 text-left text-[11px] text-red-100 leading-snug">
                Verifique se outro programa (Teams, Zoom, navegador em outra aba) está usando a
                câmera e se a tampa/obturador da webcam está aberto.
              </div>
            )}
            {error.kind === 'iframe' && (
              <Button
                type="button"
                size="sm"
                onClick={() => window.open(window.location.href, '_blank', 'noopener,noreferrer')}
                className="text-[11px] bg-[#2E9E6B] hover:bg-emerald-600 text-white gap-1.5"
              >
                <ExternalLink className="h-3 w-3" /> Abrir em Nova Aba
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={startCamera}
              className="text-[11px] bg-white/10 text-white border-white/20 hover:bg-white/20 gap-1.5"
            >
              <RefreshCw className="h-3 w-3" /> Tentar novamente
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-1 text-slate-300">
            <User className="h-10 w-10 text-slate-500" />
            <span className="text-[11px] text-slate-500">Sem foto</span>
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 bg-slate-900/80 flex flex-col items-center justify-center text-white gap-2">
            <Loader2 className="h-7 w-7 animate-spin text-teal-400" />
            <span className="text-xs font-medium">Iniciando câmera...</span>
          </div>
        )}
      </div>

      {/* Botões de ação abaixo do vídeo */}
      <div className="flex items-center flex-wrap gap-2">
        {live && !error ? (
          <>
            <Button
              type="button"
              size="sm"
              onClick={handleCaptureFrame}
              className="gap-1.5 bg-[#2E9E6B] hover:bg-emerald-600 text-white"
            >
              <Camera className="h-3.5 w-3.5" /> Capturar
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleRetake}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Refazer
            </Button>
          </>
        ) : confirming ? (
          <>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirm}
              className="gap-1.5 bg-[#2E9E6B] hover:bg-emerald-600 text-white"
            >
              <Camera className="h-3.5 w-3.5" /> Usar esta foto
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleRetake}
              className="gap-1.5"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Refazer
            </Button>
          </>
        ) : (
          <Button type="button" size="sm" onClick={startCamera} className="gap-1.5">
            <Camera className="h-3.5 w-3.5" /> Ligar câmera
          </Button>
        )}
      </div>

      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
    </div>
  )
}
