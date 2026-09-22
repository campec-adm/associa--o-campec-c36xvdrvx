import React from 'react'
import {
  Printer,
  Download,
  X,
  Briefcase,
  MapPin,
  CreditCard,
  Calendar,
  UserCheck,
  ShieldCheck,
  DollarSign,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmployeeListItem } from '@/types/association'
import { formatCpf, formatSalario } from '@/services/employees'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'

interface EmployeePrintModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: 'single' | 'all'
  employee?: EmployeeListItem | null
  employeesList?: EmployeeListItem[]
  filterInfo?: {
    search?: string
    situacaoLabel?: string
  }
}

export function EmployeePrintModal({
  open,
  onOpenChange,
  mode,
  employee,
  employeesList = [],
  filterInfo,
}: EmployeePrintModalProps) {
  if (!open) return null

  const handlePrint = () => {
    window.print()
  }

  const currentDate = new Date().toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return '—'
    try {
      // If dateStr has no time, parse safely
      const clean = dateStr.split('T')[0]
      const parts = clean.split('-')
      if (parts.length === 3) {
        return `${parts[2]}/${parts[1]}/${parts[0]}`
      }
      return new Date(dateStr).toLocaleDateString('pt-BR')
    } catch {
      return dateStr
    }
  }

  const formatAddress = (emp?: EmployeeListItem | null) => {
    if (!emp) return '—'
    const parts = [
      emp.endereco,
      emp.numero ? `nº ${emp.numero}` : null,
      emp.compl,
      emp.bairro,
      emp.cidade && emp.estado ? `${emp.cidade}/${emp.estado}` : emp.cidade || emp.estado,
      emp.cep ? `CEP: ${emp.cep}` : null,
    ].filter(Boolean)

    return parts.length > 0 ? parts.join(', ') : '—'
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-0 border-slate-300 print:max-w-none print:max-h-none print:overflow-visible print:border-none print:shadow-none print:p-0">
        {/* Barra superior de ações (oculta na impressão) */}
        <div className="no-print sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-3">
          <div className="flex items-center gap-2">
            <Printer className="h-5 w-5 text-[#0F3A4D]" />
            <span className="font-semibold text-slate-800 text-sm">
              {mode === 'single'
                ? `Visualização de Impressão — Ficha de ${employee?.nome || 'Funcionário'}`
                : `Visualização de Impressão — Quadro Geral (${employeesList.length} funcionários)`}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              className="text-xs h-8"
            >
              <X className="h-3.5 w-3.5 mr-1" /> Fechar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrint}
              className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs h-8 gap-1.5 shadow-sm font-semibold"
            >
              <Printer className="h-3.5 w-3.5" /> Confirmar e Imprimir
            </Button>
          </div>
        </div>

        {/* ÁREA DO DOCUMENTO IMPRESSO */}
        <div className="p-8 bg-white print:p-0 text-slate-900 print:text-black">
          {mode === 'single' && employee && (
            <div className="space-y-6">
              {/* Cabeçalho do Relatório com Logo */}
              <div className="border-b-2 border-slate-800 pb-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <img
                      src="/logo-campec.png"
                      alt="Logo CAMPEC"
                      className="h-16 w-auto max-w-[130px] object-contain"
                    />
                    <div>
                      <h1 className="text-xl font-bold tracking-tight text-[#0F3A4D] print:text-black uppercase">
                        CAMPEC &bull; Associação dos Policiais Militares
                      </h1>
                      <p className="text-xs text-slate-600 print:text-slate-800">
                        Sistema Integrado de Gestão &bull; Ficha Cadastral e Funcional
                      </p>
                      <h2 className="text-sm font-semibold text-emerald-800 print:text-black mt-1">
                        FICHA INDIVIDUAL DO FUNCIONÁRIO
                      </h2>
                    </div>
                  </div>

                  <div className="text-right text-xs text-slate-500 print:text-slate-700">
                    <div>
                      Emissão: <strong>{currentDate}</strong>
                    </div>
                    <div>
                      Status no Quadro:{' '}
                      <span className="font-bold uppercase">
                        {employee.situacao === 'ativo' ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                    {employee.matricula && (
                      <div className="font-mono text-xs">
                        Matrícula: <strong>{employee.matricula}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Bloco 1: Dados do Associado */}
              <div className="border border-slate-300 rounded-lg p-4 bg-slate-50/50 print:bg-white print:border-slate-400">
                <div className="flex items-center justify-between border-b border-slate-300 pb-2 mb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] print:text-black flex items-center gap-1.5">
                    <UserCheck className="h-4 w-4 text-emerald-700 print:text-black" />
                    1. Dados Pessoais e Cadastrais (Associado Titular)
                  </h3>
                  <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded print:border-black print:text-black">
                    ● Isento de Mensalidade (Vínculo: Funcionário)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-3 gap-x-4 text-xs">
                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Nome Completo:
                    </span>
                    <strong className="text-slate-900 print:text-black text-sm">
                      {employee.nome}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      CPF:
                    </span>
                    <span className="font-mono font-semibold text-slate-800 print:text-black">
                      {formatCpf(employee.cpf)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Código / Controle:
                    </span>
                    <span className="font-mono text-slate-800 print:text-black">
                      {employee.controle ? String(employee.controle) : '—'}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Endereço Completo:
                    </span>
                    <span className="text-slate-800 print:text-black">
                      {formatAddress(employee)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Telefone / Celular:
                    </span>
                    <span className="text-slate-800 print:text-black">
                      {employee.telefone || '—'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      E-mail:
                    </span>
                    <span className="text-slate-800 print:text-black">{employee.email || '—'}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Forma de Desconto / Pgto:
                    </span>
                    <span className="font-semibold text-slate-800 print:text-black">
                      {getFormaDescontoLabel(employee.formadesconto, true)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Vínculo Social:
                    </span>
                    <span className="text-slate-800 print:text-black font-semibold uppercase">
                      {employee.vinculo || 'funcionario'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Data de Inclusão no Quadro:
                    </span>
                    <span className="text-slate-800 print:text-black">
                      {formatDate(employee.data_inclusao || employee.created)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 2: Dados Funcionais Complementares */}
              <div className="border border-slate-300 rounded-lg p-4 bg-slate-50/50 print:bg-white print:border-slate-400">
                <div className="flex items-center justify-between border-b border-slate-300 pb-2 mb-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] print:text-black flex items-center gap-1.5">
                    <Briefcase className="h-4 w-4 text-emerald-700 print:text-black" />
                    2. Dados Funcionais e Contratuais
                  </h3>
                  <span className="text-[11px] font-mono text-slate-600 print:text-black">
                    Registro de Funcionário
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-4 text-xs">
                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Matrícula Funcional:
                    </span>
                    <span className="font-mono font-bold text-slate-800 print:text-black text-sm">
                      {employee.matricula || '—'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Cargo / Função:
                    </span>
                    <strong className="text-slate-900 print:text-black text-sm">
                      {employee.cargo || '—'}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Salário (R$):
                    </span>
                    <strong className="font-mono text-emerald-800 print:text-black text-sm">
                      {employee.salario !== undefined && employee.salario !== null
                        ? formatSalario(employee.salario)
                        : '—'}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Data de Admissão:
                    </span>
                    <span className="font-semibold text-slate-800 print:text-black">
                      {formatDate(employee.data_admissao)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Situação Funcional:
                    </span>
                    <span className="inline-block font-semibold uppercase text-slate-800 print:text-black">
                      {employee.situacao === 'ativo' ? 'Ativo em Atividade' : 'Inativo / Afastado'}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 print:text-slate-700 block text-[11px]">
                      Observações:
                    </span>
                    <span className="text-slate-800 print:text-black">
                      {employee.observacoes || 'Nenhuma observação registrada.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 3: Assinatura e Carimbo para arquivo */}
              <div className="pt-12 mt-8 border-t border-slate-300 text-xs">
                <div className="grid grid-cols-2 gap-8 text-center">
                  <div>
                    <div className="border-t border-slate-700 pt-1.5 w-64 mx-auto font-semibold">
                      {employee.nome}
                    </div>
                    <div className="text-[11px] text-slate-500 print:text-slate-700">
                      Assinatura do Funcionário
                    </div>
                  </div>

                  <div>
                    <div className="border-t border-slate-700 pt-1.5 w-64 mx-auto font-semibold">
                      CAMPEC — Diretoria / Recursos Humanos
                    </div>
                    <div className="text-[11px] text-slate-500 print:text-slate-700">
                      Responsável pela Emissão
                    </div>
                  </div>
                </div>

                <div className="text-center text-[10px] text-slate-400 print:text-slate-600 mt-8">
                  Documento emitido eletronicamente pelo Sistema de Gestão SACCAMPEC em{' '}
                  {currentDate}.
                </div>
              </div>
            </div>
          )}

          {mode === 'all' && (
            <div className="space-y-4">
              {/* Cabeçalho do Relatório Completo */}
              <div className="border-b-2 border-slate-800 pb-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <img
                      src="/logo-campec.png"
                      alt="Logo CAMPEC"
                      className="h-14 w-auto max-w-[120px] object-contain"
                    />
                    <div>
                      <h1 className="text-lg font-bold tracking-tight text-[#0F3A4D] print:text-black uppercase">
                        CAMPEC &bull; Associação dos Policiais Militares
                      </h1>
                      <h2 className="text-base font-bold text-slate-800 print:text-black">
                        Quadro de Funcionários
                      </h2>
                      <p className="text-xs text-slate-600 print:text-slate-800">
                        Relatório Sintético dos Funcionários da Entidade (Isentos por Vínculo)
                      </p>
                    </div>
                  </div>

                  <div className="text-right text-xs text-slate-600 print:text-slate-800">
                    <div>
                      Data de Emissão: <strong>{currentDate}</strong>
                    </div>
                    <div>
                      Total de Funcionários: <strong>{employeesList.length}</strong>
                    </div>
                    {filterInfo?.situacaoLabel && (
                      <div className="text-[11px]">
                        Filtro: <strong>{filterInfo.situacaoLabel}</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Tabela do Relatório */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[10.5px] border-collapse print:text-[10px]">
                  <thead>
                    <tr className="border-b-2 border-slate-800 bg-slate-100 print:bg-transparent text-slate-900 font-bold">
                      <th className="py-2 px-1.5 whitespace-nowrap">Matrícula</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">CPF</th>
                      <th className="py-2 px-2">Nome</th>
                      <th className="py-2 px-2">Endereço</th>
                      <th className="py-2 px-1.5 whitespace-nowrap">Forma de Pagamento</th>
                      <th className="py-2 px-2 whitespace-nowrap">Cargo</th>
                      <th className="py-2 px-1.5 whitespace-nowrap text-right">Salário (R$)</th>
                      <th className="py-2 px-1.5 whitespace-nowrap text-center">
                        Data de Admissão
                      </th>
                      <th className="py-2 px-1.5 whitespace-nowrap text-center">Situação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {employeesList.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-6 text-center text-slate-500 italic">
                          Nenhum funcionário encontrado com os filtros aplicados.
                        </td>
                      </tr>
                    ) : (
                      employeesList.map((emp) => {
                        const enderecoSimples = formatAddress(emp)

                        return (
                          <tr
                            key={emp.id}
                            className="hover:bg-slate-50/60 print:hover:bg-transparent page-break-inside-avoid"
                          >
                            <td className="py-1.5 px-1.5 font-mono font-semibold text-slate-800 print:text-black whitespace-nowrap">
                              {emp.matricula || '—'}
                            </td>
                            <td className="py-1.5 px-1.5 font-mono text-slate-700 print:text-black whitespace-nowrap">
                              {formatCpf(emp.cpf)}
                            </td>
                            <td className="py-1.5 px-2 font-semibold text-slate-900 print:text-black">
                              <div>{emp.nome}</div>
                              {emp.controle ? (
                                <div className="text-[9px] text-slate-400 print:text-slate-600 font-mono">
                                  Cód: {emp.controle}
                                </div>
                              ) : null}
                            </td>
                            <td
                              className="py-1.5 px-2 text-slate-700 print:text-black max-w-[180px] truncate"
                              title={enderecoSimples}
                            >
                              {enderecoSimples}
                            </td>
                            <td className="py-1.5 px-1.5 text-slate-800 print:text-black whitespace-nowrap">
                              {getFormaDescontoLabel(emp.formadesconto, true)}
                            </td>
                            <td className="py-1.5 px-2 font-medium text-slate-800 print:text-black whitespace-nowrap">
                              {emp.cargo || '—'}
                            </td>
                            <td className="py-1.5 px-1.5 font-mono font-semibold text-slate-900 print:text-black text-right whitespace-nowrap">
                              {emp.salario !== undefined && emp.salario !== null
                                ? formatSalario(emp.salario)
                                : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 text-slate-700 print:text-black text-center whitespace-nowrap">
                              {formatDate(emp.data_admissao)}
                            </td>
                            <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                              <span
                                className={`font-semibold uppercase text-[10px] ${
                                  emp.situacao === 'ativo'
                                    ? 'text-emerald-700 print:text-black'
                                    : 'text-slate-500 print:text-slate-700'
                                }`}
                              >
                                {emp.situacao === 'ativo' ? 'Ativo' : 'Inativo'}
                              </span>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Rodapé do relatório */}
              <div className="pt-4 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500 print:text-slate-700">
                <div>
                  Total listado: <strong>{employeesList.length}</strong> registro(s) &bull; CAMPEC —
                  Associação dos Policiais Militares
                </div>
                <div>Relatório gerado em {currentDate}</div>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
