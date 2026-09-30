import React, { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Camera, Eye, Trash2, CheckCircle2, AlertCircle } from 'lucide-react'
import { CameraCaptureModal } from '@/components/CameraCaptureModal'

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

  const handleCaptureFromCamera = (capturedFile: File) => {
    setError(null)
    onChange(capturedFile)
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

      {!file ? (
        <div className="w-full">
          {/* Botão exclusivo de Tirar Foto ao vivo com a câmera */}
          <button
            type="button"
            onClick={() => !disabled && setCameraModalOpen(true)}
            disabled={disabled}
            className="w-full group flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-teal-300 bg-teal-50/40 p-6 text-center cursor-pointer hover:border-teal-600 hover:bg-teal-50/80 transition-all focus:outline-none focus:ring-2 focus:ring-teal-500/40 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
          >
            <div className="h-12 w-12 rounded-full bg-teal-600 text-white flex items-center justify-center shadow-md group-hover:scale-105 transition-transform">
              <Camera className="h-6 w-6" />
            </div>
            <div className="space-y-0.5">
              <span className="text-sm font-bold text-teal-900 block">Tirar Foto com a Câmera</span>
              <span className="text-xs text-slate-600">
                Abre a câmera ao vivo (webcam ou celular) para fotografar na hora
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 bg-teal-100/80 px-2.5 py-0.5 rounded-full">
              Captura em tempo real &bull; Sem buscar arquivos
            </span>
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt="Prévia do documento"
              className="h-14 w-14 rounded object-cover border border-slate-200 shrink-0"
            />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded bg-teal-50 text-teal-700 border border-teal-200 shrink-0 font-bold text-xs uppercase">
              {file.name.split('.').pop() || 'DOC'}
            </div>
          )}

          <div className="flex-1 min-w-0">
            <p className="truncate text-xs font-semibold text-slate-800">{file.name}</p>
            <p className="text-[11px] text-slate-500">
              {(file.size / (1024 * 1024)).toFixed(2)} MB &bull; {file.type || 'Arquivo'}
            </p>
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
      )}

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
