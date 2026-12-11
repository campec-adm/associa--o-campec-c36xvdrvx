import jsPDF from 'jspdf'
import html2canvas from 'html2canvas'
import { BenefitRequest, IcatuFormsData } from '@/types/association'
import { formatCpf } from '@/lib/cpf'
import { formatarDataNascimento } from '@/lib/dataNascimento'
import { SACCAMPEC_INFO } from '@/services/benefitRequests'

/**
 * Retorna o HTML de cada página isolada para renderização fiel do layout dos 3 formulários Icatu
 */
export function getIcatuPagesHtml(request: BenefitRequest): string[] {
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
  const herdeirosRows: Array<{ nome: string; parentesco: string; dtaNasc: string }> = []
  for (let i = 0; i < Math.max(4, listaHerdeiros.length); i++) {
    const item = listaHerdeiros[i]
    herdeirosRows.push({
      nome: item?.nome || '',
      parentesco: item?.parentesco || '',
      dtaNasc: item?.dataNascimento || '',
    })
  }

  // Estilos compartilhados aplicados a cada folha A4
  const sharedCss = `
    font-family: Arial, Helvetica, sans-serif;
    color: #0f172a;
    line-height: 1.35;
    background-color: #ffffff;
    box-sizing: border-box;
    padding: 24px 28px;
    width: 794px;
    min-height: 1120px;
  `

  // PÁGINA 1: Aviso de Sinistro
  const page1 = `
    <div class="icatu-page-content" style="${sharedCss}">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0284c7; padding-bottom: 8px; margin-bottom: 12px;">
        <div>
          <span style="font-size: 10px; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-bottom: 4px;">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
          <h1 style="font-size: 16px; font-weight: 800; color: #0c4a6e; margin: 0; text-transform: uppercase;">Aviso de Sinistro</h1>
          <p style="font-size: 10px; color: #64748b; margin: 2px 0 0;">Operado via SACCAMPEC (Associação Beneficente dos Policiais Militares) &bull; Protocolo: <strong>${request.id}</strong></p>
        </div>
        <div style="text-align: right;">
          <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
          <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V4 (JUNHO/25)</div>
        </div>
      </div>

      <!-- 1. Dados do participante/segurado titular -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">1. Dados do Participante / Segurado (Falecido)</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${titularNome}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF (somente números):</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${formatCpf(titularCpf)}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Data de Nascimento:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${titularDtaNasc}</span>
          </div>
        </div>
      </div>

      <!-- Cobertura Acionada -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">2. Cobertura Acionada Conforme Certificado</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Cobertura:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.cobertura || 'Morte Natural'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Data da Ocorrência:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${dataFalecimento}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Plano / Certificado:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">Auxílio Funeral Titular SACCAMPEC</span>
          </div>
        </div>
      </div>

      <!-- Dados do Solicitante -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">3. Dados do Solicitante (Preenchido por não ser o participante)</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Qualificação do Solicitante:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.solicitanteTipo || 'Beneficiário'} (${sinistro.solicitanteParentesco || 'Herdeiro/Familiar'})</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.solicitanteNome || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${sinistro.solicitanteCpf ? formatCpf(sinistro.solicitanteCpf) : '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Telefone:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.solicitanteTelefone || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Celular:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.solicitanteCelular || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">E-mail:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.solicitanteEmail || '—'}</span>
          </div>
        </div>
      </div>

      <!-- Dados do Sinistro -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">4. Dados do Sinistro e Circunstâncias</div>
        <div style="margin-bottom: 6px;">
          <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Descrição legível de como ocorreu o sinistro e providências tomadas:</span>
          <div style="font-size: 11px; font-weight: normal; background: #ffffff; padding: 6px; border: 1px solid #e2e8f0; border-radius: 4px; margin-top: 2px;">
            ${sinistro.descricaoOcorrencia || request.descricao_fato || 'Falecimento do associado titular e abertura dos procedimentos funerários e de amparo assistencial.'}
          </div>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Houve intervenção policial?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.houveIntervencaoPolicial ? `Sim (${sinistro.intervencaoTipo || 'Intervenção relatada'})` : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Houve inquérito policial?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.houveInqueritoPolicial ? `Sim (Delegacia: ${sinistro.inqueritoDelegacia || '—'})` : 'Não'}</span>
          </div>
        </div>
      </div>

      <!-- Dados do Responsável Legal se houver -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">5. Dados do Responsável / Representante Legal (Caso necessário)</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.responsavelNome || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${sinistro.responsavelCpf ? formatCpf(sinistro.responsavelCpf) : '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Grau Parentesco/Afinidade:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.responsavelParentesco || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Telefone / E-mail:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${sinistro.responsavelTelefone || sinistro.responsavelEmail || '—'}</span>
          </div>
        </div>
      </div>

      <div style="font-size: 8.5px; line-height: 1.25; color: #475569; background: #f1f5f9; border: 1px dashed #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-top: 8px; margin-bottom: 8px; text-align: justify;">
        Autorizo, na qualidade de Participante/Segurado/Beneficiário/Representante Legal, os médicos, hospitais e laboratórios a prestarem todas as informações solicitadas pela área médica da Icatu. Estou ciente de que o tratamento dos dados pessoais informados no presente documento será realizado em conformidade com toda a legislação aplicável sobre privacidade e proteção de dados, incluindo a LGPD.
      </div>

      <div style="font-size: 10px; margin-top: 6px;">
        <strong>Local:</strong> ${sinistro.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
        <strong>Data:</strong> ${sinistro.dataAssinatura ? new Date(sinistro.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; padding-top: 10px;">
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">${sinistro.solicitanteNome || titularNome}</div>
          <div style="font-size: 8.5px; color: #64748b;">Assinatura do Participante / Segurado / Beneficiário</div>
        </div>
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">${sinistro.responsavelNome || 'Responsável Legal (quando aplicável)'}</div>
          <div style="font-size: 8.5px; color: #64748b;">Assinatura do Responsável Legal (caso necessário)</div>
        </div>
      </div>
    </div>
  `

  // PÁGINA 2: Declaração de Herdeiros Legais
  const page2 = `
    <div class="icatu-page-content" style="${sharedCss}">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0284c7; padding-bottom: 8px; margin-bottom: 12px;">
        <div>
          <span style="font-size: 10px; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-bottom: 4px;">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
          <h1 style="font-size: 16px; font-weight: 800; color: #0c4a6e; margin: 0; text-transform: uppercase;">Declaração de Herdeiros Legais</h1>
          <p style="font-size: 10px; color: #64748b; margin: 2px 0 0;">Identificação oficial de herdeiros e dependentes &bull; Protocolo: <strong>${request.id}</strong></p>
        </div>
        <div style="text-align: right;">
          <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
          <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V3</div>
        </div>
      </div>

      <!-- 1. Participante e Situação Civil / Familiar -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">1. Dados do Participante/Segurado e Situação Civil</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${titularNome}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF (somente números):</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${formatCpf(titularCpf)}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Ramo do Contrato:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.ramo || 'Vida'}</span>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px; margin-top: 6px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Estado Civil:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.estadoCivil || 'Casado(a)'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Deixou Companheiro(a)?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.deixouCompanheiro ? `Sim (Início: ${herdeiros.dataInicioUniao || '—'})` : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome do Cônjuge/Companheiro(a):</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.nomeConjugeCompanheiro || '—'}</span>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 6px 12px; margin-top: 6px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Deixou Bens Particulares?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.deixouBensParticulares ? 'Sim' : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Deixou Filhos?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.deixouFilhos ? `Sim (Total: ${herdeiros.quantidadeFilhos || '—'})` : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Deixou Mãe Viva?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.deixouMaeViva ? 'Sim' : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Deixou Pai Vivo?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.deixouPaiVivo ? 'Sim' : 'Não'}</span>
          </div>
        </div>
      </div>

      <!-- 2. Tabela de herdeiros legais -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">2. Dados dos Herdeiros Legais Cadastrados</div>
        <table style="width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 10px;">
          <thead>
            <tr>
              <th style="background: #e2e8f0; color: #1e293b; font-weight: bold; text-align: left; padding: 4px 6px; border: 1px solid #cbd5e1; width: 50%;">Nome Completo</th>
              <th style="background: #e2e8f0; color: #1e293b; font-weight: bold; text-align: left; padding: 4px 6px; border: 1px solid #cbd5e1; width: 30%;">Grau de Parentesco / Afinidade</th>
              <th style="background: #e2e8f0; color: #1e293b; font-weight: bold; text-align: left; padding: 4px 6px; border: 1px solid #cbd5e1; width: 20%;">Data de Nascimento</th>
            </tr>
          </thead>
          <tbody>
            ${herdeirosRows
              .map(
                (h) => `
              <tr>
                <td style="padding: 4px 6px; border: 1px solid #cbd5e1; background: #ffffff;">${h.nome || '&nbsp;'}</td>
                <td style="padding: 4px 6px; border: 1px solid #cbd5e1; background: #ffffff;">${h.parentesco || '&nbsp;'}</td>
                <td style="padding: 4px 6px; border: 1px solid #cbd5e1; background: #ffffff;">${h.dtaNasc || '&nbsp;'}</td>
              </tr>
            `,
              )
              .join('')}
          </tbody>
        </table>
      </div>

      <!-- 3. Responsável pelas informações declaradas -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">3. Dados do Responsável pelas Informações Declaradas</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.responsavelNome || sinistro.solicitanteNome || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF (somente números):</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${herdeiros.responsavelCpf ? formatCpf(herdeiros.responsavelCpf) : sinistro.solicitanteCpf ? formatCpf(sinistro.solicitanteCpf) : '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Telefone:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.responsavelTelefone || sinistro.solicitanteTelefone || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">E-mail:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.responsavelEmail || sinistro.solicitanteEmail || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Grau de Parentesco / Afinidade:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${herdeiros.responsavelParentesco || 'Outro / Solicitante'}</span>
          </div>
        </div>
      </div>

      <div style="font-size: 8.5px; line-height: 1.25; color: #475569; background: #f1f5f9; border: 1px dashed #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-top: 8px; margin-bottom: 8px; text-align: justify;">
        Declaro expressamente perante a Icatu, sob a pena de responder civil e criminalmente pela inveracidade das informações prestadas, que a(s) pessoa(s) identificada(s) acima é(são) o(s) único(s) Herdeiro(s) Legal(is) do participante/segurado, devendo receber a indenização da Previdência/Seguro, nos termos do(s) certificado(s) ou apólice(s)/proposta(s) em referência.
      </div>

      <div style="font-size: 10px; margin-top: 6px;">
        <strong>Local:</strong> ${herdeiros.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
        <strong>Data:</strong> ${herdeiros.dataAssinatura ? new Date(herdeiros.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; padding-top: 10px;">
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">${herdeiros.responsavelNome || sinistro.solicitanteNome || 'Responsável Legal'}</div>
          <div style="font-size: 8.5px; color: #64748b;">Assinatura do Representante / Responsável Legal (reconhecer firma se exigido)</div>
        </div>
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">Assinatura da Testemunha</div>
          <div style="font-size: 8.5px; color: #64748b;">Testemunha (com firma reconhecida na assinatura a rogo)</div>
        </div>
      </div>
    </div>
  `

  // PÁGINA 3: Autorização de Pagamento PF
  const page3 = `
    <div class="icatu-page-content" style="${sharedCss}">
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0284c7; padding-bottom: 8px; margin-bottom: 12px;">
        <div>
          <span style="font-size: 10px; font-weight: bold; background: #e0f2fe; color: #0369a1; padding: 2px 8px; border-radius: 4px; display: inline-block; margin-bottom: 4px;">ICATU SEGUROS &bull; PREVIDÊNCIA &amp; VIDA</span>
          <h1 style="font-size: 16px; font-weight: 800; color: #0c4a6e; margin: 0; text-transform: uppercase;">Autorização de Pagamento PF</h1>
          <p style="font-size: 10px; color: #64748b; margin: 2px 0 0;">Instrução de crédito e quitação &bull; Protocolo: <strong>${request.id}</strong></p>
        </div>
        <div style="text-align: right;">
          <img src="${SACCAMPEC_INFO.logoUrl}" alt="SACCAMPEC" style="height: 38px; object-fit: contain;" />
          <div style="font-size: 8.5px; color: #64748b; margin-top: 2px;">MODELO ICATU V7 (MAR/26)</div>
        </div>
      </div>

      <!-- 1. Participante Sinistrado -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">1. Dados do Participante / Segurado Sinistrado</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${titularNome}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">CPF (somente números):</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${formatCpf(titularCpf)}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Proposta / Certificado:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.liberarReservaCertificados || 'Auxílio Funeral Titular SACCAMPEC'}</span>
          </div>
        </div>
      </div>

      <!-- 2. Dados do Beneficiário e Residência -->
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">2. Dados do Beneficiário e Declaração de Residência</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nome Completo:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioNome || sinistro.solicitanteNome || '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Data de Nascimento:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioDataNasc ? new Date(pagamento.beneficiarioDataNasc + 'T00:00:00').toLocaleDateString('pt-BR') : '—'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Afinidade / Parentesco:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioAfinidade || 'Herdeiro / Beneficiário'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Nacionalidade:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioNacionalidade || 'Brasileira'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Residente no Brasil?</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioResidenteBrasil !== false ? 'Sim' : 'Não'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">E-mail:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.beneficiarioEmail || sinistro.solicitanteEmail || '—'}</span>
          </div>
        </div>

        <div style="margin-top: 6px;">
          <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Endereço Completo para Prova de Residência:</span>
          <span style="font-size: 11px; font-weight: 600; color: #0f172a;">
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
      <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; margin-bottom: 10px;">
        <div style="font-size: 11px; font-weight: 800; color: #0369a1; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 6px;">3. Dados Bancários do Beneficiário (Crédito em Conta)</div>
        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 6px 12px;">
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Banco:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.bancoNumeroNome || request.banco || 'Não informado'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Agência:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a;">${pagamento.agenciaDigito || request.agencia || 'Não informada'}</span>
          </div>
          <div>
            <span style="font-size: 9px; font-weight: bold; color: #475569; text-transform: uppercase; display: block;">Conta Corrente / Poupança:</span>
            <span style="font-size: 11px; font-weight: 600; color: #0f172a; font-family: monospace;">${pagamento.contaNumeroDv || (request.conta ? `${request.conta}${request.dgconta ? `-${request.dgconta}` : ''}` : 'Não informada')} (${pagamento.tipoConta === 'poupanca' ? 'Poupança' : 'Corrente'})</span>
          </div>
        </div>
        <div style="font-size: 8.5px; color: #475569; margin-top: 4px;">
          * O crédito somente será realizado na conta do próprio participante ou beneficiário. Não serão aceitas contas de terceiros ou PJ.
        </div>
      </div>

      <div style="font-size: 8.5px; line-height: 1.25; color: #475569; background: #f1f5f9; border: 1px dashed #cbd5e1; border-radius: 4px; padding: 6px 8px; margin-top: 8px; margin-bottom: 8px; text-align: justify;">
        Nesse sentido, após realização do pagamento no valor contratado e na forma acima por mim escolhida, outorgo à Icatu quitação plena, geral, irrestrita e irrevogável do valor recebido, para nada mais reclamar, a que título e em que tempo for, isentando-a de qualquer responsabilidade no cumprimento de minha solicitação.
      </div>

      <div style="font-size: 10px; margin-top: 6px;">
        <strong>Local:</strong> ${pagamento.local || 'São Paulo - SP'} &nbsp;&nbsp;&bull;&nbsp;&nbsp;
        <strong>Data:</strong> ${pagamento.dataAssinatura ? new Date(pagamento.dataAssinatura + 'T00:00:00').toLocaleDateString('pt-BR') : new Date().toLocaleDateString('pt-BR')}
      </div>

      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-top: 24px; padding-top: 10px;">
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">${pagamento.beneficiarioNome || sinistro.solicitanteNome || titularNome}</div>
          <div style="font-size: 8.5px; color: #64748b;">Assinatura do Participante / Segurado / Beneficiário</div>
        </div>
        <div style="text-align: center;">
          <div style="border-top: 1px solid #0f172a; padding-top: 4px; font-size: 10px; font-weight: bold; color: #0f172a;">${pagamento.responsavelNome || 'Responsável Legal (quando necessário)'}</div>
          <div style="font-size: 8.5px; color: #64748b;">Assinatura do Responsável Legal / Testemunha</div>
        </div>
      </div>
    </div>
  `

  return [page1, page2, page3]
}

