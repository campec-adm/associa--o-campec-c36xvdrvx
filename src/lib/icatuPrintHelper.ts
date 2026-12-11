import { DedicatedPrintOptions, printDedicatedHtml } from '@/lib/printHelper'
import { SACCAMPEC_INFO } from '@/services/benefitRequests'
import { BenefitRequest, IcatuFormsData } from '@/types/association'
import { formatCpf } from '@/lib/cpf'
import { formatarDataNascimento } from '@/lib/dataNascimento'

/**
 * Gera o documento HTML para impressão A4 dos 3 formulários oficiais Icatu
 * 1. Aviso de Sinistro
 * 2. Declaração de Herdeiros Legais
 * 3. Autorização de Pagamento PF
 */
export async function printIcatuDedicatedForms(
  request: BenefitRequest,
  options?: Partial<DedicatedPrintOptions>,
) {
  const reqData = request.icatu_dados_json || ({} as IcatuFormsData)
  const sinistro = reqData.sinistro || {}
  const herdeiros = reqData.herdeiros || {}
  const pagamento = reqData.pagamento || {}

  const titularNome = request.member_nome || ''
  const titularCpf = request.member_cpf || ''
  const titularDtaNasc = request.member_dtanasc
    ? formatarDataNascimento(request.member_dtanasc)
    : '—'
  const dataFalecimento = request.data_falecimento
    ? new Date(request.data_falecimento + 'T00:00:00').toLocaleDateString('pt-BR')
    : request.data_fato
      ? new Date(request.data_fato + 'T00:00:00').toLocaleDateString('pt-BR')
      : '—'

  const listaHerdeiros = Array.isArray(herdeiros.herdeiros) ? herdeiros.herdeiros : []

  // Preencher até 4 linhas para respeitar o padrão visual do PDF Icatu
  const herdeirosRows: Array<{ nome: string; parentesco: string; dtaNasc: string }> = []
  for (let i = 0; i < Math.max(4, listaHerdeiros.length); i++) {
    const item = listaHerdeiros[i]
    herdeirosRows.push({
      nome: item?.nome || '',
      parentesco: item?.parentesco || '',
      dtaNasc: item?.dataNascimento || '',
    })
  }

  const html = `
    <div class="print-container">
      <style>
        .icatu-page {
          page-break-after: always;
          font-family: Arial, sans-serif;
          font-size: 11px;
          color: #0f172a;
          line-height: 1.35;
          padding-bottom: 20px;
        }
        .icatu-page:last-child {
          page-break-after: avoid;
        }
        .icatu-top-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          border-bottom: 2px solid #0284c7;
          padding-bottom: 8px;
          margin-bottom: 12px;
        }
        .icatu-badge-tag {
          font-size: 10px;
          font-weight: bold;
          background: #e0f2fe;
          color: #0369a1;
          padding: 2px 8px;
          border-radius: 4px;
          display: inline-block;
          margin-bottom: 4px;
        }
        .icatu-page-title {
          font-size: 16px;
          font-weight: 800;
          color: #0c4a6e;
          margin: 0;
          text-transform: uppercase;
        }
        .icatu-sub {
          font-size: 10px;
          color: #64748b;
          margin: 2px 0 0;
        }
        .icatu-section {
          background: #f8fafc;
          border: 1px solid #cbd5e1;
          border-radius: 6px;
          padding: 8px 10px;
          margin-bottom: 10px;
        }
        .icatu-section-title {
          font-size: 11px;
          font-weight: 800;
          color: #0369a1;
          text-transform: uppercase;
          border-bottom: 1px solid #e2e8f0;
          padding-bottom: 4px;
          margin-bottom: 6px;
          letter-spacing: 0.3px;
        }
        .icatu-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px 12px;
        }
        .icatu-grid-3 {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          gap: 6px 12px;
        }
        .icatu-grid-4 {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr 1fr;
          gap: 6px 12px;
        }
        .icatu-field {
          margin-bottom: 2px;
        }
        .icatu-label {
          font-size: 9px;
          font-weight: bold;
          color: #475569;
          text-transform: uppercase;
          display: block;
        }
        .icatu-val {
          font-size: 11px;
          font-weight: 600;
          color: #0f172a;
          word-break: break-word;
        }
        .icatu-val.mono {
          font-family: monospace;
        }
        .icatu-table {
          width: 100%;
          border-collapse: collapse;
          margin-top: 4px;
          font-size: 10px;
        }
        .icatu-table th {
          background: #e2e8f0;
          color: #1e293b;
          font-weight: bold;
          text-align: left;
          padding: 4px 6px;
          border: 1px solid #cbd5e1;
        }
        .icatu-table td {
          padding: 4px 6px;
          border: 1px solid #cbd5e1;
          background: #ffffff;
        }
        .icatu-legal-box {
          font-size: 8.5px;
          line-height: 1.25;
          color: #475569;
          background: #f1f5f9;
          border: 1px dashed #cbd5e1;
          border-radius: 4px;
          padding: 6px 8px;
          margin-top: 8px;
          margin-bottom: 8px;
          text-align: justify;
        }
        .icatu-sign-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 20px;
          margin-top: 24px;
          padding-top: 10px;
        }
        .icatu-sign-box {
          text-align: center;
        }
        .icatu-sign-line {
          border-top: 1px solid #0f172a;
          padding-top: 4px;
          font-size: 10px;
          font-weight: bold;
          color: #0f172a;
        }
        .icatu-sign-sub {
          font-size: 8.5px;
          color: #64748b;
        }
      </style>

      <!-- ========================================== -->
      <!-- PÁGINA 1: AVISO DE SINISTRO (ICATU SEGUROS) -->
      <!-- ========================================== -->
      <div class="icatu-page">
        <div class="icatu-top-header">
          <div>
            <span class="icatu-badge-tag">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
            <h1 class="icatu-page-title">Aviso de Sinistro</h1>
            <p class="icatu-sub">Operado via SACCAMPEC (Associação Beneficente dos Policiais Militares) &bull; Protocolo: <strong>${request.id}</strong></p>
          </div>
          <div style="text-align: right;">
            <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
            <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V4 (JUNHO/25)</div>
          </div>
        </div>

        <!-- 1. Dados do participante/segurado titular -->
        <div class="icatu-section">
          <div class="icatu-section-title">1. Dados do Participante / Segurado (Falecido)</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${titularNome}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF (somente números):</span>
              <span class="icatu-val mono">${formatCpf(titularCpf)}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Data de Nascimento:</span>
              <span class="icatu-val">${titularDtaNasc}</span>
            </div>
          </div>
        </div>

        <!-- Cobertura Acionada -->
        <div class="icatu-section">
          <div class="icatu-section-title">2. Cobertura Acionada Conforme Certificado</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Cobertura:</span>
              <span class="icatu-val">${sinistro.cobertura || 'Morte Natural'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Data da Ocorrência:</span>
              <span class="icatu-val">${dataFalecimento}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Plano / Certificado:</span>
              <span class="icatu-val">Auxílio Funeral Titular SACCAMPEC</span>
            </div>
          </div>
        </div>

        <!-- Dados do Solicitante -->
        <div class="icatu-section">
          <div class="icatu-section-title">3. Dados do Solicitante (Preenchido por não ser o participante)</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Qualificação do Solicitante:</span>
              <span class="icatu-val">${sinistro.solicitanteTipo || 'Beneficiário'} (${sinistro.solicitanteParentesco || 'Herdeiro/Familiar'})</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${sinistro.solicitanteNome || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF:</span>
              <span class="icatu-val mono">${sinistro.solicitanteCpf ? formatCpf(sinistro.solicitanteCpf) : '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Telefone:</span>
              <span class="icatu-val">${sinistro.solicitanteTelefone || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Celular:</span>
              <span class="icatu-val">${sinistro.solicitanteCelular || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">E-mail:</span>
              <span class="icatu-val">${sinistro.solicitanteEmail || '—'}</span>
            </div>
          </div>
        </div>

        <!-- Dados do Sinistro -->
        <div class="icatu-section">
          <div class="icatu-section-title">4. Dados do Sinistro e Circunstâncias</div>
          <div class="icatu-field" style="margin-bottom: 6px;">
            <span class="icatu-label">Descrição legível de como ocorreu o sinistro e providências tomadas:</span>
            <div class="icatu-val" style="font-weight: normal; background: #ffffff; padding: 6px; border: 1px solid #e2e8f0; border-radius: 4px;">
              ${sinistro.descricaoOcorrencia || request.descricao_fato || 'Falecimento do associado titular e abertura dos procedimentos funerários e de amparo assistencial.'}
            </div>
          </div>
          <div class="icatu-grid-2">
            <div class="icatu-field">
              <span class="icatu-label">Houve intervenção policial?</span>
              <span class="icatu-val">${sinistro.houveIntervencaoPolicial ? `Sim (${sinistro.intervencaoTipo || 'Intervenção relatada'})` : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Houve inquérito policial?</span>
              <span class="icatu-val">${sinistro.houveInqueritoPolicial ? `Sim (Delegacia: ${sinistro.inqueritoDelegacia || '—'})` : 'Não'}</span>
            </div>
          </div>
        </div>

        <!-- Dados do Responsável Legal se houver -->
        <div class="icatu-section">
          <div class="icatu-section-title">5. Dados do Responsável / Representante Legal (Caso necessário)</div>
          <div class="icatu-grid-4">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${sinistro.responsavelNome || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF:</span>
              <span class="icatu-val mono">${sinistro.responsavelCpf ? formatCpf(sinistro.responsavelCpf) : '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Grau Parentesco/Afinidade:</span>
              <span class="icatu-val">${sinistro.responsavelParentesco || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Telefone / E-mail:</span>
              <span class="icatu-val">${sinistro.responsavelTelefone || sinistro.responsavelEmail || '—'}</span>
            </div>
          </div>
        </div>

        <div class="icatu-legal-box">
          Autorizo, na qualidade de Participante/Segurado/Beneficiário/Representante Legal, os médicos, hospitais e laboratórios a prestarem todas as informações solicitadas pela área médica da Icatu. Estou ciente de que o tratamento dos dados pessoais informados no presente documento será realizado em conformidade com toda a legislação aplicável sobre privacidade e proteção de dados, incluindo a LGPD.
        </div>

        <div style="font-size: 10px; margin-top: 6px;">
          <strong>Local:</strong> ${sinistro.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
          <strong>Data:</strong> ${sinistro.dataAssinatura ? new Date(sinistro.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
        </div>

        <div class="icatu-sign-grid">
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">${sinistro.solicitanteNome || titularNome}</div>
            <div class="icatu-sign-sub">Assinatura do Participante / Segurado / Beneficiário</div>
          </div>
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">${sinistro.responsavelNome || 'Responsável Legal (quando aplicável)'}</div>
            <div class="icatu-sign-sub">Assinatura do Responsável Legal (caso necessário)</div>
          </div>
        </div>
      </div>

      <!-- ======================================================= -->
      <!-- PÁGINA 2: DECLARAÇÃO DE HERDEIROS LEGAIS (ICATU SEGUROS) -->
      <!-- ======================================================= -->
      <div class="icatu-page">
        <div class="icatu-top-header">
          <div>
            <span class="icatu-badge-tag">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
            <h1 class="icatu-page-title">Declaração de Herdeiros Legais</h1>
            <p class="icatu-sub">Identificação oficial de herdeiros e dependentes &bull; Protocolo: <strong>${request.id}</strong></p>
          </div>
          <div style="text-align: right;">
            <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
            <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V3</div>
          </div>
        </div>

        <!-- 1. Participante e Situação Civil / Familiar -->
        <div class="icatu-section">
          <div class="icatu-section-title">1. Dados do Participante/Segurado e Situação Civil</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${titularNome}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF (somente números):</span>
              <span class="icatu-val mono">${formatCpf(titularCpf)}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Ramo do Contrato:</span>
              <span class="icatu-val">${herdeiros.ramo || 'Vida'}</span>
            </div>
          </div>

          <div class="icatu-grid-3" style="margin-top: 6px;">
            <div class="icatu-field">
              <span class="icatu-label">Estado Civil:</span>
              <span class="icatu-val">${herdeiros.estadoCivil || 'Casado(a)'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Deixou Companheiro(a)?</span>
              <span class="icatu-val">${herdeiros.deixouCompanheiro ? `Sim (Início: ${herdeiros.dataInicioUniao || '—'})` : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Nome do Cônjuge/Companheiro(a):</span>
              <span class="icatu-val">${herdeiros.nomeConjugeCompanheiro || '—'}</span>
            </div>
          </div>

          <div class="icatu-grid-4" style="margin-top: 6px;">
            <div class="icatu-field">
              <span class="icatu-label">Deixou Bens Particulares?</span>
              <span class="icatu-val">${herdeiros.deixouBensParticulares ? 'Sim' : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Deixou Filhos?</span>
              <span class="icatu-val">${herdeiros.deixouFilhos ? `Sim (Total: ${herdeiros.quantidadeFilhos || '—'})` : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Deixou Mãe Viva?</span>
              <span class="icatu-val">${herdeiros.deixouMaeViva ? 'Sim' : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Deixou Pai Vivo?</span>
              <span class="icatu-val">${herdeiros.deixouPaiVivo ? 'Sim' : 'Não'}</span>
            </div>
          </div>
        </div>

        <!-- 2. Tabela de herdeiros legais -->
        <div class="icatu-section">
          <div class="icatu-section-title">2. Dados dos Herdeiros Legais Cadastrados</div>
          <table class="icatu-table">
            <thead>
              <tr>
                <th style="width: 50%;">Nome Completo</th>
                <th style="width: 30%;">Grau de Parentesco / Afinidade</th>
                <th style="width: 20%;">Data de Nascimento</th>
              </tr>
            </thead>
            <tbody>
              ${herdeirosRows
                .map(
                  (h) => `
                <tr>
                  <td>${h.nome || '&nbsp;'}</td>
                  <td>${h.parentesco || '&nbsp;'}</td>
                  <td>${h.dtaNasc || '&nbsp;'}</td>
                </tr>
              `,
                )
                .join('')}
            </tbody>
          </table>
        </div>

        <!-- 3. Responsável pelas informações declaradas -->
        <div class="icatu-section">
          <div class="icatu-section-title">3. Dados do Responsável pelas Informações Declaradas</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${herdeiros.responsavelNome || sinistro.solicitanteNome || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF (somente números):</span>
              <span class="icatu-val mono">${herdeiros.responsavelCpf ? formatCpf(herdeiros.responsavelCpf) : sinistro.solicitanteCpf ? formatCpf(sinistro.solicitanteCpf) : '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Telefone:</span>
              <span class="icatu-val">${herdeiros.responsavelTelefone || sinistro.solicitanteTelefone || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">E-mail:</span>
              <span class="icatu-val">${herdeiros.responsavelEmail || sinistro.solicitanteEmail || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Grau de Parentesco / Afinidade:</span>
              <span class="icatu-val">${herdeiros.responsavelParentesco || 'Outro / Solicitante'}</span>
            </div>
          </div>
        </div>

        <div class="icatu-legal-box">
          Declaro expressamente perante a Icatu, sob a pena de responder civil e criminalmente pela inveracidade das informações prestadas, que a(s) pessoa(s) identificada(s) acima é(são) o(s) único(s) Herdeiro(s) Legal(is) do participante/segurado, devendo receber a indenização da Previdência/Seguro, nos termos do(s) certificado(s) ou apólice(s)/proposta(s) em referência.
        </div>

        <div style="font-size: 10px; margin-top: 6px;">
          <strong>Local:</strong> ${herdeiros.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
          <strong>Data:</strong> ${herdeiros.dataAssinatura ? new Date(herdeiros.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
        </div>

        <div class="icatu-sign-grid">
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">${herdeiros.responsavelNome || sinistro.solicitanteNome || 'Responsável Legal'}</div>
            <div class="icatu-sign-sub">Assinatura do Representante / Responsável Legal (reconhecer firma se exigido)</div>
          </div>
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">Assinatura da Testemunha</div>
            <div class="icatu-sign-sub">Testemunha (com firma reconhecida na assinatura a rogo)</div>
          </div>
        </div>
      </div>

      <!-- ============================================================== -->
      <!-- PÁGINA 3: AUTORIZAÇÃO DE PAGAMENTO PESSOA FÍSICA (ICATU SEGUROS) -->
      <!-- ============================================================== -->
      <div class="icatu-page">
        <div class="icatu-top-header">
          <div>
            <span class="icatu-badge-tag">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
            <h1 class="icatu-page-title">Autorização de Pagamento PF</h1>
            <p class="icatu-sub">Instrução de crédito e quitação &bull; Protocolo: <strong>${request.id}</strong></p>
          </div>
          <div style="text-align: right;">
            <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
            <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V7 (MAR/26)</div>
          </div>
        </div>

        <!-- 1. Participante Sinistrado -->
        <div class="icatu-section">
          <div class="icatu-section-title">1. Dados do Participante / Segurado Sinistrado</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${titularNome}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">CPF (somente números):</span>
              <span class="icatu-val mono">${formatCpf(titularCpf)}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Proposta / Certificado:</span>
              <span class="icatu-val">${pagamento.liberarReservaCertificados || 'Auxílio Funeral Titular SACCAMPEC'}</span>
            </div>
          </div>
        </div>

        <!-- 2. Dados do Beneficiário e Residência -->
        <div class="icatu-section">
          <div class="icatu-section-title">2. Dados do Beneficiário e Declaração de Residência</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Nome Completo:</span>
              <span class="icatu-val">${pagamento.beneficiarioNome || sinistro.solicitanteNome || '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Data de Nascimento:</span>
              <span class="icatu-val">${pagamento.beneficiarioDataNasc ? new Date(pagamento.beneficiarioDataNasc + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Afinidade / Parentesco:</span>
              <span class="icatu-val">${pagamento.beneficiarioAfinidade || 'Herdeiro / Beneficiário'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Nacionalidade:</span>
              <span class="icatu-val">${pagamento.beneficiarioNacionalidade || 'Brasileira'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Residente no Brasil?</span>
              <span class="icatu-val">${pagamento.beneficiarioResidenteBrasil !== false ? 'Sim' : 'Não'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">E-mail:</span>
              <span class="icatu-val">${pagamento.beneficiarioEmail || sinistro.solicitanteEmail || '—'}</span>
            </div>
          </div>

          <div class="icatu-field" style="margin-top: 6px;">
            <span class="icatu-label">Endereço Completo para Prova de Residência:</span>
            <span class="icatu-val">
              ${pagamento.endereco || request.member_endereco || '—'}
              ${pagamento.numero ? `, nº ${pagamento.numero}` : ''}
              ${pagamento.complemento ? ` (${pagamento.complemento})` : ''}
              ${pagamento.bairro ? ` - Bairro: ${pagamento.bairro}` : ''}
              ${pagamento.cidade ? ` - ${pagamento.cidade}` : ''}
              ${pagamento.uf ? `/${pagamento.uf}` : ''}
              ${pagamento.cep ? ` - CEP: ${pagamento.cep}` : ''}
            </span>
          </div>
        </div>

        <!-- 3. Dados Bancários para Crédito -->
        <div class="icatu-section">
          <div class="icatu-section-title">3. Dados Bancários do Beneficiário (Crédito em Conta)</div>
          <div class="icatu-grid-3">
            <div class="icatu-field">
              <span class="icatu-label">Banco:</span>
              <span class="icatu-val">${pagamento.bancoNumeroNome || request.banco || 'Não informado'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Agência:</span>
              <span class="icatu-val">${pagamento.agenciaDigito || request.agencia || 'Não informada'}</span>
            </div>
            <div class="icatu-field">
              <span class="icatu-label">Conta Corrente / Poupança:</span>
              <span class="icatu-val mono">${pagamento.contaNumeroDv || (request.conta ? `${request.conta}${request.dgconta ? `-${request.dgconta}` : ''}` : 'Não informada')} (${pagamento.tipoConta === 'poupanca' ? 'Poupança' : 'Corrente'})</span>
            </div>
          </div>
          <div style="font-size: 8.5px; color: #475569; margin-top: 4px;">
            * O crédito somente será realizado na conta do próprio participante ou beneficiário. Não serão aceitas contas de terceiros ou PJ.
          </div>
        </div>

        <div class="icatu-legal-box">
          Nesse sentido, após realização do pagamento no valor contratado e na forma acima por mim escolhida, outorgo à Icatu quitação plena, geral, irrestrita e irrevogável do valor recebido, para nada mais reclamar, a que título e em que tempo for, isentando-a de qualquer responsabilidade no cumprimento de minha solicitação.
        </div>

        <div style="font-size: 10px; margin-top: 6px;">
          <strong>Local:</strong> ${pagamento.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
          <strong>Data:</strong> ${pagamento.dataAssinatura ? new Date(pagamento.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
        </div>

        <div class="icatu-sign-grid">
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">${pagamento.beneficiarioNome || sinistro.solicitanteNome || titularNome}</div>
            <div class="icatu-sign-sub">Assinatura do Participante / Segurado / Beneficiário</div>
          </div>
          <div class="icatu-sign-box">
            <div class="icatu-sign-line">${pagamento.responsavelNome || 'Responsável Legal (quando necessário)'}</div>
            <div class="icatu-sign-sub">Assinatura do Responsável Legal / Testemunha</div>
          </div>
        </div>
      </div>
    </div>
  `

  await printDedicatedHtml(html, {
    title: `Icatu_Auxilio_Funeral_${titularNome.replace(/\s+/g, '_')}`,
    orientation: 'portrait',
    singlePageA4: false,
    pageMargins: '8mm 10mm',
    ...options,
  })
}
