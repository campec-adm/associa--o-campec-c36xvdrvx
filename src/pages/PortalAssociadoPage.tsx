import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  User,
  ShieldCheck,
  Calendar,
  FileText,
  FileEdit,
  ArrowRight,
  LogOut,
  AlertCircle,
  Loader2,
  Lock,
  Building,
  CheckCircle2,
  ChevronRight,
  Sparkles,
  UserMinus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatCpf, normalizeCpf, isValidCpf } from '@/lib/cpf'
import { getCategoriaLabel } from '@/lib/constants/categories'
import { identificarAssociadoPortal } from '@/services/portalServices'
import { PortalAgendamentoModal } from '@/components/portal/PortalAgendamentoModal'
import { PortalRequerimentoBeneficioModal } from '@/components/portal/PortalRequerimentoBeneficioModal'
import { PortalAtualizacaoCadastralModal } from '@/components/portal/PortalAtualizacaoCadastralModal'
import { PortalSolicitarExclusaoModal } from '@/components/portal/PortalSolicitarExclusaoModal'
import { BenefitRequestTipo } from '@/types/association'

export default function PortalAssociadoPage() {
  // Estado da Identificação
  const [cpf, setCpf] = useState('')
  const [dtanasc, setDtanasc] = useState('')
  const [identificando, setIdentificando] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Estado do Associado Identificado
  // Contém nome, cpf, categoria, adimplência, e agora telefone/email para edição no agendamento
  const [session, setSession] = useState<{
    member: {
      id: string
      nome: string
      cpf: string
      categoria: number
      adesao?: string
      telefone?: string
      email?: string
    }
    adimplencia: {
      isAdimplente: boolean
      atrasadosCount: number
      pendentesCount: number
    }
  } | null>(null)

  // Modais de ações do portal
  const [agendamentoOpen, setAgendamentoOpen] = useState(false)
  const [beneficioOpen, setBeneficioOpen] = useState(false)
  const [beneficioTipo, setBeneficioTipo] = useState<
    'funeral_conjuge' | 'natalidade' | 'solidariedade'
  >('funeral_conjuge')
  const [atualizacaoOpen, setAtualizacaoOpen] = useState(false)
  const [exclusaoOpen, setExclusaoOpen] = useState(false)
  // Submissão do login leve
  const handleIdentificar = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    const clean = normalizeCpf(cpf)
    if (!clean || clean.length !== 11 || !isValidCpf(clean)) {
      setErrorMessage('Informe um CPF válido com 11 dígitos.')
      return
    }

    if (!dtanasc) {
      setErrorMessage('Informe a data de nascimento.')
      return
    }

    setIdentificando(true)
    try {
      const res = await identificarAssociadoPortal(clean, dtanasc)
      if (res.success && res.member && res.adimplencia) {
        setSession({
          member: res.member,
          adimplencia: res.adimplencia,
        })
      } else {
        setErrorMessage(res.error || 'Dados não conferem com nenhum associado ativo.')
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Dados não conferem com nenhum associado ativo.'
      setErrorMessage(msg)
    } finally {
      setIdentificando(false)
    }
  }

  // Sair da sessão
  const handleLogout = () => {
    setSession(null)
    setCpf('')
    setDtanasc('')
    setErrorMessage(null)
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between text-slate-800">
      {/* Topo Institucional Limpo */}
      <header className="border-b border-slate-200 bg-white sticky top-0 z-30 shadow-sm">
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-800 text-white font-bold shadow-sm">
              S
            </span>
            <div>
              <span className="font-extrabold text-teal-900 tracking-tight text-base sm:text-lg block leading-none">
                CAMPEC
              </span>
              <span className="text-[11px] text-slate-500 font-medium">Portal do Associado</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {session ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className="text-slate-600 hover:text-red-600 hover:bg-red-50 text-xs gap-1.5"
              >
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline">Encerrar Autoatendimento</span>
                <span className="sm:hidden">Sair</span>
              </Button>
            ) : (
              <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-3 py-1.5 rounded-full flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-teal-700" />
                Autoatendimento Seguro
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Conteúdo Central */}
      <main className="max-w-6xl mx-auto px-4 py-8 flex-1 w-full">
        {!session ? (
          /* ================= TELA DE IDENTIFICAÇÃO ================= */
          <div className="max-w-lg mx-auto space-y-6 pt-4">
            {/* Card de Acesso ao Guia do Auxílio Funeral */}
            <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-900 to-[#0F3A4D] text-white p-4 shadow-sm">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 border border-teal-400/30 px-2 py-0.5 text-[10px] font-bold text-teal-200 uppercase tracking-wider">
                  <ShieldCheck className="h-3 w-3 text-teal-300" />
                  <span>Orientações aos Familiares</span>
                </div>
                <h4 className="text-sm font-bold text-white">
                  Auxílio Funeral do Titular (Icatu Seguros)
                </h4>
                <p className="text-xs text-teal-100 leading-relaxed">
                  Página pública com a ordem de beneficiários (Art. 792 do Código Civil),
                  formulários oficiais para download e documentos exigidos.
                </p>
                <div className="pt-1">
                  <Link
                    to="/auxilio-funeral"
                    className="inline-flex items-center gap-1 text-xs font-bold text-teal-200 hover:text-white hover:underline"
                  >
                    <span>Consultar orientações do Auxílio Funeral</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            <div className="text-center space-y-2">
              <div className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-800 text-white shadow-md mx-auto">
                <ShieldCheck className="h-8 w-8" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">
                Acesse o Portal do Associado
              </h1>
              <p className="text-sm text-slate-600 max-w-sm mx-auto">
                Realize agendamentos, requeira auxílios e solicite atualização cadastral diretamente
                pela internet.
              </p>
            </div>

            <Card className="border-teal-100 bg-white shadow-lg">
              <CardHeader className="border-b border-slate-100 pb-4">
                <CardTitle className="text-base font-bold text-slate-900">
                  Identificação do Titular
                </CardTitle>
                <CardDescription className="text-xs text-slate-500">
                  Informe os dados cadastrados na ficha da Associação para validação automática.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-6">
                <form onSubmit={handleIdentificar} className="space-y-4">
                  {/* CPF */}
                  <div>
                    <label
                      htmlFor="portal-cpf"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      CPF do Titular <span className="text-red-500">*</span>
                    </label>
                    <Input
                      id="portal-cpf"
                      type="text"
                      inputMode="numeric"
                      placeholder="000.000.000-00"
                      value={formatCpf(cpf)}
                      onChange={(e) => {
                        const clean = normalizeCpf(e.target.value)
                        setCpf(clean.slice(0, 11))
                        if (errorMessage) setErrorMessage(null)
                      }}
                      maxLength={14}
                      autoFocus
                      required
                      className="h-11 text-sm font-semibold tracking-wider text-slate-900 placeholder:text-slate-400"
                    />
                  </div>

                  {/* Data de Nascimento */}
                  <div>
                    <label
                      htmlFor="portal-dtanasc"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Data de Nascimento <span className="text-red-500">*</span>
                    </label>
                    <Input
                      id="portal-dtanasc"
                      type="date"
                      value={dtanasc}
                      onChange={(e) => {
                        setDtanasc(e.target.value)
                        if (errorMessage) setErrorMessage(null)
                      }}
                      required
                      className="h-11 text-sm text-slate-900"
                    />
                    <p className="text-[11px] text-slate-400 mt-1">
                      Conforme registrada na sua ficha associativa.
                    </p>
                  </div>

                  {errorMessage && (
                    <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                      <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    disabled={identificando || !cpf || !dtanasc}
                    className="w-full h-11 bg-teal-800 hover:bg-teal-900 text-white font-semibold shadow"
                  >
                    {identificando ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Validando dados...
                      </>
                    ) : (
                      'Entrar no Portal'
                    )}
                  </Button>

                  <div className="pt-2">
                    <p className="text-[11px] text-center text-slate-400">
                      🔒 Acesso seguro sem senha. Por privacidade, nenhuma informação sensível é
                      exibida nesta página.
                    </p>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        ) : (
          /* ================= PAINEL APÓS IDENTIFICAÇÃO ================= */
          <div className="space-y-6">
            {/* Cartão de Resumo Enxuto (SOMENTE nome, categoria e adimplência) */}
            <Card className="border-teal-200 bg-white shadow-md overflow-hidden">
              <div className="h-2 bg-gradient-to-r from-teal-800 via-teal-700 to-emerald-600" />
              <CardContent className="p-5 sm:p-6">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-800 text-white shadow-sm shrink-0">
                      <User className="h-6 w-6" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                          {session.member.nome}
                        </h2>
                        {session.adimplencia.isAdimplente ? (
                          <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-xs">
                            🟢 Adimplente (Em dia)
                          </Badge>
                        ) : (
                          <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-xs">
                            🟡 Mensalidade em aberto ({session.adimplencia.atrasadosCount} pend.)
                          </Badge>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>
                          CPF:{' '}
                          <strong className="font-mono">{formatCpf(session.member.cpf)}</strong>
                        </span>
                        <span>•</span>
                        <span>
                          Categoria:{' '}
                          <strong className="text-slate-800">
                            {getCategoriaLabel(session.member.categoria)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleLogout}
                    className="border-slate-300 text-xs font-semibold hover:bg-slate-50"
                  >
                    <LogOut className="mr-1.5 h-3.5 w-3.5" />
                    Sair / Trocar Titular
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Grid de Serviços Disponíveis */}
            <div className="space-y-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900">Serviços do Autoatendimento</h3>
                <p className="text-xs text-slate-500">
                  Selecione uma das opções abaixo para realizar agendamentos ou solicitações online.
                </p>
              </div>

              {/* Destaque Informativo: Auxílio Funeral do Titular */}
              <div className="rounded-xl border border-teal-200 bg-gradient-to-r from-teal-900 to-[#0F3A4D] text-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300 block">
                    Orientações aos Familiares e Interessados
                  </span>
                  <h4 className="text-sm font-bold text-white">
                    Auxílio Funeral do Titular (Icatu Seguros)
                  </h4>
                  <p className="text-xs text-teal-100 leading-relaxed">
                    Acesse a página pública com a ordem de beneficiários (Artigo 792 do Código
                    Civil), formulários oficiais e documentação.
                  </p>
                </div>
                <Link to="/auxilio-funeral" className="shrink-0">
                  <Button
                    size="sm"
                    className="bg-white text-teal-950 hover:bg-teal-50 text-xs font-bold gap-1 shadow-xs"
                  >
                    <span>Ver Orientações</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {/* CARD 1: Agendamento de Serviços */}
                <Card
                  onClick={() => setAgendamentoOpen(true)}
                  className="group relative cursor-pointer border-slate-200 bg-white shadow-sm hover:border-teal-600 hover:shadow-md transition-all duration-150 flex flex-col justify-between"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                        <Calendar className="h-6 w-6" />
                      </div>
                      <div className="rounded-full bg-teal-50 p-2 text-teal-800 group-hover:bg-teal-800 group-hover:text-white transition-colors">
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                    <CardTitle className="pt-2 text-base font-bold text-slate-900">
                      Agendar Serviços
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Advogado, Pilates e Massoterapia
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-slate-600">
                      Consulte a agenda dos profissionais e reserve seu atendimento diretamente pela
                      internet. O agendamento cai na fila da recepção com confirmação em tela.
                    </p>
                    <div className="mt-4 flex items-center text-xs font-semibold text-teal-800">
                      <span>Agendar agora</span>
                      <ChevronRight className="ml-1 h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 2: Requerimento de Benefícios */}
                <Card
                  onClick={() => {
                    setBeneficioTipo('funeral_conjuge')
                    setBeneficioOpen(true)
                  }}
                  className="group relative cursor-pointer border-slate-200 bg-white shadow-sm hover:border-teal-600 hover:shadow-md transition-all duration-150 flex flex-col justify-between"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                        <FileText className="h-6 w-6" />
                      </div>
                      <div className="rounded-full bg-teal-50 p-2 text-teal-800 group-hover:bg-teal-800 group-hover:text-white transition-colors">
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                    <CardTitle className="pt-2 text-base font-bold text-slate-900">
                      Requerer Benefício
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Funeral Cônjuge, Natalidade e Solidariedade
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-slate-600">
                      Envie seu requerimento de auxílio com envio de documentos com marca
                      d&apos;água e assinatura digital. O pedido entra na fila de triagem da equipe.
                    </p>
                    <div className="mt-4 flex items-center text-xs font-semibold text-teal-800">
                      <span>Preencher requerimento</span>
                      <ChevronRight className="ml-1 h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 3: Atualização Cadastral */}
                <Card
                  onClick={() => setAtualizacaoOpen(true)}
                  className="group relative cursor-pointer border-slate-200 bg-white shadow-sm hover:border-teal-600 hover:shadow-md transition-all duration-150 flex flex-col justify-between"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-800 text-white shadow-sm">
                        <FileEdit className="h-6 w-6" />
                      </div>
                      <div className="rounded-full bg-teal-50 p-2 text-teal-800 group-hover:bg-teal-800 group-hover:text-white transition-colors">
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                    <CardTitle className="pt-2 text-base font-bold text-slate-900">
                      Atualização Cadastral
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Alteração de dados e inclusão de dependentes
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-slate-600">
                      Mantenha seu telefone, endereço e dependentes em dia. Por segurança, sua
                      solicitação segue para a fila de análise da equipe antes de ser homologada.
                    </p>
                    <div className="mt-4 flex items-center text-xs font-semibold text-teal-800">
                      <span>Solicitar atualização</span>
                      <ChevronRight className="ml-1 h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </CardContent>
                </Card>

                {/* CARD 4: Solicitar Exclusão */}
                <Card
                  onClick={() => setExclusaoOpen(true)}
                  className="group relative cursor-pointer border-red-200 bg-white shadow-sm hover:border-red-600 hover:shadow-md transition-all duration-150 flex flex-col justify-between"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-700 text-white shadow-sm">
                        <UserMinus className="h-6 w-6" />
                      </div>
                      <div className="rounded-full bg-red-50 p-2 text-red-700 group-hover:bg-red-700 group-hover:text-white transition-colors">
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                    <CardTitle className="pt-2 text-base font-bold text-slate-900">
                      Solicitar Exclusão
                    </CardTitle>
                    <CardDescription className="text-xs text-slate-500">
                      Desfiliação do quadro associativo
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="text-xs text-slate-600">
                      Inicie o pedido de desfiliação. O sistema realiza verificações automáticas de
                      mensalidades e processos jurídicos e encaminha para conferência e homologação
                      da Diretoria.
                    </p>
                    <div className="mt-4 flex items-center text-xs font-semibold text-red-700">
                      <span>Solicitar desfiliação</span>
                      <ChevronRight className="ml-1 h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                    </div>
                  </CardContent>
                </Card>
              </div>
            </div>

            {/* Aviso de Privacidade e Segurança */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500 space-y-1">
              <div className="flex items-center gap-2 font-semibold text-slate-700">
                <Lock className="h-4 w-4 text-teal-700" />
                <span>Segurança e Privacidade dos seus Dados</span>
              </div>
              <p>
                Este portal público foi projetado para preservar seu sigilo: nenhum endereço,
                telefone, dado bancário ou lista prévia de dependentes é visível nesta tela. Todas
                as solicitações passam pela triagem de nossos atendentes.
              </p>
            </div>
          </div>
        )}
      </main>

      {/* Rodapé Institucional */}
      <footer className="border-t border-slate-200 bg-white py-4 mt-8">
        <div className="max-w-6xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>SACCAMPEC — Associação Beneficente dos Funcionários Públicos</span>
            <span className="hidden sm:inline">•</span>
            <Link to="/auxilio-funeral" className="text-teal-700 hover:underline">
              Orientações do Auxílio Funeral
            </Link>
          </div>
          <span>Portal do Associado • Versão 0.0.247</span>
        </div>
      </footer>

      {/* Modais de Ação */}
      {session && (
        <>
          <PortalAgendamentoModal
            isOpen={agendamentoOpen}
            onClose={() => setAgendamentoOpen(false)}
            member={session.member}
          />

          <PortalRequerimentoBeneficioModal
            isOpen={beneficioOpen}
            onClose={() => setBeneficioOpen(false)}
            member={session.member}
            initialTipo={beneficioTipo}
          />

          <PortalAtualizacaoCadastralModal
            isOpen={atualizacaoOpen}
            onClose={() => setAtualizacaoOpen(false)}
            member={session.member}
          />

          <PortalSolicitarExclusaoModal
            open={exclusaoOpen}
            onOpenChange={setExclusaoOpen}
            member={session.member}
          />
        </>
      )}
    </div>
  )
}
