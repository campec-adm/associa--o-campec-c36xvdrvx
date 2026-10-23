import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent } from '@/components/ui/card'
import {
  Plus,
  Trash2,
  Users2,
  AlertCircle,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Info,
} from 'lucide-react'
import { AdhesionDependentItem } from '@/types/association'
import {
  SITUACOES_DEPENDENTE,
  GRAUS_PARENTESCO,
  calculateAge,
  evaluateStatutoryCompliance,
} from '@/lib/constants/dependents'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'

interface DependentListManagerProps {
  dependents: AdhesionDependentItem[]
  onChange: (dependents: AdhesionDependentItem[]) => void
  disabled?: boolean
}

export const DependentListManager: React.FC<DependentListManagerProps> = ({
  dependents,
  onChange,
  disabled = false,
}) => {
  const [formError, setFormError] = useState<string | null>(null)

  const handleAdd = () => {
    setFormError(null)
    const newDep: AdhesionDependentItem = {
      id: Math.random().toString(36).substring(2, 9),
      nome: '',
      cpf_dep: '',
      dtanasc: '',
      data_nascimento: '',
      situacao: 'D',
      grau_parentesco: 'F',
      email: '',
      telefone: '',
    }
    onChange([...dependents, newDep])
  }

  const handleDateChange = (index: number, val: string) => {
    const updated = [...dependents]
    updated[index] = {
      ...updated[index],
      dtanasc: val,
      data_nascimento: val,
    }
    onChange(updated)
  }

  const handleRemove = (index: number) => {
    const updated = dependents.filter((_, i) => i !== index)
    onChange(updated)
  }

  const handleChange = (index: number, field: keyof AdhesionDependentItem, value: any) => {
    const updated = [...dependents]
    updated[index] = {
      ...updated[index],
      [field]: value,
    }

    // Validação de duplicação em tempo real no formulário
    const currentName = (field === 'nome' ? value : updated[index].nome || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .trim()
      .replace(/\s+/g, ' ')
    const currentCpf = normalizeCpf(field === 'cpf_dep' ? value : updated[index].cpf_dep || '')

    const hasDuplicate = updated.some((d, i) => {
      if (i === index) return false
      const otherCpf = normalizeCpf(d.cpf_dep || '')
      if (currentCpf && otherCpf && currentCpf.length === 11 && currentCpf === otherCpf) {
        return true
      }
      const otherName = (d.nome || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim()
        .replace(/\s+/g, ' ')
      if (currentName && otherName && currentName === otherName) {
        return true
      }
      return false
    })

    if (hasDuplicate) {
      setFormError(
        'Atenção: já existe um dependente/beneficiário com este mesmo CPF ou nome nesta ficha.',
      )
    } else {
      setFormError(null)
    }

    onChange(updated)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Users2 className="h-4 w-4 text-teal-600" />
            Dependentes e Beneficiários (Regra Estatutária)
          </h3>
          <p className="text-xs text-slate-500">
            Adicione dependentes e/ou beneficiários a serem vinculados à ficha.
          </p>
        </div>
        <Button
          type="button"
          onClick={handleAdd}
          disabled={disabled}
          size="sm"
          className="bg-teal-700 hover:bg-teal-800 text-white gap-1.5 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Adicionar dependente
        </Button>
      </div>

      {/* Box explicativo da regra estatutária */}
      <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs text-teal-950 flex items-start gap-2.5">
        <Info className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <span className="font-bold block">Regra Estatutária de Dependência:</span>
          <p className="text-[11px] text-teal-900/90 leading-relaxed">
            Pelo estatuto social, são considerados dependentes válidos exclusivamente o{' '}
            <strong>cônjuge / companheiro(a)</strong> e o(a){' '}
            <strong>filho(a) menor de 18 anos</strong>. A data de nascimento é de preenchimento
            obrigatório para cálculo da idade.
          </p>
        </div>
      </div>

      {dependents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center bg-slate-50/50">
          <p className="text-xs text-slate-500">Nenhum dependente ou beneficiário adicionado.</p>
          <Button
            type="button"
            variant="link"
            size="sm"
            onClick={handleAdd}
            disabled={disabled}
            className="text-xs text-teal-700 font-semibold mt-1"
          >
            + Clique aqui para incluir o primeiro
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {dependents.map((dep, index) => (
            <Card
              key={dep.id || index}
              className="border border-slate-200 shadow-none bg-slate-50/40"
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-xs font-bold text-slate-700">Dependente #{index + 1}</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleRemove(index)}
                    disabled={disabled}
                    className="h-7 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 gap-1 px-2"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remover
                  </Button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {/* Nome Completo */}
                  <div className="sm:col-span-2 space-y-1">
                    <Label className="text-xs text-slate-600">
                      Nome Completo <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      type="text"
                      placeholder="Ex: JOÃO SILVA"
                      value={dep.nome}
                      onChange={(e) => handleChange(index, 'nome', e.target.value)}
                      disabled={disabled}
                      className="h-8 text-xs bg-white"
                      required
                    />
                  </div>

                  {/* Grau de Parentesco */}
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-600">Grau de Parentesco</Label>
                    <Select
                      value={dep.grau_parentesco || 'F'}
                      onValueChange={(val) => handleChange(index, 'grau_parentesco', val)}
                      disabled={disabled}
                    >
                      <SelectTrigger className="h-8 text-xs bg-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GRAUS_PARENTESCO.map((g) => (
                          <SelectItem key={g.codigo} value={g.codigo} className="text-xs">
                            {g.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Situação */}
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-600">Situação</Label>
                    <Select
                      value={dep.situacao || 'D'}
                      onValueChange={(val) => handleChange(index, 'situacao', val)}
                      disabled={disabled}
                    >
                      <SelectTrigger className="h-8 text-xs bg-white">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SITUACOES_DEPENDENTE.map((s) => (
                          <SelectItem key={s.codigo} value={s.codigo} className="text-xs">
                            {s.label} ({s.codigo})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* CPF (Opcional, mas se preenchido deve ser válido) */}
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-600">CPF (opcional)</Label>
                    <Input
                      type="text"
                      placeholder="000.000.000-00"
                      value={formatCpf(dep.cpf_dep || '')}
                      onChange={(e) => handleChange(index, 'cpf_dep', normalizeCpf(e.target.value))}
                      disabled={disabled}
                      maxLength={14}
                      className={`h-8 text-xs bg-white ${
                        dep.cpf_dep && !isValidCpf(dep.cpf_dep)
                          ? 'border-red-500 focus-visible:ring-red-400 bg-red-50/20'
                          : ''
                      }`}
                    />
                    {dep.cpf_dep && !isValidCpf(dep.cpf_dep) && (
                      <span className="text-[10px] text-red-600 font-medium block">
                        CPF inválido
                      </span>
                    )}
                  </div>

                  {/* Data de Nascimento (Obrigatória) */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs text-slate-700 font-semibold">
                        Data de Nascimento <span className="text-red-500">*</span>
                      </Label>
                      {(() => {
                        const birth = dep.data_nascimento || dep.dtanasc
                        const age = calculateAge(birth)
                        return age !== null ? (
                          <span className="text-[10px] font-semibold text-slate-600">
                            {age} {age === 1 ? 'ano' : 'anos'}
                          </span>
                        ) : null
                      })()}
                    </div>
                    <Input
                      type="date"
                      value={
                        dep.data_nascimento
                          ? dep.data_nascimento.split('T')[0]
                          : dep.dtanasc
                            ? dep.dtanasc.split('T')[0]
                            : ''
                      }
                      onChange={(e) => handleDateChange(index, e.target.value)}
                      disabled={disabled}
                      required
                      className={`h-8 text-xs bg-white ${
                        !(dep.data_nascimento || dep.dtanasc)
                          ? 'border-amber-300 focus-visible:ring-amber-400'
                          : ''
                      }`}
                    />
                  </div>
                </div>

                {/* Validação estatutária em tempo real para cada dependente */}
                {(() => {
                  const birth = dep.data_nascimento || dep.dtanasc
                  const comp = evaluateStatutoryCompliance(dep.grau_parentesco, birth, dep.situacao)

                  if (comp.status === 'filho_maior') {
                    return (
                      <div className="rounded-md border border-rose-200 bg-rose-50/90 p-2.5 text-xs text-rose-900 flex items-start gap-2">
                        <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block font-bold text-rose-800">
                            Filho(a) com 18 anos ou mais ({comp.age} anos) — Bloqueado
                          </strong>
                          <span className="text-[11px] leading-snug">
                            Regra estatutária: filho(a) dependente somente menor de 18 anos. Não é
                            permitido incluir filho maior de idade como dependente.
                          </span>
                        </div>
                      </div>
                    )
                  }

                  if (comp.status === 'grau_invalido') {
                    return (
                      <div className="rounded-md border border-amber-300 bg-amber-50/90 p-2.5 text-xs text-amber-950 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <strong className="block font-bold text-amber-900">
                            Grau de parentesco não atende à regra de dependência
                          </strong>
                          <span className="text-[11px] leading-snug">
                            O estatuto define como dependente exclusivamente cônjuge/companheiro(a)
                            ou filho(a) menor de 18 anos. Para outros parentescos, altere a situação
                            para &quot;Apenas Beneficiário (B)&quot; se o objetivo for apenas
                            vinculação assistencial, ou consulte a secretaria.
                          </span>
                        </div>
                      </div>
                    )
                  }

                  if (comp.status === 'sem_data') {
                    return (
                      <div className="rounded-md border border-amber-200 bg-amber-50/80 p-2 text-xs text-amber-800 flex items-center gap-1.5">
                        <AlertCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                        <span className="text-[11px]">
                          Informe a data de nascimento do dependente para validar o limite
                          estatutário de 18 anos.
                        </span>
                      </div>
                    )
                  }

                  // Conforme
                  return (
                    <div className="rounded-md border border-emerald-200 bg-emerald-50/70 p-2 text-xs text-emerald-800 flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                      <span className="text-[11px] font-medium">{comp.message}</span>
                    </div>
                  )
                })()}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {formError && (
        <div className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5" />
          <span>{formError}</span>
        </div>
      )}
    </div>
  )
}
