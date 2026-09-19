import React, { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { UploadCloud, Camera, Eye, Trash2, CheckCircle2, AlertCircle } from 'lucide-react'

interface DocumentPhotoUploadProps {
  label: string
  description?: string
  acceptPdf?: boolean
  file: File | null
  onChange: (file: File | null) => void
  disabled?: boolean
  required?: boolean
}

export const DocumentPhotoUpload: React.FC<DocumentPhotoUploadProps> = ({
  label,
  description,
  acceptPdf = false,
  file,
  onChange,
  disabled = false,
  required = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const allowedTypes = acceptPdf
    ? ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    : ['image/jpeg', 'image/png', 'image/webp']

  const handleFileChange = (newFile: File | null) => {
    setError(null)
    if (!newFile) {
      setPreviewUrl(null)
      onChange(null)
      return
    }

    // Validação de tipo
    if (!allowedTypes.includes(newFile.type)) {
      setError(
        acceptPdf
          ? 'Formato inválido. Aceito: JPG, PNG, WEBP ou PDF.'
          : 'Formato inválido. Aceito somente fotos (JPG, PNG, WEBP).',
      )
      return
    }

    // Validação de tamanho (máximo 10 MB)
    const maxSizeBytes = 10 * 1024 * 1024
    if (newFile.size > maxSizeBytes) {
      setError('Arquivo muito pesado. O limite máximo é de 10 MB.')
      return
    }

    onChange(newFile)

    if (newFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(newFile)
      setPreviewUrl(url)
    } else {
      setPreviewUrl(null)
    }
  }

  const handleRemove = (e: React.MouseEvent) => {
    e.stopPropagation()
    setError(null)
    setPreviewUrl(null)
    onChange(null)
    if (inputRef.current) inputRef.current.value = ''
    if (cameraInputRef.current) cameraInputRef.current.value = ''
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-semibold text-slate-700">
          {label} {required && <span className="text-red-500">*</span>}
        </Label>
        {file && (
          <span className="flex items-center gap-1 text-xs font-medium text-[#2E9E6B]">
            <CheckCircle2 className="h-3.5 w-3.5" /> Arquivo anexado
          </span>
        )}
      </div>

      {description && <p className="text-xs text-slate-500">{description}</p>}

      {/* Hidden file inputs */}
      <input
        ref={inputRef}
        type="file"
        accept={allowedTypes.join(',')}
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] || null
          handleFileChange(f)
        }}
        disabled={disabled}
      />

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] || null
          handleFileChange(f)
        }}
        disabled={disabled}
      />

      {!file ? (
        <div className="flex flex-col sm:flex-row gap-2">
          {/* Card para upload de arquivo / galeria */}
          <div
            onClick={() => !disabled && inputRef.current?.click()}
            className="flex-1 flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 bg-slate-50/50 p-4 text-center cursor-pointer hover:border-teal-500 hover:bg-teal-50/20 transition-all"
          >
            <UploadCloud className="h-6 w-6 text-slate-400" />
            <div className="text-xs">
              <span className="font-semibold text-teal-700">Escolher arquivo</span> da galeria ou
              computador
            </div>
            <span className="text-[10px] text-slate-400">
              {acceptPdf ? 'JPG, PNG ou PDF (máx. 10MB)' : 'JPG, PNG ou WEBP (máx. 10MB)'}
            </span>
          </div>

          {/* Botão de câmera direta (útil no smartphone) */}
          <button
            type="button"
            onClick={() => !disabled && cameraInputRef.current?.click()}
            className="flex sm:w-36 flex-col items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white p-4 text-center hover:bg-slate-50 hover:border-teal-400 transition-colors"
          >
            <Camera className="h-6 w-6 text-teal-600" />
            <span className="text-xs font-medium text-slate-700">Tirar foto</span>
            <span className="text-[10px] text-slate-400">Abrir câmera</span>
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
    </div>
  )
}
