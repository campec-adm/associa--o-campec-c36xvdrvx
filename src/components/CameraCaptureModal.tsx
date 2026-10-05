import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  Camera,
  RefreshCw,
  Check,
  AlertTriangle,
  RotateCcw,
  VideoOff,
  SwitchCamera,
  Loader2,
  ShieldCheck,
} from 'lucide-react'
import { drawDiagonalWatermark, getDefaultWatermarkText } from '@/lib/watermark'

interface CameraCaptureModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCapture: (file: File) => void
  title?: string
  description?: string
  defaultFacingMode?: 'user' | 'environment'
  fileNamePrefix?: string
  watermarkText?: string
}

export const CameraCaptureModal: React.FC<CameraCaptureModalProps> = ({
  open,
  onOpenChange,
  onCapture,
  title = 'Tirar Foto com a Câmera',
  description = 'Posicione o documento ou seu rosto em frente à câmera e clique em Capturar.',
  defaultFacingMode = 'environment',
  fileNamePrefix = 'foto_captura',
  watermarkText,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)

  const [facingMode, setFacingMode] = useState<'user' | 'environment'>(defaultFacingMode)
  const [capturedDataUrl, setCapturedDataUrl] = useState<string | null>(null)
  const [isLoadingCamera, setIsLoadingCamera] = useState(false)
  const [cameraError, setCameraError] = useState<string | null>(null)
  const [hasMultipleCameras, setHasMultipleCameras] = useState(false)

  // Encerra todas as tracks da câmera ativa
  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop()
        } catch {
          // ignore
        }
      })
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
  }, [])

  // Inicia a câmera com o facingMode atual
  const startCamera = useCallback(
    async (mode: 'user' | 'environment') => {
      stopStream()
      setCameraError(null)
      setIsLoadingCamera(true)

      // Checa suporte no navegador
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setIsLoadingCamera(false)
        setCameraError(
          'Seu navegador ou dispositivo não possui suporte para acesso direto à câmera (getUserMedia não disponível ou conexão não segura/sem HTTPS).',
        )
        return
      }

      try {
        // Tenta obter dispositivos de vídeo para saber se há mais de uma câmera
        try {
          const devices = await navigator.mediaDevices.enumerateDevices()
          const videoInputs = devices.filter((d) => d.kind === 'videoinput')
          setHasMultipleCameras(videoInputs.length > 1)
        } catch {
          // ignore enumeration error
        }

        // Tenta constraints com facingMode
        let stream: MediaStream
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          })
        } catch (constraintErr: any) {
          // Fallback: se falhou por facingMode ou resolução estrita, tenta video: true
          console.warn('Fallback para video genérico:', constraintErr)
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          })
        }

        streamRef.current = stream

        if (videoRef.current) {
          videoRef.current.srcObject = stream
          try {
            await videoRef.current.play()
          } catch {
            // Alguns browsers exigem interação adicional
          }
        }
      } catch (err: any) {
        console.error('Erro ao acessar a câmera:', err)
        let errorMsg = 'Não foi possível acessar a câmera do dispositivo.'

        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          errorMsg =
            'Acesso à câmera bloqueado. Por favor, clique no ícone de cadeado/permissões ao lado do endereço do site no navegador e permita o uso da câmera para continuar.'
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          errorMsg = 'Nenhuma câmera foi encontrada conectada ao seu computador ou smartphone.'
        } else if (err.name === 'NotReadableError' || err.name === 'TrackStartError') {
          errorMsg =
            'A câmera já está sendo utilizada por outro aplicativo ou aba. Feche outros programas que usam a câmera e tente novamente.'
        } else if (err.name === 'OverconstrainedError') {
          errorMsg = 'A câmera não suporta as configurações solicitadas de resolução ou orientação.'
        } else if (err.message) {
          errorMsg = `Erro na câmera: ${err.message}`
        }

        setCameraError(errorMsg)
      } finally {
        setIsLoadingCamera(false)
      }
    },
    [stopStream],
  )

  // Dispara início da câmera quando o modal abre
  useEffect(() => {
    if (open) {
      setCapturedDataUrl(null)
      setFacingMode(defaultFacingMode)
      startCamera(defaultFacingMode)
    } else {
      stopStream()
      setCapturedDataUrl(null)
      setCameraError(null)
    }

    return () => {
      stopStream()
    }
  }, [open, defaultFacingMode, startCamera, stopStream])

  // Alternar entre câmera frontal e traseira
  const handleToggleFacingMode = () => {
    const next = facingMode === 'environment' ? 'user' : 'environment'
    setFacingMode(next)
    startCamera(next)
  }

  // Capturar foto do vídeo para o canvas aplicando a marca d'água queimada diretamente
  const handleCapture = () => {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Câmera ainda não inicializada. Aguarde o vídeo carregar.')
      return
    }

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight

    const ctx = canvas.getContext('2d')
    if (!ctx) {
      setCameraError('Erro ao processar imagem capturada.')
      return
    }

    // Desenha o frame do vídeo
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    // Queima a marca d'água permanente diagonal sobre a imagem
    const effectiveWatermark = watermarkText || getDefaultWatermarkText()
    drawDiagonalWatermark(ctx, canvas.width, canvas.height, effectiveWatermark)

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    setCapturedDataUrl(dataUrl)

    // Para o stream enquanto visualiza a foto congelada
    stopStream()
  }

  // Tirar novamente: descarta o frame e reabre o stream da câmera
  const handleRetake = () => {
    setCapturedDataUrl(null)
    startCamera(facingMode)
  }

  // Confirmar e converter para File
  const handleConfirm = () => {
    if (!capturedDataUrl) return

    // Converter dataURL em Blob e depois File
    const arr = capturedDataUrl.split(',')
    const mimeMatch = arr[0].match(/:(.*?);/)
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg'
    const bstr = atob(arr[1])
    let n = bstr.length
    const u8arr = new Uint8Array(n)
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n)
    }
    const blob = new Blob([u8arr], { type: mime })
    const timestamp = Date.now()
    const fileName = `${fileNamePrefix}_${timestamp}.jpg`
    const file = new File([blob], fileName, { type: mime, lastModified: timestamp })

    onCapture(file)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl w-full p-4 sm:p-6 bg-white overflow-hidden">
        <DialogHeader className="text-left space-y-1">
          <div className="flex items-center gap-2 text-teal-800">
            <Camera className="h-5 w-5 text-teal-600" />
            <DialogTitle className="text-base sm:text-lg font-bold">{title}</DialogTitle>
          </div>
          <DialogDescription className="text-xs text-slate-500">{description}</DialogDescription>
        </DialogHeader>

        <div className="relative mt-3 rounded-lg overflow-hidden bg-slate-950 aspect-[4/3] flex items-center justify-center border border-slate-300 shadow-inner">
          {/* Se houver imagem congelada/capturada */}
          {capturedDataUrl ? (
            <div className="relative w-full h-full">
              <img
                src={capturedDataUrl}
                alt="Foto capturada com marca d'água protetora"
                className="w-full h-full object-contain bg-black"
              />
              <div className="absolute bottom-2 left-2 right-2 bg-slate-900/85 backdrop-blur-sm text-white px-2.5 py-1.5 rounded text-[11px] flex items-center justify-center gap-1.5 border border-teal-500/40 shadow-sm">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-400 shrink-0" />
                <span className="truncate">
                  Foto protegida: marca d&apos;água SACCAMPEC queimada na imagem
                </span>
              </div>
            </div>
          ) : (
            <>
              {/* Vídeo ao vivo */}
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`w-full h-full object-cover ${
                  facingMode === 'user' ? 'scale-x-[-1]' : ''
                }`}
              />

              {/* Overlay de carregamento */}
              {isLoadingCamera && (
                <div className="absolute inset-0 bg-slate-900/80 flex flex-col items-center justify-center text-white gap-2 p-4 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-teal-400" />
                  <span className="text-xs font-medium">Iniciando câmera...</span>
                </div>
              )}

              {/* Overlay de erro / permissão negada */}
              {cameraError && !isLoadingCamera && (
                <div className="absolute inset-0 bg-slate-900/90 flex flex-col items-center justify-center text-white gap-3 p-6 text-center">
                  <div className="h-12 w-12 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center">
                    <VideoOff className="h-6 w-6" />
                  </div>
                  <div className="space-y-1 max-w-sm">
                    <h4 className="text-sm font-bold text-red-300">Câmera não disponível</h4>
                    <p className="text-xs text-slate-300 leading-relaxed">{cameraError}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => startCamera(facingMode)}
                    className="mt-2 text-xs bg-white/10 text-white border-white/20 hover:bg-white/20 gap-1.5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Tentar Novamente
                  </Button>
                </div>
              )}

              {/* Botão de alternar câmera se disponível */}
              {hasMultipleCameras && !cameraError && !isLoadingCamera && (
                <button
                  type="button"
                  onClick={handleToggleFacingMode}
                  title="Alternar entre câmera frontal e traseira"
                  className="absolute top-3 right-3 bg-black/60 hover:bg-black/80 text-white rounded-full p-2.5 backdrop-blur-sm transition-colors border border-white/20"
                >
                  <SwitchCamera className="h-4 w-4" />
                </button>
              )}

              {/* Linhas guia de enquadramento sutil */}
              {!cameraError && !isLoadingCamera && (
                <div className="pointer-events-none absolute inset-6 border-2 border-dashed border-white/40 rounded-lg flex items-center justify-center">
                  <span className="text-[11px] text-white/80 bg-black/40 px-2.5 py-1 rounded-full backdrop-blur-sm">
                    Enquadre a imagem aqui
                  </span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Rodapé com botões de ação */}
        <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              stopStream()
              onOpenChange(false)
            }}
            className="w-full sm:w-auto text-xs order-3 sm:order-1"
          >
            Cancelar
          </Button>

          <div className="flex w-full sm:w-auto items-center gap-2 order-1 sm:order-2">
            {capturedDataUrl ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleRetake}
                  className="flex-1 sm:flex-initial text-xs gap-1.5 border-slate-300 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-600" />
                  Tirar Novamente
                </Button>
                <Button
                  type="button"
                  onClick={handleConfirm}
                  className="flex-1 sm:flex-initial bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold text-xs gap-1.5 shadow"
                >
                  <Check className="h-4 w-4" />
                  Confirmar Foto
                </Button>
              </>
            ) : (
              <Button
                type="button"
                onClick={handleCapture}
                disabled={isLoadingCamera || !!cameraError}
                className="w-full sm:w-auto bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs gap-2 px-6 shadow"
              >
                <Camera className="h-4 w-4" />
                Capturar Foto
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
