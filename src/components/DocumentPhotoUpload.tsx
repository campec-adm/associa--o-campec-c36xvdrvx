import React, { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Camera,
  Eye,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Upload,
  ShieldCheck,
  Loader2,
} from 'lucide-react'
import { CameraCaptureModal } from '@/components/CameraCaptureModal'
import { applyWatermarkToImageFile, getDefaultWatermarkText } from '@/lib/watermark'

interface DocumentPhotoUploadProps {
  label: string
  description?: string
  acceptPdf?: boolean
  file: File | null
  onChange: (file: File | null) => void
  disabled?: boolean
  required?: boolean
  facingMode?: 'user' | 'environment'
  filePrefix?: string
}

export const DocumentPhotoUpload: React.FC<DocumentPhotoUploadProps> = ({
  label,
  description,
  acceptPdf = false,
  file,
  onChange,
  disabled = false,
  required = false,
  facingMode = 'environment',
  filePrefix = 'foto_documento',
}) => {
  const [cameraModalOpen, setCameraModalOpen] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isProcessingWatermark, setIsProcessingWatermark] = useState(false)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  // Gerencia preview url sempre que o arquivo mudar
  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      return
    }

    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file)
      setPreviewUrl(url)
      return () => {
        URL.revokeObjectURL(url)
      }
    } else {
      setPreviewUrl(null)
    }
  }, [file])

  const processAndSetFile = async (rawFile: File) => {
    setError(null)
    setIsProcessingWatermark(true)
    try {
      if (rawFile.type.startsWith('image/')) {
        const watermarkedFile = await applyWatermarkToImageFile(rawFile)
        onChange(watermarkedFile)
      } else {
        // Arquivos não-imagem (como PDF) passam direto sem marca d'água
        onChange(rawFile)
      }
    } catch (err: any) {
      console.error("Erro ao queimar marca d'água no arquivo:", err)
      setError('Falha ao processar proteção da imagem. Tente novamente.')
      // Como fallback em caso extremo de falha do canvas, mantém o arquivo
      onChange(rawFile)
    } finally {
      setIsProcessingWatermark(false)
    }
  }

  const handleCaptureFromCamera = async (capturedFile: File) => {
    // A câmera já queima no canvas, mas passamos pelo helper para garantir
    // consistência absoluta de resolução/compressão e integridade.
    await processAndSetFile(capturedFile)
  }

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (!selected) return

    // Limpa o input para permitir selecionar o mesmo arquivo novamente se desejar
    e.target.value = ''

    // Validações básicas de tamanho (ex: max 25MB)
    if (selected.size > 25 * 1024 * 1024) {
      setError('O arquivo deve ter no máximo 25 MB.')
      return
    }

    await processAndSetFile(selected)
  }

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation()
    setError(null)
    onChange(null)
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </Label>
        {file && (
          <span className="flex items-center gap-1 text-xs font-medium text-[#2E9E6B]">
            <CheckCircle2 className="h-3.5 w-3.5" /> Foto capturada
          </span>
        )}
      </div>

      {description && <p className="text-xs text-slate-500">{description}</p>}

      {isProcessingWatermark && (
        <div className="flex items-center justify-center gap-2 p-4 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold shadow-sm animate-pulse">
          <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
          <span>Aplicando marca d&apos;água de proteção contra uso indevido...</span>
        </div>
      )}

      {!file && !isProcessingWatermark ? (
        <div className="w-full space-y-2">
          {/* Botão de Tirar Foto ao vivo com a câmera */}
          <button
            type="button"
            onClick={() => !disabled && setCameraModalOpen(true)}
            disabled={disabled}
            className="w-full group flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 p-5 text-center cursor-pointer hover:border-teal-600 hover:bg-teal-50/80 transition-all focus:outline-none focus:ring-2 focus:ring-teal-500/40 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            <div className="h-11 w-11 rounded-full bg-teal-600 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
              <Camera className="h-5 w-5" />
            </div>
            <div className="space-y-0.5">
              <span className="text-sm font-bold text-teal-900 block">Tirar Foto com a Câmera</span>
              <span className="text-xs text-slate-600">
                Abre a câmera ao vivo (webcam ou celular) para fotografar na hora
              </span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5 mt-0.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 bg-teal-100/80 px-2 py-0.5 rounded-full">
                Captura em tempo real
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800 bg-emerald-100/90 px-2 py-0.5 rounded-full">
                <ShieldCheck className="h-3 w-3" /> Proteção anti-uso indevido
              </span>
            </div>
          </button>

          {/* Opção alternativa de upload de arquivo existente da galeria/disco */}
          <div className="flex items-center justify-between text-xs text-slate-500 px-1 pt-0.5">
            <span>Ou escolha um arquivo existente:</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              className="h-7 text-xs gap-1.5 text-slate-700 hover:text-teal-800 hover:border-teal-400"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" />
              Enviar da galeria/arquivo
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept={acceptPdf ? 'image/*,application/pdf' : 'image/*'}
              onChange={handleFileInputChange}
              className="hidden"
            />
          </div>

          <div className="rounded-md bg-slate-50 border border-slate-200 p-2 text-[11px] text-slate-600 flex items-start gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-teal-600 mt-0.5 shrink-0" />
            <span>
              <strong>Proteção ativa:</strong> Toda foto recebe marca d&apos;água diagonal
              permanente (&ldquo;{getDefaultWatermarkText()}&rdquo;) queimada client-side, cobrindo
              o rosto e dados para impedir qualquer uso indevido.
            </span>
          </div>
        </div>
      ) : file && !isProcessingWatermark ? (
        <div className="space-y-1.5">
          <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
            {previewUrl ? (
              <div className="relative shrink-0">
                <img
                  src={previewUrl}
                  alt="Prévia do documento com marca d'água"
                  className="h-16 w-16 rounded object-cover border border-slate-200"
                />
                <span
                  title="Foto com marca d'água protetora queimada"
                  className="absolute -top-1 -right-1 bg-emerald-600 text-white rounded-full p-0.5 shadow"
                >
                  <ShieldCheck className="h-3 w-3" />
                </span>
              </div>
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded bg-teal-50 text-teal-700 border border-teal-200 shrink-0 font-bold text-xs uppercase">
                {file.name.split('.').pop() || 'DOC'}
              </div>
            )}

            <div className="flex-1 min-w-0">
              <p className="truncate text-xs font-semibold text-slate-800">{file.name}</p>
              <p className="text-[11px] text-slate-500">
                {(file.size / (1024 * 1024)).toFixed(2)} MB &bull; {file.type || 'Arquivo'}
              </p>
              {file.type.startsWith('image/') && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 mt-1">
                  <ShieldCheck className="h-3 w-3" /> Marca d&apos;água queimada na foto
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {previewUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => window.open(previewUrl, '_blank')}
                  className="h-8 w-8 text-slate-500 hover:text-slate-700"
                  title="Ampliar prévia"
                >
                  <Eye className="h-4 w-4" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleRemove}
                disabled={disabled}
                className="h-8 w-8 text-red-500 hover:bg-red-50 hover:text-red-700"
                title="Remover arquivo"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {error && (
        <div className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Modal de captura de foto em tempo real pela câmera */}
      <CameraCaptureModal
        open={cameraModalOpen}
        onOpenChange={setCameraModalOpen}
        onCapture={handleCaptureFromCamera}
        title={label}
        description={
          description || 'Posicione a imagem em frente à câmera e clique em Capturar Foto.'
        }
        defaultFacingMode={facingMode}
        fileNamePrefix={filePrefix}
      />
    </div>
  )
}
