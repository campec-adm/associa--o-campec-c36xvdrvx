import React, { useEffect, useState, useCallback } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Camera,
  Eye,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  VideoOff,
  Sparkles,
  ExternalLink,
} from 'lucide-react'
import { CameraCaptureModal } from '@/components/CameraCaptureModal'
import { getBenefitWatermarkText } from '@/lib/watermark'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

export interface BenefitDocumentPhotoCaptureProps {
  label: string
  description?: string
  file: File | null
  onChange: (file: File | null) => void
  disabled?: boolean
  required?: boolean
  filePrefix?: string
  hasErrorHighlight?: boolean
}

export const BenefitDocumentPhotoCapture: React.FC<BenefitDocumentPhotoCaptureProps> = ({
  label,
  description,
  file,
  onChange,
  disabled = false,
  required = true,
  filePrefix = 'doc_beneficio',
  hasErrorHighlight = false,
}) => {
  const [cameraModalOpen, setCameraModalOpen] = useState(false)
  const [previewModalOpen, setPreviewModalOpen] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [hasCameraSupport, setHasCameraSupport] = useState<boolean | null>(null)
  const [showNoCameraWarning, setShowNoCameraWarning] = useState(false)

  // Texto oficial da marca d'água exigido para o Requerimento de Benefícios
  const watermarkText = getBenefitWatermarkText()

  // Testa suporte da API de câmera no navegador/dispositivo
  const checkCameraSupport = useCallback(async (): Promise<boolean> => {
    // Não bloqueamos a abertura do modal preventivamente com base em enumerateDevices vazio
    // porque navegadores protegem labels e tipos antes da primeira permissão ou em iframes.
    // Deixamos o CameraCaptureModal abrir e tentar getUserMedia diretamente com diagnóstico rico.
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      // Se a API getUserMedia não existir de todo (ex: navegador muito antigo ou sem HTTPS),
      // sinaliza para aviso, mas ainda permite que o modal tente reportar o erro específico
      setHasCameraSupport(false)
      return false
    }

    setHasCameraSupport(true)
    return true
  }, [])

  useEffect(() => {
    checkCameraSupport()
  }, [checkCameraSupport])

  // Mantém a URL de pré-visualização da imagem atual
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      return
    }

    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [file])

  const handleOpenCapture = async () => {
    if (disabled) return
    // Abre diretamente o modal de captura para que o getUserMedia rode
    // e o usuário receba o diagnóstico real (permissão, iframe, câmera ocupada, etc.)
    setCameraModalOpen(true)
  }

  const handleOpenInNewTab = () => {
    try {
      window.open(window.location.href, '_blank', 'noopener,noreferrer')
    } catch (err) {
      console.error(err)
    }
  }

  const handleCapture = (capturedFile: File) => {
    onChange(capturedFile)
  }

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation()
    onChange(null)
  }

  return (
    <div
      className={`rounded-xl border p-3.5 transition-all bg-white space-y-3 ${
        file
          ? 'border-emerald-300 bg-emerald-50/20 shadow-sm'
          : hasErrorHighlight
            ? 'border-rose-400 bg-rose-50/40 shadow-sm ring-1 ring-rose-300'
            : 'border-slate-200 hover:border-teal-300 shadow-sm'
      }`}
    >
      {/* Cabeçalho do campo */}
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-bold text-slate-900">{label}</span>
            {required && (
              <Badge
                variant="outline"
                className={`text-[9px] px-1.5 py-0 font-semibold tracking-wide uppercase ${
                  file
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-rose-300 bg-rose-50 text-rose-700'
                }`}
              >
                Obrigatório
              </Badge>
            )}
          </div>
          {description && <p className="text-[11px] text-slate-500 leading-snug">{description}</p>}
        </div>

        {file ? (
          <Badge className="bg-emerald-600 text-white hover:bg-emerald-700 text-[10px] shrink-0 gap-1 font-semibold">
            <CheckCircle2 className="h-3 w-3" /> Anexado
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className="border-slate-300 text-slate-500 bg-slate-50 text-[10px] shrink-0"
          >
            Pendente
          </Badge>
        )}
      </div>

      {/* Caso NÃO tenha foto anexada: Botão EXCLUSIVO de Tirar Foto com a Câmera */}
      {!file ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={handleOpenCapture}
            disabled={disabled}
            className={`w-full group flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-4 text-center cursor-pointer transition-all focus:outline-none focus:ring-2 focus:ring-teal-500/40 disabled:opacity-50 disabled:cursor-not-allowed ${
              hasErrorHighlight
                ? 'border-rose-400 bg-rose-50/60 hover:bg-rose-100/60 hover:border-rose-500 text-rose-900'
                : 'border-teal-300 bg-teal-50/50 hover:bg-teal-100/50 hover:border-teal-600 text-teal-950'
            }`}
          >
            <div className="h-10 w-10 rounded-full bg-teal-800 text-white flex items-center justify-center shadow group-hover:scale-105 transition-transform">
              <Camera className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <span className="text-xs font-bold block">Tirar Foto do Documento</span>
              <span className="text-[11px] text-slate-600 block">
                Captura direta pela câmera do celular ou webcam com pré-visualização
              </span>
            </div>
            <div className="flex items-center gap-1.5 pt-0.5">
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-teal-800 bg-teal-100/80 px-2 py-0.5 rounded-full">
                <Camera className="h-3 w-3" /> Somente Foto
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-full">
                <ShieldCheck className="h-3 w-3" /> Marca d&apos;água SACCAMPEC
              </span>
            </div>
          </button>

          {/* Aviso contextual se houver destaque de erro */}
          {hasErrorHighlight && (
            <p className="text-[11px] text-rose-600 font-medium flex items-center gap-1">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              Documento obrigatório pendente. Tire a foto para liberar o envio.
            </p>
          )}

          {/* Aviso se o dispositivo não possui câmera ou suporte */}
          {hasCameraSupport === false && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
              <VideoOff className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <span className="font-bold block">Acesso direto à câmera restrito</span>
                <p className="text-amber-800 leading-snug">
                  Se estiver usando a visualização embutida ou conexão sem HTTPS, abra o sistema em
                  uma nova aba do navegador para autorizar a câmera. O documento deve ser
                  fotografado pela câmera para cumprir o regulamento de segurança.
                </p>
                <button
                  type="button"
                  onClick={handleOpenInNewTab}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-800 hover:text-teal-900 underline mt-0.5"
                >
                  <ExternalLink className="h-3 w-3" />
                  Abrir sistema em nova aba
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Caso TENHA foto anexada: Card com preview em miniatura, dados do arquivo e ações */
        <div className="space-y-2">
          <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-white p-2.5 shadow-sm">
            {previewUrl && (
              <div
                onClick={() => setPreviewModalOpen(true)}
                className="relative shrink-0 cursor-pointer group"
                title="Clique para ampliar a foto capturada"
              >
                <img
                  src={previewUrl}
                  alt={label}
                  className="h-14 w-14 rounded-md object-cover border border-emerald-200 group-hover:opacity-90 transition-opacity"
                />
                <span
                  title="Marca d'água oficial SACCAMPEC gravada"
                  className="absolute -top-1 -right-1 bg-emerald-600 text-white rounded-full p-0.5 shadow"
                >
                  <ShieldCheck className="h-3 w-3" />
                </span>
                <div className="absolute inset-0 bg-black/20 rounded-md opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white">
                  <Eye className="h-3.5 w-3.5" />
                </div>
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-0.5">
              <p className="truncate text-xs font-bold text-slate-800">{file.name}</p>
              <p className="text-[10px] text-slate-500 font-mono">
                {(file.size / (1024 * 1024)).toFixed(2)} MB &bull; Imagem capturada
              </p>
              <div className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                <ShieldCheck className="h-3 w-3 text-emerald-600 shrink-0" />
                <span>Marca d&apos;água gravada na imagem</span>
              </div>
            </div>

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPreviewModalOpen(true)}
                className="h-8 px-2 text-xs gap-1 text-slate-700 hover:text-teal-900 border-slate-200"
                title="Pré-visualizar imagem"
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Ver</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleOpenCapture}
                disabled={disabled}
                className="h-8 px-2 text-xs gap-1 text-teal-800 hover:bg-teal-50 border-teal-200"
                title="Tirar outra foto para substituir"
              >
                <Camera className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Refazer</span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleRemove}
                disabled={disabled}
                className="h-8 w-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                title="Remover foto"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Captura em Tempo Real pela Câmera */}
      <CameraCaptureModal
        open={cameraModalOpen}
        onOpenChange={setCameraModalOpen}
        onCapture={handleCapture}
        title={label}
        description={
          description ||
          'Aponte a câmera para o documento impresso bem iluminado, enquadre e clique em Capturar Foto.'
        }
        defaultFacingMode="environment"
        fileNamePrefix={filePrefix}
        watermarkText={watermarkText}
      />

      {/* Modal de Pré-visualização Ampliada da Foto Capturada */}
      {previewUrl && (
        <Dialog open={previewModalOpen} onOpenChange={setPreviewModalOpen}>
          <DialogContent className="max-w-2xl w-full p-4 bg-slate-950 text-white border-slate-800">
            <DialogHeader className="text-left pb-2 border-b border-slate-800">
              <div className="flex items-center justify-between">
                <DialogTitle className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  {label}
                </DialogTitle>
                <Badge className="bg-emerald-600 text-white text-[10px]">
                  Marca d&apos;água ativa
                </Badge>
              </div>
            </DialogHeader>

            <div className="relative my-2 max-h-[70vh] flex items-center justify-center overflow-auto rounded bg-black/60 p-2">
              <img
                src={previewUrl}
                alt={label}
                className="max-h-[65vh] w-auto max-w-full object-contain rounded"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 text-xs border-t border-slate-800 text-slate-300">
              <span className="text-[11px] text-slate-400">
                Texto gravado: <em>&ldquo;{watermarkText}&rdquo;</em>
              </span>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPreviewModalOpen(false)
                    handleOpenCapture()
                  }}
                  className="bg-transparent border-slate-700 text-slate-200 hover:bg-slate-800 hover:text-white text-xs gap-1.5 flex-1 sm:flex-initial"
                >
                  <Camera className="h-3.5 w-3.5" />
                  Tirar Outra Foto
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPreviewModalOpen(false)}
                  className="bg-teal-700 hover:bg-teal-600 text-white text-xs font-bold px-4 flex-1 sm:flex-initial"
                >
                  Confirmar / Fechar
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Diálogo orientando quando o aparelho não possui câmera */}
      <Dialog open={showNoCameraWarning} onOpenChange={setShowNoCameraWarning}>
        <DialogContent className="max-w-md border-amber-300">
          <DialogHeader>
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 mb-2">
              <VideoOff className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center text-base font-bold text-slate-900">
              Câmera Não Disponível Neste Aparelho
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs text-slate-600 leading-relaxed">
            <p>
              Por regra estatutária e de segurança contra fraudes da <strong>SACCAMPEC</strong>,{' '}
              <strong>
                todos os documentos do Requerimento de Benefícios devem ser anexados exclusivamente
                por foto capturada em tempo real pela câmera
              </strong>
              , não sendo permitida a busca ou seleção de arquivos salvos no dispositivo.
            </p>
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-950 font-medium space-y-2">
              <p className="font-bold text-amber-900">Como proceder:</p>
              <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-900">
                <li>
                  Se estiver no painel de visualização embutido,{' '}
                  <strong>abra o sistema direto na aba do navegador</strong> fora do painel
                  embutido.
                </li>
                <li>
                  Acesse esta mesma página (<strong>Área do Associado</strong>) através de um{' '}
                  <strong>smartphone</strong> com câmera ou computador com <strong>webcam</strong>.
                </li>
                <li>
                  Tenha os documentos físicos impressos em mãos para fotografá-los diretamente pela
                  tela do formulário.
                </li>
                <li>
                  A marca d&apos;água oficial da associação será aplicada automaticamente no momento
                  da foto.
                </li>
              </ul>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-slate-100">
            <Button
              type="button"
              onClick={handleOpenInNewTab}
              className="w-full sm:w-auto text-xs bg-[#2E9E6B] hover:bg-emerald-600 text-white font-bold gap-1.5"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir em Nova Aba
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowNoCameraWarning(false)}
              className="w-full sm:w-auto text-xs"
            >
              Entendido
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
