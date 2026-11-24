import { useCallback, useEffect, useMemo, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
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
import { useToast } from '@/hooks/use-toast'
import { CalendarDays, Clock, Mail, Phone, RefreshCw, UserCheck, UserX } from 'lucide-react'
import { formatCpf, normalizeCpf } from '@/lib/cpf'
import { PILATES_DIAS, SLOT_BY_ID, type PilatesEspera } from '@/services/pilates'
import {
  contatoPorCpf,
  listEspera,
  removerDaEspera,
  promoverDaEspera,
} from '@/services/pilatesService'

interface LinhaEspera {
  espera: PilatesEspera
  contato?: { telefone: string; email: string }
}

const ORDEM_DIA = [1, 2, 3, 4, 5]

function diaLabel(dia: number): string {
  return PILATES_DIAS.find((d) => d.valor === dia)?.label ?? `Dia ${dia}`
}

function slotTexto(slot: string): string {
  const s = SLOT_BY_ID[slot]
  return s ? `${s.inicio} às ${s.fim}` : slot
}

/** Aba "Lista de Espera" — pretendentes aguardando vaga (somente leitura + ações). */
export default function PilatesEsperaTab({
  podeMarcar,
  recarregarPai,
}: {
  podeMarcar: boolean
  recarregarPai: () => Promise<void> | void
}) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [linhas, setLinhas] = useState<LinhaEspera[]>([])
  const [busyId, setBusyId] = useState<string | null>(null)
  const [alvoAcao, setAlvoAcao] = useState<{
    linha: LinhaEspera
    tipo: 'promover' | 'desistir'
  } | null>(null)

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const lista = await listEspera()
      const contatos = await contatoPorCpf(lista.map((e) => e.member_cpf))
      setLinhas(
        lista.map((e) => ({
          espera: e,
          contato: contatos[normalizeCpf(e.member_cpf)],
        })),
      )
    } catch (err) {
      console.warn('[pilates] Erro ao carregar lista de espera:', err)
      setLinhas([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    carregar()
  }, [carregar])

  const ordenadas = useMemo(
    () =>
      [...linhas].sort(
        (a, b) =>
          ORDEM_DIA.indexOf(a.espera.dia_semana) - ORDEM_DIA.indexOf(b.espera.dia_semana) ||
          (SLOT_BY_ID[a.espera.slot]?.inicio ?? a.espera.slot).localeCompare(
            SLOT_BY_ID[b.espera.slot]?.inicio ?? b.espera.slot,
          ),
      ),
    [linhas],
  )

  const confirmar = async () => {
    if (!alvoAcao) return
    const { linha, tipo } = alvoAcao
    setBusyId(linha.espera.id)
    setAlvoAcao(null)
    try {
      if (tipo === 'desistir') {
        await removerDaEspera(linha.espera.id)
        toast({
          title: 'Desistência registrada',
          description: `${linha.espera.member_nome} saiu da fila de espera.`,
        })
      } else {
        const cap = SLOT_BY_ID[linha.espera.slot]?.capacidade ?? 0
        const res = await pb.collection('pilates_matriculas').getList(1, 0, {
          filter: `dia_semana = ${linha.espera.dia_semana} && slot = '${linha.espera.slot}' && status = 'ativo'`,
          requestKey: null,
        })
        const prom = await promoverDaEspera(linha.espera, res.totalItems, cap)
        toast(
          prom
            ? {
                title: 'Sócio promovido',
                description: `${linha.espera.member_nome} foi matriculado no horário.`,
              }
            : {
                title: 'Turma cheia',
                description: 'Não há vaga para promover agora.',
                variant: 'destructive',
              },
        )
        if (prom) await recarregarPai()
      }
      await carregar()
    } catch (err) {
      console.warn('[pilates] Erro na ação da lista de espera:', err)
      toast({
        title: 'Erro',
        description: 'Não foi possível concluir a ação.',
        variant: 'destructive',
      })
    } finally {
      setBusyId(null)
    }
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-slate-400">
          Carregando lista de espera…
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          <CalendarDays className="h-4 w-4 text-slate-500" /> Lista de espera — pretendentes
          aguardando vaga
          <Badge variant="secondary">{ordenadas.length}</Badge>
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={carregar}
            disabled={loading}
          >
            <RefreshCw className="mr-1 h-3 w-3" /> Atualizar
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {ordenadas.length === 0 ? (
          <p className="text-sm text-slate-400">Nenhum pretendente aguardando vaga.</p>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>CPF</TableHead>
                  <TableHead>Dia da semana</TableHead>
                  <TableHead>Horário de preferência</TableHead>
                  <TableHead>Contato (sócio)</TableHead>
                  {podeMarcar && <TableHead className="text-right">Ações</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {ordenadas.map((l) => (
                  <TableRow key={l.espera.id}>
                    <TableCell className="font-medium text-slate-800">
                      {l.espera.member_nome}
                    </TableCell>
                    <TableCell className="text-slate-600">
                      {formatCpf(l.espera.member_cpf) || '—'}
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1 text-slate-700">
                        <CalendarDays className="h-3.5 w-3.5 text-slate-400" />
                        {diaLabel(l.espera.dia_semana)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1 text-slate-700">
                        <Clock className="h-3.5 w-3.5 text-slate-400" />
                        {slotTexto(l.espera.slot)}
                      </span>
                    </TableCell>
                    <TableCell>
                      {l.contato ? (
                        <div className="flex flex-col text-xs text-slate-600">
                          <span className="inline-flex items-center gap-1">
                            <Phone className="h-3 w-3 text-slate-400" />
                            {l.contato.telefone || '—'}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Mail className="h-3 w-3 text-slate-400" />
                            {l.contato.email || '—'}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Não associado</span>
                      )}
                    </TableCell>
                    {podeMarcar && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === l.espera.id}
                            onClick={() => setAlvoAcao({ linha: l, tipo: 'promover' })}
                          >
                            <UserCheck className="mr-1 h-3.5 w-3.5" /> Promover
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-rose-600"
                            disabled={busyId === l.espera.id}
                            onClick={() => setAlvoAcao({ linha: l, tipo: 'desistir' })}
                          >
                            <UserX className="mr-1 h-3.5 w-3.5" /> Desistência
                          </Button>
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <AlertDialog
        open={Boolean(alvoAcao)}
        onOpenChange={(open) => {
          if (!open) setAlvoAcao(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {alvoAcao?.tipo === 'promover' ? 'Promover sócio?' : 'Registrar desistência?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {alvoAcao?.tipo === 'promover' ? (
                <>
                  {alvoAcao.linha.espera.member_nome} será matriculado no dia{' '}
                  {diaLabel(alvoAcao.linha.espera.dia_semana)} às{' '}
                  {slotTexto(alvoAcao.linha.espera.slot)}. A linha sai da fila de espera.
                </>
              ) : (
                <>
                  {alvoAcao?.linha.espera.member_nome} sairá da fila de espera com status
                  &quot;desistente&quot;. Esta ação não pode ser desfeita.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className={alvoAcao?.tipo === 'desistir' ? 'bg-rose-600 hover:bg-rose-700' : ''}
              onClick={confirmar}
            >
              {alvoAcao?.tipo === 'promover' ? 'Promover' : 'Confirmar desistência'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