/**
 * Sanitiza nome de arquivo para o download direto no sistema operacional
 */
export function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
}

/**
 * Dispara o download de um Blob no navegador com suporte a desktop e mobile
 */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.rel = 'noopener noreferrer'
  link.style.display = 'none'

  // Suporte a dispositivos móveis e navegadores restritos
  link.target = '_blank'

  document.body.appendChild(link)
  link.click()

  setTimeout(() => {
    if (document.body.contains(link)) {
      document.body.removeChild(link)
    }
    URL.revokeObjectURL(url)
  }, 2000)
}

/**
 * Gera e baixa o PDF oficial com os 3 formulários Icatu pré-preenchidos.
 * Renderiza fielmente cada página em um container oculto com html2canvas e monta
 * um documento A4 de 3 páginas via jsPDF, sem marcas d'água.
 */
export async function downloadIcatuFormsPdf(
  request: BenefitRequest,
  customFileName?: string,
): Promise<{ fileName: string; blob: Blob }> {
  const titularNome = request.member_nome || 'Associado'
  const safeName = sanitizeFileName(titularNome) || 'Associado'
  const fileName = customFileName || `Formularios_Icatu_${safeName}.pdf`

  const pagesHtml = getIcatuPagesHtml(request)

  // Container temporário fora da tela
  const container = document.createElement('div')
  container.style.position = 'fixed'
  container.style.left = '-9999px'
  container.style.top = '0'
  container.style.width = '794px' // ~210mm a 96dpi
  container.style.backgroundColor = '#ffffff'
  container.style.zIndex = '-9999'
  container.style.opacity = '1'
  document.body.appendChild(container)

  try {
    // Inicializa jsPDF no formato A4 em milímetros
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    })

    const pdfWidth = pdf.internal.pageSize.getWidth() // 210mm
    const pdfHeight = pdf.internal.pageSize.getHeight() // 297mm

    for (let i = 0; i < pagesHtml.length; i++) {
      container.innerHTML = pagesHtml[i]

      // Aguarda carregamento de imagens no container (ex: logotipo da associação)
      const images = Array.from(container.querySelectorAll('img'))
      await Promise.all(
        images.map((img) => {
          if (img.complete) return Promise.resolve()
          return new Promise<void>((resolve) => {
            img.onload = () => resolve()
            img.onerror = () => resolve() // continua mesmo se falhar
          })
        }),
      )

      // Pequena folga para estabilizar fontes e layout
      await new Promise((r) => setTimeout(r, 80))

      const canvas = await html2canvas(container, {
        scale: 2, // 2x para nitidez de texto e linhas em impressão
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        windowWidth: 794,
      })

      const imgData = canvas.toDataURL('image/jpeg', 0.95)

      if (i > 0) {
        pdf.addPage('a4', 'portrait')
      }

      // Adiciona a imagem cobrindo exatamente a página A4
      pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST')
    }

    const blob = pdf.output('blob')
    triggerBlobDownload(blob, fileName)

    return { fileName, blob }
  } finally {
    if (document.body.contains(container)) {
      document.body.removeChild(container)
    }
  }
}
