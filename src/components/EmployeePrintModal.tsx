import React, { useState } from 'react'
import {
  Printer,
  X,
  Briefcase,
  MapPin,
  CreditCard,
  Calendar,
  UserCheck,
  Loader2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { EmployeeListItem } from '@/types/association'
import { formatCpf, formatSalario } from '@/services/employees'
import { getFormaDescontoLabel } from '@/lib/constants/paymentMethods'
import { printDedicatedHtml } from '@/lib/printHelper'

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
  const [isPrinting, setIsPrinting] = useState(false)

  if (!open) return null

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

  const escapeHtml = (str?: string | null) => {
    if (!str) return '—'
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;')
  }

  // Gera o HTML dedicado para a Ficha Individual em 1 Página A4
  const buildSingleEmployeeHtml = (emp: EmployeeListItem) => {
    const endereco = formatAddress(emp)
    const admissao = formatDate(emp.data_admissao)
    const inclusao = formatDate(emp.data_inclusao || emp.created)
    const salario =
      emp.salario !== undefined && emp.salario !== null ? formatSalario(emp.salario) : '—'
    const statusLabel = emp.situacao === 'ativo' ? 'Ativo' : 'Inativo'

    return `
      <div class="print-container">
        <!-- Topo da Ficha -->
        <div>
          <!-- Cabeçalho Institucional -->
          <div class="inst-header">
            <div class="inst-header-left">
              <img src="/logo-campec.png" alt="Logo CAMPEC" class="inst-logo" />
              <div class="inst-titles">
                <h1>CAMPEC &bull; Associação dos Policiais Militares</h1>
                <p>Sistema Integrado de Gestão &bull; Ficha Cadastral e Funcional</p>
                <h2>FICHA INDIVIDUAL DO FUNCIONÁRIO</h2>
              </div>
            </div>

            <div class="inst-meta">
              <div>Emissão: <strong>${escapeHtml(currentDate)}</strong></div>
              <div>Status no Quadro: <strong>${escapeHtml(statusLabel.toUpperCase())}</strong></div>
              ${
                emp.matricula
                  ? `<div>Matrícula: <strong class="font-mono">${escapeHtml(emp.matricula)}</strong></div>`
                  : ''
              }
            </div>
          </div>

          <!-- Bloco 1: Dados Pessoais e Cadastrais -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">1. Dados Pessoais e Cadastrais (Associado Titular)</h3>
              <span class="badge-pill badge-pill-success">● Isento de Mensalidade (Vínculo: Funcionário)</span>
            </div>

            <div class="data-grid">
              <div>
                <span class="data-label">Nome Completo:</span>
                <span class="data-value">${escapeHtml(emp.nome)}</span>
              </div>
              <div>
                <span class="data-label">CPF:</span>
                <span class="data-value mono">${escapeHtml(formatCpf(emp.cpf))}</span>
              </div>
              <div>
                <span class="data-label">Telefone / Celular:</span>
                <span class="data-value">${escapeHtml(emp.telefone || '—')}</span>
              </div>

              <div class="col-span-3">
                <span class="data-label">Endereço Completo:</span>
                <span class="data-value">${escapeHtml(endereco)}</span>
              </div>

              <div>
                <span class="data-label">E-mail:</span>
                <span class="data-value">${escapeHtml(emp.email || '—')}</span>
              </div>
              <div>
                <span class="data-label">Forma de Desconto / Pgto:</span>
                <span class="data-value">${escapeHtml(getFormaDescontoLabel(emp.formadesconto, true))}</span>
              </div>
              <div>
                <span class="data-label">Data de Inclusão no Quadro:</span>
                <span class="data-value">${escapeHtml(inclusao)}</span>
              </div>
            </div>
          </div>

          <!-- Bloco 2: Dados Funcionais e Contratuais -->
          <div class="print-card">
            <div class="print-card-header">
              <h3 class="print-card-title">2. Dados Funcionais e Contratuais</h3>
              <span class="badge-pill">Registro de Funcionário</span>
            </div>

            <div class="data-grid-4">
              <div>
                <span class="data-label">Matrícula Funcional:</span>
                <span class="data-value mono">${escapeHtml(emp.matricula || '—')}</span>
              </div>
              <div>
                <span class="data-label">Cargo / Função:</span>
                <span class="data-value">${escapeHtml(emp.cargo || '—')}</span>
              </div>
              <div>
                <span class="data-label">Salário (R$):</span>
                <span class="data-value mono" style="color: #065f46;">${escapeHtml(salario)}</span>
              </div>
              <div>
                <span class="data-label">Data de Admissão:</span>
                <span class="data-value">${escapeHtml(admissao)}</span>
              </div>

              <div>
                <span class="data-label">Situação Funcional:</span>
                <span class="data-value">${escapeHtml(emp.situacao === 'ativo' ? 'Ativo em Atividade' : 'Inativo / Afastado')}</span>
              </div>
              <div class="col-span-3">
                <span class="data-label">Observações:</span>
                <span class="data-value" style="font-weight: normal;">${escapeHtml(emp.observacoes || 'Nenhuma observação registrada.')}</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Bloco 3: Assinaturas e Carimbo -->
        <div class="signatures-block">
          <div class="signatures-grid">
            <div>
              <div class="signature-line">${escapeHtml(emp.nome)}</div>
              <div class="signature-role">Assinatura do Funcionário</div>
            </div>
            <div>
              <div class="signature-line">CAMPEC — Recursos Humanos / Diretoria</div>
              <div class="signature-role">Responsável pela Emissão</div>
            </div>
          </div>

          <div class="doc-footer-note">
            Documento emitido eletronicamente pelo Sistema de Gestão SACCAMPEC em ${escapeHtml(currentDate)}.
          </div>
        </div>
      </div>
    `
  }

  // Gera o HTML do Relatório "Imprimir Todos" com paginação perfeita e thead repetido
  const buildAllEmployeesHtml = (list: EmployeeListItem[]) => {
    const rowsHtml =
      list.length === 0
        ? `
        <tr>
          <td colspan="8" class="text-center" style="padding: 20px; color: #64748b; font-style: italic;">
            Nenhum funcionário encontrado com os filtros aplicados.
          </td>
        </tr>
      `
        : list
            .map((emp) => {
              const endereco = formatAddress(emp)
              const salario =
                emp.salario !== undefined && emp.salario !== null ? formatSalario(emp.salario) : '—'
              const statusBadge =
                emp.situacao === 'ativo'
                  ? '<strong style="color: #065f46;">ATIVO</strong>'
                  : '<span style="color: #64748b;">INATIVO</span>'

              return `
          <tr class="page-break-avoid">
            <td class="font-mono font-semibold">${escapeHtml(emp.matricula || '—')}</td>
            <td class="font-mono whitespace-nowrap">${escapeHtml(formatCpf(emp.cpf))}</td>
            <td><strong>${escapeHtml(emp.nome)}</strong></td>
            <td style="max-width: 220px; font-size: 7.5pt; color: #334155;">${escapeHtml(endereco)}</td>
            <td class="whitespace-nowrap">${escapeHtml(getFormaDescontoLabel(emp.formadesconto, true))}</td>
            <td><strong>${escapeHtml(emp.cargo || '—')}</strong></td>
            <td class="text-right font-mono font-semibold whitespace-nowrap">${escapeHtml(salario)}</td>
            <td class="text-center whitespace-nowrap">${escapeHtml(formatDate(emp.data_admissao))}</td>
            <td class="text-center whitespace-nowrap">${statusBadge}</td>
          </tr>
        `
            })
            .join('')

    return `
      <div class="print-container">
        <!-- Cabeçalho do Relatório -->
        <div class="inst-header">
          <div class="inst-header-left">
            <img src="/logo-campec.png" alt="Logo CAMPEC" class="inst-logo" />
            <div class="inst-titles">
              <h1>CAMPEC &bull; Associação dos Policiais Militares</h1>
              <h2>Quadro de Funcionários</h2>
              <p>Relatório Sintético dos Funcionários da Entidade (Isentos por Vínculo)</p>
            </div>
          </div>

          <div class="inst-meta">
            <div>Data de Emissão: <strong>${escapeHtml(currentDate)}</strong></div>
            <div>Total de Funcionários: <strong>${list.length}</strong></div>
            ${
              filterInfo?.situacaoLabel
                ? `<div>Filtro: <strong>${escapeHtml(filterInfo.situacaoLabel)}</strong></div>`
                : ''
            }
          </div>
        </div>

        <!-- Tabela Paginada -->
        <table class="report-table">
          <thead>
            <tr>
              <th style="width: 70px;">Matrícula</th>
              <th style="width: 95px;">CPF</th>
              <th>Nome</th>
              <th>Endereço</th>
              <th style="width: 100px;">Forma Pgto</th>
              <th>Cargo</th>
              <th class="text-right" style="width: 85px;">Salário (R$)</th>
              <th class="text-center" style="width: 80px;">Admissão</th>
              <th class="text-center" style="width: 65px;">Situação</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <!-- Rodapé do Relatório -->
        <div style="margin-top: 14px; padding-top: 8px; border-top: 1px solid #cbd5e1; display: flex; justify-content: space-between; font-size: 7.5pt; color: #64748b;">
          <div>Total listado: <strong>${list.length}</strong> registro(s) &bull; CAMPEC — Associação dos Policiais Militares</div>
          <div>Relatório emitido em ${escapeHtml(currentDate)}</div>
        </div>
      </div>
    `
  }

  // Disparo final de impressão usando janela dedicada
  const handlePrint = async () => {
    setIsPrinting(true)
    try {
      if (mode === 'single' && employee) {
        const html = buildSingleEmployeeHtml(employee)
        await printDedicatedHtml(html, {
          title: `Ficha_Funcionario_${employee.nome.replace(/\s+/g, '_')}`,
          orientation: 'portrait',
          singlePageA4: true,
          pageMargins: '6mm 8mm',
        })
      } else {
        const html = buildAllEmployeesHtml(employeesList)
        await printDedicatedHtml(html, {
          title: `Relatorio_Quadro_Funcionarios_${new Date().toISOString().slice(0, 10)}`,
          // Relatório com muitas colunas (endereço, cargo, salário) fica excelente em landscape
          orientation: 'landscape',
          pageMargins: '8mm 10mm',
        })
      }
    } catch (err) {
      console.error('Falha ao acionar janela de impressão:', err)
      // Fallback nativo
      window.print()
    } finally {
      setIsPrinting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] overflow-y-auto p-0 border-slate-300">
        {/* Barra superior de ações */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-slate-50 px-6 py-3">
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
              disabled={isPrinting}
            >
              <X className="h-3.5 w-3.5 mr-1" /> Fechar
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handlePrint}
              disabled={isPrinting}
              className="bg-[#0F3A4D] hover:bg-[#0C2F3D] text-white text-xs h-8 gap-1.5 shadow-sm font-semibold"
            >
              {isPrinting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Preparando Janela...
                </>
              ) : (
                <>
                  <Printer className="h-3.5 w-3.5" /> Confirmar e Imprimir
                </>
              )}
            </Button>
          </div>
        </div>

        {/* ÁREA DE PRÉ-VISUALIZAÇÃO DENTRO DO MODAL */}
        <div className="p-8 bg-white text-slate-900">
          {mode === 'single' && employee && (
            <div className="flex flex-col justify-between space-y-4">
              {/* Cabeçalho */}
              <div className="border-b-2 border-slate-800 pb-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <img
                      src="/logo-campec.png"
                      alt="Logo CAMPEC"
                      className="h-14 w-auto max-w-[120px] object-contain"
                    />
                    <div>
                      <h1 className="text-lg font-bold tracking-tight text-[#0F3A4D] uppercase leading-tight">
                        CAMPEC &bull; Associação dos Policiais Militares
                      </h1>
                      <p className="text-xs text-slate-600">
                        Sistema Integrado de Gestão &bull; Ficha Cadastral e Funcional
                      </p>
                      <h2 className="text-xs font-semibold text-emerald-800 mt-0.5 uppercase tracking-wide">
                        FICHA INDIVIDUAL DO FUNCIONÁRIO
                      </h2>
                    </div>
                  </div>

                  <div className="text-right text-xs text-slate-500 shrink-0">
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
              <div className="border border-slate-300 rounded-lg p-3.5 bg-slate-50/50">
                <div className="flex items-center justify-between border-b border-slate-300 pb-1.5 mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] flex items-center gap-1.5">
                    <UserCheck className="h-3.5 w-3.5 text-emerald-700" />
                    1. Dados Pessoais e Cadastrais (Associado Titular)
                  </h3>
                  <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded">
                    ● Isento de Mensalidade (Vínculo: Funcionário)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-y-2.5 gap-x-4 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Nome Completo:</span>
                    <strong className="text-slate-900 text-xs sm:text-sm">{employee.nome}</strong>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">CPF:</span>
                    <span className="font-mono font-semibold text-slate-800">
                      {formatCpf(employee.cpf)}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 block text-[10px]">Endereço Completo:</span>
                    <span className="text-slate-800">{formatAddress(employee)}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Telefone / Celular:</span>
                    <span className="text-slate-800">{employee.telefone || '—'}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">E-mail:</span>
                    <span className="text-slate-800">{employee.email || '—'}</span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      Forma de Desconto / Pgto:
                    </span>
                    <span className="font-semibold text-slate-800">
                      {getFormaDescontoLabel(employee.formadesconto, true)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Vínculo Social:</span>
                    <span className="text-slate-800 font-semibold uppercase">
                      {employee.vinculo || 'funcionario'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">
                      Data de Inclusão no Quadro:
                    </span>
                    <span className="text-slate-800">
                      {formatDate(employee.data_inclusao || employee.created)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 2: Dados Funcionais Complementares */}
              <div className="border border-slate-300 rounded-lg p-3.5 bg-slate-50/50">
                <div className="flex items-center justify-between border-b border-slate-300 pb-1.5 mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F3A4D] flex items-center gap-1.5">
                    <Briefcase className="h-3.5 w-3.5 text-emerald-700" />
                    2. Dados Funcionais e Contratuais
                  </h3>
                  <span className="text-[10px] font-mono text-slate-600">
                    Registro de Funcionário
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2.5 gap-x-4 text-xs">
                  <div>
                    <span className="text-slate-500 block text-[10px]">Matrícula Funcional:</span>
                    <span className="font-mono font-bold text-slate-800 text-xs sm:text-sm">
                      {employee.matricula || '—'}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Cargo / Função:</span>
                    <strong className="text-slate-900 text-xs sm:text-sm">
                      {employee.cargo || '—'}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Salário (R$):</span>
                    <strong className="font-mono text-emerald-800 text-xs sm:text-sm">
                      {employee.salario !== undefined && employee.salario !== null
                        ? formatSalario(employee.salario)
                        : '—'}
                    </strong>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Data de Admissão:</span>
                    <span className="font-semibold text-slate-800">
                      {formatDate(employee.data_admissao)}
                    </span>
                  </div>

                  <div>
                    <span className="text-slate-500 block text-[10px]">Situação Funcional:</span>
                    <span className="inline-block font-semibold uppercase text-slate-800">
                      {employee.situacao === 'ativo' ? 'Ativo em Atividade' : 'Inativo / Afastado'}
                    </span>
                  </div>

                  <div className="col-span-2 sm:col-span-3">
                    <span className="text-slate-500 block text-[10px]">Observações:</span>
                    <span className="text-slate-800">
                      {employee.observacoes || 'Nenhuma observação registrada.'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bloco 3: Assinatura e Carimbo para arquivo */}
              <div className="pt-6 mt-4 border-t border-slate-300 text-xs">
                <div className="grid grid-cols-2 gap-8 text-center">
                  <div>
                    <div className="border-t border-slate-700 pt-1.5 w-56 mx-auto font-semibold">
                      {employee.nome}
                    </div>
                    <div className="text-[10px] text-slate-500">Assinatura do Funcionário</div>
                  </div>

                  <div>
                    <div className="border-t border-slate-700 pt-1.5 w-56 mx-auto font-semibold">
                      CAMPEC — Diretoria / Recursos Humanos
                    </div>
                    <div className="text-[10px] text-slate-500">Responsável pela Emissão</div>
                  </div>
                </div>

                <div className="text-center text-[9px] text-slate-400 mt-4">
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
                      <h1 className="text-lg font-bold tracking-tight text-[#0F3A4D] uppercase">
                        CAMPEC &bull; Associação dos Policiais Militares
                      </h1>
                      <h2 className="text-base font-bold text-slate-800">Quadro de Funcionários</h2>
                      <p className="text-xs text-slate-600">
                        Relatório Sintético dos Funcionários da Entidade (Isentos por Vínculo)
                      </p>
                    </div>
                  </div>

                  <div className="text-right text-xs text-slate-600">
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
                <table className="w-full text-left text-[10.5px] border-collapse">
                  <thead>
                    <tr className="border-b-2 border-slate-800 bg-slate-100 text-slate-900 font-bold">
                      <th className="py-1.5 px-1.5 whitespace-nowrap">Matrícula</th>
                      <th className="py-1.5 px-1.5 whitespace-nowrap">CPF</th>
                      <th className="py-1.5 px-2">Nome</th>
                      <th className="py-1.5 px-2">Endereço</th>
                      <th className="py-1.5 px-1.5 whitespace-nowrap">Forma de Pagamento</th>
                      <th className="py-1.5 px-2 whitespace-nowrap">Cargo</th>
                      <th className="py-1.5 px-1.5 whitespace-nowrap text-right">Salário (R$)</th>
                      <th className="py-1.5 px-1.5 whitespace-nowrap text-center">
                        Data de Admissão
                      </th>
                      <th className="py-1.5 px-1.5 whitespace-nowrap text-center">Situação</th>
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
                          <tr key={emp.id} className="hover:bg-slate-50/60">
                            <td className="py-1.5 px-1.5 font-mono font-semibold text-slate-800 whitespace-nowrap">
                              {emp.matricula || '—'}
                            </td>
                            <td className="py-1.5 px-1.5 font-mono text-slate-700 whitespace-nowrap">
                              {formatCpf(emp.cpf)}
                            </td>
                            <td className="py-1.5 px-2 font-semibold text-slate-900">
                              <div>{emp.nome}</div>
                            </td>
                            <td
                              className="py-1.5 px-2 text-slate-700 max-w-[180px] truncate"
                              title={enderecoSimples}
                            >
                              {enderecoSimples}
                            </td>
                            <td className="py-1.5 px-1.5 text-slate-800 whitespace-nowrap">
                              {getFormaDescontoLabel(emp.formadesconto, true)}
                            </td>
                            <td className="py-1.5 px-2 font-medium text-slate-800 whitespace-nowrap">
                              {emp.cargo || '—'}
                            </td>
                            <td className="py-1.5 px-1.5 font-mono font-semibold text-slate-900 text-right whitespace-nowrap">
                              {emp.salario !== undefined && emp.salario !== null
                                ? formatSalario(emp.salario)
                                : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 text-slate-700 text-center whitespace-nowrap">
                              {formatDate(emp.data_admissao)}
                            </td>
                            <td className="py-1.5 px-1.5 text-center whitespace-nowrap">
                              <span
                                className={`font-semibold uppercase text-[10px] ${
                                  emp.situacao === 'ativo' ? 'text-emerald-700' : 'text-slate-500'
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
              <div className="pt-4 border-t border-slate-300 flex items-center justify-between text-[10px] text-slate-500">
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
