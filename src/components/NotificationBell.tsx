import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Bell,
  ClipboardCheck,
  Gift,
  CheckCircle2,
  ChevronRight,
  RefreshCw,
  Clock,
  DollarSign,
  Sparkles,
  Check,
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useNotifications } from '@/hooks/use-notifications'
import { PendingItem, markSystemNotificationAsRead } from '@/services/notifications'
import { parseImpressaoDados } from '@/services/impressaoArquivo'
import { ImpressaoArquivoAcao } from '@/components/ImpressaoArquivoAcao'
import { cn } from '@/lib/utils'

interface NotificationBellProps {
  userRole?: string
  userCpf?: string
  className?: string
}

export function NotificationBell({
  userRole = '',
  userCpf = '',
  className,
}: NotificationBellProps) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  // O sino é ativo para os perfis autorizados (admin, diretoria/analista, atendente)
  const isAuthorized = ['admin', 'analista', 'atendente'].includes(userRole)
  const { total, adhesions, benefits, payments, triagens, systems, items, loading, refetch } =
    useNotifications({
      enabled: isAuthorized,
      userCpf,
      userPerfil: userRole,
      pollingIntervalMs: 60000,
    })

  // Se o perfil não for autorizado a visualizar pendências, oculta o sino
  if (!isAuthorized) {
    return null
  }

  const hasNotifications = total > 0
  const displayBadge = total > 9 ? '9+' : total.toString()

  const handleItemClick = async (item: PendingItem) => {
    if (item.type === 'system') {
      // Leitura POR PERFIL (0.0.458): registra o perfil deste usuário em lida_por,
      // sem tocar o flag global 'lida' dos outros perfis.
      await markSystemNotificationAsRead(item.id, userRole)
      refetch()
    }
    setOpen(false)
    navigate(item.link)
  }

  const handleMarkAsReadOnly = async (e: React.MouseEvent, item: PendingItem) => {
    e.stopPropagation()
    e.preventDefault()
    if (item.type === 'system') {
      await markSystemNotificationAsRead(item.id, userRole)
      refetch()
    }
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            'relative h-9 w-9 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors',
            hasNotifications && 'text-slate-700',
            className,
          )}
          title={
            hasNotifications
              ? `${total} notificação/pendência${total > 1 ? 's' : ''} (fichas, triagens, benefícios e pagamentos)`
              : 'Nenhuma notificação no momento'
          }
          aria-label="Notificações de pendências"
        >
          <Bell className={cn('h-4 w-4', hasNotifications && 'text-slate-800')} />

          {/* Badge dinâmica com contagem real — só aparece se houver pendências (total > 0) */}
          {hasNotifications && (
            <span
              className={cn(
                'absolute -top-0.5 -right-0.5 flex items-center justify-center rounded-full font-bold text-[10px] text-white shadow-sm ring-2 ring-white animate-in zoom-in-50 duration-200',
                systems > 0 ? 'bg-[#2E9E6B]' : 'bg-[#E07B39]',
                total > 9 ? 'h-4.5 px-1 min-w-4.5' : 'h-4 w-4',
              )}
            >
              {displayBadge}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        sideOffset={8}
        className="w-80 sm:w-96 p-0 rounded-xl shadow-xl border-slate-200 bg-white overflow-hidden z-50 animate-in fade-in-50 zoom-in-95"
      >
        {/* Cabeçalho do Dropdown */}
        <div className="flex items-center justify-between px-4 py-3 bg-slate-50 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-50 text-teal-700">
              <Bell className="h-3.5 w-3.5" />
            </div>
            <div>
              <DropdownMenuLabel className="p-0 text-xs font-bold text-slate-800 leading-none">
                Pendências do Sistema
              </DropdownMenuLabel>
              <span className="text-[11px] text-slate-500 font-normal">
                {hasNotifications
                  ? `${total} item${total > 1 ? 's' : ''} aguardando ação`
                  : 'Fila de trabalho em dia'}
              </span>
            </div>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              refetch()
            }}
            disabled={loading}
            title="Atualizar pendências"
            className="h-7 w-7 text-slate-400 hover:text-slate-700 hover:bg-slate-200/50"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin text-teal-600')} />
          </Button>
        </div>

        {/* Resumo por categoria se houver pendências */}
        {hasNotifications && (
          <div
            className={cn(
              'grid gap-2 p-2.5 bg-slate-50/60 border-b border-slate-100 text-xs',
              payments > 0 ? 'grid-cols-3' : 'grid-cols-2',
            )}
          >
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate('/adesoes')
              }}
              className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200/70 hover:border-teal-400 hover:bg-teal-50/30 transition-all text-left"
            >
              <div className="flex items-center gap-1.5 overflow-hidden">
                <ClipboardCheck className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                <span className="text-[11px] font-medium text-slate-700 truncate">Adesões</span>
              </div>
              <Badge
                variant="secondary"
                className="h-5 px-1.5 text-[10px] font-bold bg-teal-50 text-teal-800 border-teal-200 shrink-0"
              >
                {adhesions}
              </Badge>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false)
                navigate('/beneficios')
              }}
              className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200/70 hover:border-purple-400 hover:bg-purple-50/30 transition-all text-left"
            >
              <div className="flex items-center gap-1.5 overflow-hidden">
                <Gift className="h-3.5 w-3.5 text-purple-600 shrink-0" />
                <span className="text-[11px] font-medium text-slate-700 truncate">Benefícios</span>
              </div>
              <Badge
                variant="secondary"
                className="h-5 px-1.5 text-[10px] font-bold bg-purple-50 text-purple-800 border-purple-200 shrink-0"
              >
                {benefits}
              </Badge>
            </button>

            {payments > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false)
                  navigate('/beneficios?aba=pagamentos')
                }}
                className="flex items-center justify-between p-2 rounded-lg bg-white border border-amber-300 hover:border-amber-500 hover:bg-amber-50/40 transition-all text-left"
              >
                <div className="flex items-center gap-1.5 overflow-hidden">
                  <DollarSign className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                  <span className="text-[11px] font-medium text-amber-800 truncate">
                    Pagamentos
                  </span>
                </div>
                <Badge
                  variant="secondary"
                  className="h-5 px-1.5 text-[10px] font-bold bg-amber-100 text-amber-900 border-amber-300 shrink-0"
                >
                  {payments}
                </Badge>
              </button>
            )}
          </div>
        )}

        {/* Lista das Pendências */}
        <div className="max-h-[320px] overflow-y-auto divide-y divide-slate-100 p-1 [scrollbar-width:thin]">
          {loading && items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-slate-400 text-xs">
              <RefreshCw className="h-5 w-5 animate-spin text-teal-600 mb-2" />
              <span>Verificando pendências...</span>
            </div>
          ) : !hasNotifications ? (
            <div className="flex flex-col items-center justify-center py-8 px-4 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 mb-2">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <p className="text-xs font-semibold text-slate-700">Tudo em dia!</p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Não há fichas de adesão, benefícios nem pagamentos pendentes de ação.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const impressaoDados = parseImpressaoDados(item)
              const isPayment = item.type === 'payment'
              const isAdhesion = item.type === 'adhesion'
              const isTriagem = item.type === 'triagem'
              const isSystem = item.type === 'system'
              const isTriagemReprovada = isTriagem && item.triagemStatus === 'reprovada'
              const Icon = isSystem
                ? Sparkles
                : isPayment
                  ? DollarSign
                  : isAdhesion
                    ? ClipboardCheck
                    : isTriagem
                      ? isTriagemReprovada
                        ? Clock
                        : CheckCircle2
                      : Gift

              const iconColor = isSystem
                ? 'text-[#2E9E6B] bg-emerald-50 border-emerald-200'
                : isPayment
                  ? 'text-amber-700 bg-amber-50 border-amber-300'
                  : isTriagem
                    ? isTriagemReprovada
                      ? 'text-red-700 bg-red-50 border-red-300'
                      : 'text-emerald-700 bg-emerald-50 border-emerald-300'
                    : isAdhesion
                      ? 'text-teal-600 bg-teal-50 border-teal-200'
                      : 'text-purple-600 bg-purple-50 border-purple-200'

              return (
                <DropdownMenuItem
                  key={item.id}
                  onClick={() => handleItemClick(item)}
                  className="flex items-start gap-3 p-2.5 rounded-lg cursor-pointer hover:bg-slate-50 focus:bg-slate-50 transition-colors group"
                >
                  <div
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border mt-0.5',
                      iconColor,
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1.5 mb-0.5">
                      <span className="text-xs font-semibold text-slate-800 line-clamp-1">
                        {item.title}
                      </span>
                      {isSystem && (
                        <button
                          type="button"
                          onClick={(e) => handleMarkAsReadOnly(e, item)}
                          className="h-5 px-1.5 text-[10px] font-medium text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 rounded flex items-center gap-0.5"
                          title="Marcar como lida"
                        >
                          <Check className="h-3 w-3" />
                          <span>Lida</span>
                        </button>
                      )}
                    </div>

                    <p className="text-[11px] text-slate-500 line-clamp-2">{item.description}</p>

                    {impressaoDados && <ImpressaoArquivoAcao item={item} onConcluded={refetch} />}

                    <div className="flex items-center gap-2 mt-1">
                      {item.detail && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-slate-400">
                          <Clock className="h-3 w-3" />
                          {item.detail}
                        </span>
                      )}
                      <span className="text-[10px] font-medium text-teal-700 hover:underline inline-flex items-center gap-0.5 ml-auto">
                        {isSystem
                          ? impressaoDados
                            ? 'Imprimir ficha'
                            : 'Ir para Mensalidades'
                          : isPayment
                            ? 'Ver na Tesouraria'
                            : 'Ver detalhes'}{' '}
                        <ChevronRight className="h-2.5 w-2.5" />
                      </span>
                    </div>
                  </div>
                </DropdownMenuItem>
              )
            })
          )}
        </div>

        {/* Rodapé de Ações Rápidas */}
        {hasNotifications && (
          <div className="p-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[11px] gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false)
                navigate('/adesoes')
              }}
              className="h-7 text-[11px] text-teal-700 hover:text-teal-800 hover:bg-teal-50 px-2 flex-1"
            >
              Fila Adesões
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setOpen(false)
                navigate('/beneficios')
              }}
              className="h-7 text-[11px] text-purple-700 hover:text-purple-800 hover:bg-purple-50 px-2 flex-1"
            >
              Requerimentos
            </Button>
            {payments > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOpen(false)
                  navigate('/beneficios?aba=pagamentos')
                }}
                className="h-7 text-[11px] text-amber-800 hover:text-amber-900 hover:bg-amber-100 px-2 font-semibold flex-1"
              >
                Pagamentos
              </Button>
            )}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
export default NotificationBell
