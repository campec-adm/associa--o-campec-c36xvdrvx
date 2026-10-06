import React from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Users,
  User,
  Phone,
  Mail,
  ShieldAlert,
  ExternalLink,
  Calendar,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dependent } from '@/types/association'
import {
  getSituacaoLabel,
  getSituacaoBadgeClass,
  getGrauParentescoLabel,
  formatBirthDate,
  calculateAge,
  evaluateStatutoryCompliance,
} from '@/lib/constants/dependents'
import { formatCpf } from '@/services/dependents'

interface DependentDetailModalProps {
  dependent: Dependent | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit?: (dep: Dependent) => void
}

export function DependentDetailModal({
  dependent: dep,
  open,
  onOpenChange,
}: DependentDetailModalProps) {
  const navigate = useNavigate()

  if (!dep) return null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
        <DialogHeader className="space-y-1">
          <div className="flex items-center justify-between gap-2 pr-6">
            <DialogTitle className="text-xl font-bold text-[#0F3A4D] flex items-center gap-2">
              <Users className="h-5 w-5 text-[#2E9E6B]" />
              Ficha do Dependente
            </DialogTitle>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border ${getSituacaoBadgeClass(dep.situacao)}`}
            >
              {getSituacaoLabel(dep.situacao)}
            </span>
          </div>
          <p className="text-xs text-slate-500">Detalhes cadastrais do dependente / beneficiário</p>
        </DialogHeader>

        <div className="space-y-4 pt-2">
          {/* Card Nome & Identificação */}
          <div className="rounded-lg bg-slate-50 p-3.5 border border-slate-200/80 space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
              <div className="font-bold text-[#1A2B3C] text-base">{dep.nome}</div>
              {(() => {
                const comp = evaluateStatutoryCompliance(
                  dep.grau_parentesco,
                  dep.data_nascimento,
                  dep.situacao,
                )
                return (
                  <Badge variant="outline" className={`text-[10px] w-fit ${comp.badgeClass}`}>
                    {comp.badgeLabel}
                  </Badge>
                )
              })()}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
              <div>
                <span className="text-slate-400">CPF Dependente: </span>
                <span className="font-mono font-medium text-slate-700">
                  {formatCpf(dep.cpf_dep) || 'Não informado'}
                </span>
              </div>

              <div>
                <span className="text-slate-400">Grau de Parentesco: </span>
                <span className="font-semibold text-slate-800">
                  {getGrauParentescoLabel(dep.grau_parentesco)}
                </span>
              </div>

              <div>
                <span className="text-slate-400">Situação: </span>
                <span className="font-semibold text-slate-800">
                  {getSituacaoLabel(dep.situacao)}
                </span>
              </div>

              <div>
                <span className="text-slate-400">Data de Nasc.: </span>
                {dep.data_nascimento ? (
                  <span className="font-semibold text-slate-800">
                    {formatBirthDate(dep.data_nascimento)}{' '}
                    {(() => {
                      const age = calculateAge(dep.data_nascimento)
                      return age !== null ? (
                        <span className="text-slate-500 font-normal">
                          ({age} {age === 1 ? 'ano' : 'anos'})
                        </span>
                      ) : null
                    })()}
                  </span>
                ) : (
                  <span className="text-amber-700 italic">Data pendente (legado)</span>
                )}
              </div>
            </div>
          </div>

          {/* Card Titular Vinculado */}
          <div className="rounded-lg border border-teal-100 bg-teal-50/40 p-3.5 space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-[#2E9E6B]" />
              Associado Titular Vinculado
            </div>
            {dep.titular ? (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[#0F3A4D] text-sm">{dep.titular.nome}</div>
                  <div className="text-xs text-slate-500 font-mono">
                    CPF: {formatCpf(dep.cpf_titular)}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false)
                    navigate(`/associados/${dep.titular?.id}`)
                  }}
                  className="h-8 text-xs gap-1 border-teal-200 text-teal-800 hover:bg-teal-100/50"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Abrir Ficha
                </Button>
              </div>
            ) : (
              <div className="text-xs text-slate-600">
                <span>CPF do Titular: </span>
                <span className="font-mono font-bold text-slate-700">
                  {formatCpf(dep.cpf_titular)}
                </span>
                <span className="block text-[11px] text-amber-700 mt-0.5">
                  (Associado titular não localizado na base ativa)
                </span>
              </div>
            )}
          </div>

          {/* Contato */}
          <div className="rounded-lg border border-slate-200/80 p-3 space-y-2 text-xs">
            <div className="font-semibold text-slate-700">Dados de Contato</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5 text-slate-600">
                <Phone className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span>{dep.telefone || 'Sem telefone cadastrado'}</span>
              </div>
              <div className="flex items-center gap-1.5 text-slate-600 truncate">
                <Mail className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{dep.email || 'Sem e-mail cadastrado'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Aviso orientador: dependente gera direitos */}
        <div className="rounded-lg bg-teal-50/60 border border-teal-100 p-3 text-xs text-slate-600 flex items-start gap-2">
          <ShieldAlert className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-teal-950">
              Alterações exclusivamente via formulário de adesão/atualização
            </p>
            <p className="text-[11px] text-slate-600 leading-relaxed">
              Como dependentes geram direitos e reflexos estatutários, qualquer alteração cadastral
              deve ser solicitada e registrada pelo formulário oficial de recadastramento.
            </p>
          </div>
        </div>

        <DialogFooter className="border-t border-slate-100 pt-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
          {dep.cpf_titular ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                onOpenChange(false)
                const cleanCpf = dep.cpf_titular.replace(/\D/g, '')
                navigate(`/adesao?cpf=${cleanCpf}`)
              }}
              className="text-xs gap-1.5 text-teal-800 border-teal-200 hover:bg-teal-50 hover:text-teal-900 justify-center"
              title="Acessar formulário de adesão/atualização pré-preenchido com o CPF do associado titular"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Alterações via Formulário de Adesão &rarr;
            </Button>
          ) : (
            <div />
          )}

          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs h-8 px-4 self-end sm:self-auto"
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
