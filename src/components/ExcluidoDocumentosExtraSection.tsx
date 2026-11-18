import { useMemo } from 'react'
import { Excluido } from '@/types/association'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Download, FileImage, FileText } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { toPublicBackendUrl } from '@/lib/publicUrls'

interface ExcluidoDocumentosExtraSectionProps {
  excluido: Excluido
}

interface DocExtraItem {
  filename: string
  url: string
  isPdf: boolean
}

/**
 * Seção "Documentos Extra" da ficha do excluído (v0.0.329): lista os arquivos
 * digitalizados arquivados na própria ficha (campo file lista documento_extra,
 * migration 0166) pela importação em lote da tela /documentos. Só renderiza
 * quando há arquivos.
 */
export function ExcluidoDocumentosExtraSection({ excluido }: ExcluidoDocumentosExtraSectionProps) {
  const arquivos: DocExtraItem[] = useMemo(() => {
    if (!excluido.documento_extra || excluido.documento_extra.length === 0) return []
    return excluido.documento_extra.map((filename) => ({
      filename,
      url: toPublicBackendUrl(
        pb.files.getURL(excluido as unknown as Record<string, unknown>, filename, {
          download: true,
        }),
      ),
      isPdf: filename.toLowerCase().endsWith('.pdf'),
    }))
  }, [excluido])

  const dataRegistro = excluido.documento_extra_data
    ? new Date(excluido.documento_extra_data).toLocaleString('pt-BR')
    : null

  if (arquivos.length === 0) return null

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-base font-semibold flex items-center gap-2">
          <FileText className="h-4 w-4 text-teal-700" />
          Documentos Extra
        </CardTitle>
        <Badge variant="secondary" className="bg-teal-100 text-teal-800 border-teal-200">
          {arquivos.length} arquivo(s)
        </Badge>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-3">
          <div>
            <span className="text-xs text-muted-foreground uppercase">Descrição</span>
            <p className="font-medium text-xs">{excluido.documento_extra_descricao || '—'}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Arquivado em</span>
            <p className="font-medium text-xs">{dataRegistro || '—'}</p>
          </div>
          <div>
            <span className="text-xs text-muted-foreground uppercase">Registrado por</span>
            <p className="font-medium text-xs">{excluido.documento_extra_registrado_por || '—'}</p>
          </div>
        </div>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {arquivos.map((arq) => (
            <div
              key={arq.filename}
              className="flex items-center justify-between gap-3 px-3 py-2 hover:bg-slate-50"
            >
              <div className="flex min-w-0 items-center gap-2">
                {arq.isPdf ? (
                  <FileText className="h-4 w-4 shrink-0 text-red-600" />
                ) : (
                  <FileImage className="h-4 w-4 shrink-0 text-blue-600" />
                )}
                <span className="truncate text-xs font-medium text-slate-800" title={arq.filename}>
                  {arq.filename}
                </span>
              </div>
              <a href={arq.url} target="_blank" rel="noreferrer" className="shrink-0">
                <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
                  <Download className="h-3.5 w-3.5" />
                  Baixar
                </Button>
              </a>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
