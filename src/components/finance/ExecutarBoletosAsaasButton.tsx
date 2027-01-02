import { useState } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { executarBoletoMensalAsaas, type AsaasBoletoMensalResumo } from '@/services/payments'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'

interface ExecutarBoletosAsaasButtonProps {
  /** Chamado após a execução concluir com sucesso, para recarregar a lista da tela. */
  onCompleted?: () => void
}

/**
 * Botão "Executar boletos no Asaas" — visível somente para admin.
 * Dispara o gerador manual de boletos mensais (rota POST /backend/v1/asaas/boleto-mensal,
 * admin-only e idempotente) e mostra o resumo retornado (esperados, criados, vinculados,
 * cancelados, falhas, total final e faltantes) num modal. Nada mais é alterado na tela.
 */
export function ExecutarBoletosAsaasButton({ onCompleted }: ExecutarBoletosAsaasButtonProps) {
  const { perfil } = useAuth()
  const isAdmin = perfil === 'admin'

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [executando, setExecutando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [resumo, setResumo] = useState<AsaasBoletoMensalResumo | null>(null)
  const [resumoOpen, setResumoOpen] = useState(false)

  if (!isAdmin) return null

  const executar = async () => {
    setConfirmOpen(false)
    setErro(null)
    setResumo(null)
    setExecutando(true)
    try {
      const r = await executarBoletoMensalAsaas()
      setResumo(r)
      setResumoOpen(true)
      if (onCompleted) onCompleted()
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao executar boletos no Asaas.')
      setResumoOpen(true)
    } finally {
      setExecutando(false)
    }
  }

  const temFaltantes = !!resumo?.faltantes && resumo.faltantes.length > 0

  return (
    <>
      <Button
        type="button"
        onClick={() => setConfirmOpen(true)}
        disabled={executando}
        aria-disabled={executando}
        className="bg-[#2E9E6B] hover:bg-[#25855a] text-white focus-visible:ring-[#2E9E6B]"
      >
        {executando ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
            Executando...
          </>
        ) : (
          <>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
            Gerar Boletos Mensal manualmente com envio ao Asaas
          </>
        )}
      </Button>

      <p role="status" className="sr-only">
        {executando ? 'Executando geração de boletos no Asaas...' : ''}
      </p>

      {/* Confirmação antes de rodar */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Gerar Boletos Mensal manualmente com envio ao Asaas</AlertDialogTitle>
            <AlertDialogDescription>
              "Gerar Boletos Mensal manualmente com envio ao Asaas" dispara a geração dos boletos
              mensais no Asaas para a competência corrente. A operação é idempotente (boleto já
              vinculado não é recriado), mas pode demorar alguns minutos. Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={executando}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void executar()
              }}
              disabled={executando}
            >
              Confirmar execução
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Resumo do run */}
      <Dialog open={resumoOpen} onOpenChange={setResumoOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Resumo da execução — boletos Asaas</DialogTitle>
            <DialogDescription>
              {resumo?.competencia
                ? `Competência ${resumo.competencia} (vencimento dia 10).`
                : 'Resultado da geração manual de boletos mensais.'}
            </DialogDescription>
          </DialogHeader>

          {resumo && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {[
                { label: 'Esperados', valor: resumo.total_esperado ?? resumo.total_alvo },
                { label: 'Criados', valor: resumo.criados },
                { label: 'Vinculados', valor: resumo.vinculados },
                { label: 'Cancelados', valor: resumo.cancelados_duplicado },
                { label: 'Falhas', valor: (resumo.erros ?? 0) + (resumo.save_falhou ?? 0) },
                { label: 'Total final', valor: resumo.total_final, destaque: true },
              ].map((c) => (
                <div key={c.label} className="rounded-md border p-3">
                  <p className="text-xs text-muted-foreground">{c.label}</p>
                  <p className={cn('text-2xl font-semibold', c.destaque && 'text-[#2E9E6B]')}>
                    {c.valor ?? '—'}
                  </p>
                </div>
              ))}
            </div>
          )}

          {temFaltantes && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                <p className="text-sm font-medium text-amber-800">
                  Faltam {resumo.faltam ?? resumo.faltantes.length} boleto(s) para atingir o
                  esperado
                </p>
              </div>
              <ScrollArea className="mt-2 max-h-40">
                <ul role="list" className="list-inside list-disc space-y-1 text-sm text-amber-800">
                  {resumo.faltantes.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          )}

          {resumo?.erros_detalhe && resumo.erros_detalhe.length > 0 && (
            <div className="rounded-md border border-red-300 bg-red-50 p-3">
              <p className="text-sm font-medium text-red-800">
                Detalhes das falhas ({resumo.erros_detalhe.length})
              </p>
              <ScrollArea className="mt-2 max-h-40">
                <ul role="list" className="list-inside list-disc space-y-1 text-sm text-red-800">
                  {resumo.erros_detalhe.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </ScrollArea>
            </div>
          )}

          {erro && (
            <div
              role="alert"
              className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-800"
            >
              {erro}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setResumoOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
