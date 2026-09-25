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
import { Plus, Trash2, Users2, AlertCircle } from 'lucide-react'
import { AdhesionDependentItem, SituacaoDependente, GrauParentesco } from '@/types/association'
import { SITUACOES_DEPENDENTE, GRAUS_PARENTESCO } from '@/lib/constants/dependents'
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
      situacao: 'D',
      grau_parentesco: 'F',
      email: '',
      telefone: '',
    }
    onChange([...dependents, newDep])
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
    onChange(updated)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
            <Users2 className="h-4 w-4 text-teal-600" />
            Dependentes e Beneficiários
          </h3>
          <p className="text-xs text-slate-500">
            Adicione quantos dependentes e/ou beneficiários desejar incluir na ficha.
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

                  {/* Data de Nascimento */}
                  <div className="space-y-1">
                    <Label className="text-xs text-slate-600">Data de Nascimento</Label>
                    <Input
                      type="date"
                      value={dep.dtanasc ? dep.dtanasc.split('T')[0] : ''}
                      onChange={(e) => handleChange(index, 'dtanasc', e.target.value)}
                      disabled={disabled}
                      className="h-8 text-xs bg-white"
                    />
                  </div>
                </div>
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
