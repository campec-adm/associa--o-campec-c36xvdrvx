import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { printDedicatedHtml } from '@/lib/printHelper'
import { SACCAMPEC_INFO } from '@/services/benefitRequests'

/**
 * Formulários em branco para preenchimento manual no balcão (plano de contingência).
 * SOMENTE visualização/impressão — nada é gravado no banco.
 * Impressão A4 via janela/iframe isolado (printHelper), sem @media print em modal.
 */

type FormularioId = 'adesao' | 'exclusao' | 'alteracao' | 'beneficios'

interface FormularioDef {
  id: FormularioId
  titulo: string
  descricao: string
  icone: string
}

const FORMULARIOS: FormularioDef[] = [
  {
    id: 'adesao',
    titulo: 'Ficha de Adesão',
    descricao: 'Cadastro de novo associado (dados pessoais, endereço, contato, banco e desconto)',
    icone: '📋',
  },
  {
    id: 'exclusao',
    titulo: 'Termo de Exclusão',
    descricao: "Solicitação de exclusão — motivo fixo 'SOLICITOU CANCELAMENTO'",
    icone: '📄',
  },
  {
    id: 'alteracao',
    titulo: 'Alteração Cadastral',
    descricao: 'Atualização de dados pessoais e/ou bancários (com coluna de dados anteriores)',
    icone: '✏️',
  },
  {
    id: 'beneficios',
    titulo: 'Requerimento de Benefícios',
    descricao: 'Auxílio Funeral Titular/Cônjuge, Natalidade ou Solidariedade',
    icone: '🤝',
  },
]

const APP_VERSION = '0.0.464'

// ---------- Helpers de HTML dos impressos ----------

function headerHtml(titulo: string, subtitulo: string): string {
  return `
    <div class="inst-header">
      <div class="inst-header-left">
        <img src="${SACCAMPEC_INFO.logoUrl}" alt="Logo SACCAMPEC" class="inst-logo" />
        <div class="inst-titles">
          <h1>${SACCAMPEC_INFO.nome}</h1>
          <p>CNPJ: ${SACCAMPEC_INFO.cnpj} &bull; ${SACCAMPEC_INFO.endereco} &bull; ${SACCAMPEC_INFO.cidadeUf} &bull; CEP ${SACCAMPEC_INFO.cep}</p>
          <h2>${titulo}</h2>
        </div>
      </div>
      <div class="inst-meta">
        <div>Emissão: <strong>____/____/______</strong></div>
      </div>
    </div>
    ${subtitulo ? `<p class="form-subtitulo">${subtitulo}</p>` : ''}
  `
}

function signBlockHtml(extra?: string): string {
  return `
    <div class="signatures-block">
      ${extra ? `<div class="signatures-extra">${extra}</div>` : ''}
      <div class="signatures-grid">
        <div>
          <div class="signature-line">&nbsp;</div>
          <div class="signature-role">Assinatura do Associado</div>
        </div>
        <div>
          <div class="signature-line">&nbsp;</div>
          <div class="signature-role">Responsável pelo Atendimento</div>
        </div>
      </div>
    </div>
  `
}

function footerHtml(): string {
  return `<div class="doc-footer-note">SACCAMPEC &bull; Sistema de Gestão de Associação &bull; Versão ${APP_VERSION}</div>`
}

// ---------- CSS extra dos impressos (linhas de preenchimento manual) ----------

const FORM_CSS = `
  .form-subtitulo {
    font-size: 9pt; color: #334155; margin: 6px 0 10px 0; text-align: center;
  }
  .form-section {
    border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 12px;
    margin-bottom: 10px; page-break-inside: avoid; break-inside: avoid;
  }
  .form-section-title {
    font-size: 8.5pt; font-weight: 700; text-transform: uppercase;
    letter-spacing: 0.05em; color: #0f3a4d; margin: 0 0 8px 0;
    padding-bottom: 4px; border-bottom: 1px solid #e2e8f0;
  }
  .form-grid {
    display: grid; grid-template-columns: repeat(3, 1fr);
    column-gap: 14px; row-gap: 12px;
  }
  .form-grid-2 { grid-template-columns: repeat(2, 1fr); }
  .form-grid-4 { grid-template-columns: repeat(4, 1fr); }
  .form-grid-12 {
    display: grid;
    grid-template-columns: repeat(12, 1fr);
    column-gap: 14px; row-gap: 12px;
  }
  .col-3 { grid-column: span 3; }
  .col-4 { grid-column: span 4; }
  .col-6 { grid-column: span 6; }
  .col-8 { grid-column: span 8; }
  .col-12 { grid-column: span 12; }
  .form-field label {
    display: block; font-size: 7pt; text-transform: uppercase;
    color: #64748b; margin-bottom: 10px; letter-spacing: 0.02em;
  }
  .form-line {
    border-bottom: 1px solid #334155; height: 18px; width: 100%;
  }
  .form-checkbox-row {
    display: flex; gap: 18px; flex-wrap: wrap; font-size: 8.5pt;
    color: #0f172a; margin-top: 2px;
  }
  .form-checkbox-row span { display: inline-flex; align-items: center; gap: 5px; }
  .form-cb {
    display: inline-block; width: 11px; height: 11px;
    border: 1.4px solid #334155; border-radius: 2px; flex-shrink: 0;
  }
  .form-observation {
    font-size: 7.5pt; color: #64748b; margin-top: 6px; line-height: 1.4;
  }
  .form-table {
    width: 100%; border-collapse: collapse; margin-top: 4px;
  }
  .form-table th, .form-table td {
    border: 1px solid #94a3b8; padding: 6px 6px; font-size: 8pt; text-align: left;
  }
  .form-table th {
    background: #f1f5f9; font-size: 7.5pt; font-weight: 700;
    text-transform: uppercase; color: #334155;
  }
  .form-table td { height: 26px; }
  .form-table-deps td { height: 30px; }
  .form-table-alt th:first-child, .form-table-alt td:first-child { width: 34%; }
  .form-table-alt td:nth-child(2) { background: #f8fafc; }
  .signatures-extra { font-size: 8pt; color: #0f172a; margin-bottom: 8px; }
  .signatures-extra .form-line { height: 14px; margin-top: 12px; }
`

// ---------- Impressos ----------

function formAdesaoHtml(): string {
  return `
    ${headerHtml('FICHA DE ADESAO — ASSOCIACAO', 'Formulário de preenchimento manual')}
    <div class="form-section">
      <h3 class="form-section-title">1. Dados Pessoais</h3>
      <div class="form-grid-12">
        <div class="form-field col-8"><label>Nome completo</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>CPF</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data de nascimento</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Estado civil</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Identidade (RG) / Órgão emissor</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Nome da mãe</label><div class="form-line"></div></div>
        <div class="form-field col-8"><label>Nome do pai</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">2. Endereço e Contato</h3>
      <div class="form-grid-12">
        <div class="form-field col-8"><label>Logradouro (rua, avenida)</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Número</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Complemento</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Bairro</label><div class="form-line"></div></div>
        <div class="form-field col-2"><label>CEP</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Cidade</label><div class="form-line"></div></div>
        <div class="form-field col-2"><label>UF</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Telefone / WhatsApp</label><div class="form-line"></div></div>
        <div class="form-field col-8"><label>E-mail</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">3. Dados Bancários e Desconto em Folha</h3>
      <div class="form-grid-12">
        <div class="form-field col-6"><label>Banco</label><div class="form-line"></div></div>
        <div class="form-field col-3"><label>Agência</label><div class="form-line"></div></div>
        <div class="form-field col-3"><label>Conta</label><div class="form-line"></div></div>
      </div>
      <div class="form-field" style="margin-top:12px;">
        <label>Forma de desconto</label>
        <div class="form-checkbox-row">
          <span><span class="form-cb"></span> Desconto em folha de pagamento</span>
          <span><span class="form-cb"></span> Boleto bancário</span>
          <span><span class="form-cb"></span> Débito automático</span>
        </div>
      </div>
      <div class="form-grid-12" style="margin-top:12px;">
        <div class="form-field col-4"><label>Valor da mensalidade (R$)</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data da adesão</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data de início da cobrança</label><div class="form-line"></div></div>
      </div>
</div>
<p class="form-observation">Declaro que as informações prestadas são verdadeiras e autorizo a conferência dos dados cadastrais junto aos órgãos competentes, conforme o Estatuto da Associação.</p>
    ${signBlockHtml()}
    ${footerHtml()}
  `
}

function formExclusaoHtml(): string {
  return `
    ${headerHtml('TERMO DE EXCLUSÃO DE ASSOCIADO', 'Formulário de preenchimento manual')}
    <div class="form-section">
      <h3 class="form-section-title">1. Identificação do Associado</h3>
      <div class="form-grid-12">
        <div class="form-field col-8"><label>Nome completo</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Nº de controle</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>CPF</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data de nascimento</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Telefone / WhatsApp</label><div class="form-line"></div></div>
        <div class="form-field col-12"><label>E-mail</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">2. Motivo da Exclusão</h3>
      <div class="form-field" style="margin-top:4px;">
        <label>Motivo (preenchido pela associação)</label>
        <div class="form-checkbox-row">
          <span style="font-weight:700;"><span class="form-cb" style="background:#0f172a;"></span> SOLICITOU CANCELAMENTO</span>
        </div>
        <p class="form-observation">
          O associado declara ter solicitado o cancelamento voluntário de sua inscrição no quadro
          associativo, na forma do Estatuto da Associação. Pendências jurídicas e de mensalidade não
          impedem o pedido; a diretoria decide sobre as condições de desligamento.
        </p>
      </div>
      <div class="form-grid-12" style="margin-top:12px;">
        <div class="form-field col-4"><label>Data da solicitação</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data da efetivação</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Valor de mensalidade isento? (Sim/Não)</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">3. Declarações</h3>
      <p class="form-observation" style="margin-top:0;">
        &bull; Declaro estar ciente de que a exclusão é <strong>irreversível</strong> e implica o fim
        do vínculo associativo e do direito aos benefícios da associação.<br/>
        &bull; Declaro ter recebido <strong>cópia de documento</strong> de identificação com foto
        (RG/CNH) do associado requerente, anexada ao processo de exclusão.<br/>
        &bull; Estou ciente de que os pedidos de auxílio em andamento, se houver, serão avaliados
        conforme a regulamentação vigente até a data da efetivação.
      </p>
    </div>
    ${signBlockHtml()}
    ${footerHtml()}
  `
}

function formAlteracaoHtml(): string {
  return `
    ${headerHtml('REQUERIMENTO DE ALTERAÇÃO CADASTRAL', 'Formulário de preenchimento manual — indique os dados ANTERIORES e os NOVOS')}
    <div class="form-section">
      <h3 class="form-section-title">1. Identificação do Associado</h3>
      <div class="form-grid-12">
        <div class="form-field col-8"><label>Nome completo</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>CPF</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Nº de controle</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Telefone / WhatsApp</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data do requerimento</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">2. Dados Pessoais e de Contato — Dados Anteriores / Novos</h3>
      <table class="form-table form-table-alt">
        <thead>
          <tr><th>Campo</th><th>Dados anteriores</th><th>Dados novos</th></tr>
        </thead>
        <tbody>
          <tr><td>Nome completo</td><td></td><td></td></tr>
          <tr><td>Estado civil</td><td></td><td></td></tr>
          <tr><td>Endereço (rua, nº, compl.)</td><td></td><td></td></tr>
          <tr><td>Bairro / Cidade / UF</td><td></td><td></td></tr>
          <tr><td>CEP</td><td></td><td></td></tr>
          <tr><td>Telefone / WhatsApp</td><td></td><td></td></tr>
          <tr><td>E-mail</td><td></td><td></td></tr>
        </tbody>
      </table>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">3. Dados Bancários — Dados Anteriores / Novos</h3>
      <table class="form-table form-table-alt">
        <thead>
          <tr><th>Campo</th><th>Dados anteriores</th><th>Dados novos</th></tr>
        </thead>
        <tbody>
          <tr><td>Banco</td><td></td><td></td></tr>
          <tr><td>Agência</td><td></td><td></td></tr>
          <tr><td>Conta</td><td></td><td></td></tr>
          <tr><td>Forma de desconto</td><td></td><td></td></tr>
        </tbody>
      </table>
      <div class="form-field" style="margin-top:10px;">
        <label>Forma de desconto (nova)</label>
        <div class="form-checkbox-row">
          <span><span class="form-cb"></span> Desconto em folha</span>
          <span><span class="form-cb"></span> Boleto bancário</span>
          <span><span class="form-cb"></span> Débito automático</span>
        </div>
      </div>
    </div>
    <p class="form-observation">Declaro que as informações prestadas são verdadeiras e assumo total responsabilidade pelas alterações solicitadas, autorizando a Associação a atualizar o cadastro.</p>
    ${signBlockHtml()}
    ${footerHtml()}
  `
}

function formBeneficiosHtml(): string {
  return `
    ${headerHtml('REQUERIMENTO DE BENEFÍCIOS (AUXÍLIOS)', 'Formulário de preenchimento manual — marque o tipo de auxílio')}
    <div class="form-section">
      <h3 class="form-section-title">1. Tipo de Auxílio</h3>
      <div class="form-checkbox-row">
        <span><span class="form-cb"></span> Auxílio Funeral — Titular</span>
        <span><span class="form-cb"></span> Auxílio Funeral — Cônjuge/Companheiro(a)</span>
        <span><span class="form-cb"></span> Auxílio Natalidade</span>
        <span><span class="form-cb"></span> Auxílio Solidariedade</span>
      </div>
      <div class="form-grid-12" style="margin-top:12px;">
        <div class="form-field col-4"><label>Data do fato/ocorrência</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Valor solicitado (R$)</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data do requerimento</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">2. Dados do Requerente (Associado Titular)</h3>
      <div class="form-grid-12">
        <div class="form-field col-8"><label>Nome completo</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>CPF</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data de nascimento</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Data de adesão</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Telefone / WhatsApp</label><div class="form-line"></div></div>
        <div class="form-field col-12"><label>E-mail</label><div class="form-line"></div></div>
        <div class="form-field col-8"><label>Endereço completo</label><div class="form-line"></div></div>
        <div class="form-field col-4"><label>Bairro / Cidade / UF</label><div class="form-line"></div></div>
      </div>
      <div class="form-field" style="margin-top:12px;">
        <label>Dados bancários para crédito do benefício</label>
      </div>
      <div class="form-grid-12">
        <div class="form-field col-6"><label>Banco</label><div class="form-line"></div></div>
        <div class="form-field col-3"><label>Agência</label><div class="form-line"></div></div>
        <div class="form-field col-3"><label>Conta</label><div class="form-line"></div></div>
      </div>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">3. Dependentes / Beneficiários</h3>
      <table class="form-table form-table-deps">
        <thead>
          <tr><th>Nome completo</th><th>Parentesco</th><th>Data de nascimento</th><th>CPF</th></tr>
        </thead>
        <tbody>
          <tr><td></td><td></td><td></td><td></td></tr>
          <tr><td></td><td></td><td></td><td></td></tr>
          <tr><td></td><td></td><td></td><td></td></tr>
          <tr><td></td><td></td><td></td><td></td></tr>
        </tbody>
      </table>
      <p class="form-observation">
        &bull; Auxílio Funeral (Titular/Cônjuge): carência de 180 dias da adesão; prescrição de 12
        meses a contar do falecimento. Documentos: documento de identificação com foto, certidão de
        óbito e certidão de casamento/união estável (quando aplicável).<br/>
        &bull; Auxílio Natalidade: carência de 180 dias; prescrição de 12 meses a contar do
        nascimento. Documentos: documento de identificação com foto e certidão de nascimento.<br/>
        &bull; Auxílio Solidariedade: prescrição de 30 dias a contar do fato. Documentos: documento
        de identificação com foto e B.O. ou laudo oficial.
      </p>
    </div>
    <div class="form-section">
      <h3 class="form-section-title">4. Documentos Anexos</h3>
      <div class="form-checkbox-row" style="flex-direction:column; gap:8px;">
        <span><span class="form-cb"></span> Documento de identificação com foto</span>
        <span><span class="form-cb"></span> Certidão exigida conforme o tipo de auxílio</span>
        <span><span class="form-cb"></span> Comprovante de residência</span>
        <span><span class="form-cb"></span> Outros: ______________________________</span>
      </div>
    </div>
    ${signBlockHtml()}
    ${footerHtml()}
  `
}

const PRINT_BUILDERS: Record<FormularioId, () => string> = {
  adesao: formAdesaoHtml,
  exclusao: formExclusaoHtml,
  alteracao: formAlteracaoHtml,
  beneficios: formBeneficiosHtml,
}

// ---------- Página ----------

export default function FormulariosPage() {
  const navigate = useNavigate()

  useEffect(() => {
    document.title = 'Formulários | Gestão de Associação'
  }, [])

  const imprimir = (form: FormularioDef) => {
    const builder = PRINT_BUILDERS[form.id]
    printDedicatedHtml(builder(), {
      title: `Formulário — ${form.titulo}`,
      orientation: 'portrait',
      pageMargins: '10mm 12mm',
      extraStyles: FORM_CSS,
    })
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-800">Formulários</h1>
        <p className="mt-1 text-sm text-slate-500">
          Impressos em branco para preenchimento manual no balcão (plano de contingência). A
          impressão abre em janela isolada, em folha A4, sem gravar nenhum dado no sistema.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {FORMULARIOS.map((form) => (
          <Card key={form.id} className="flex flex-col">
            <CardHeader>
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className="text-3xl leading-none">
                  {form.icone}
                </span>
                <div>
                  <CardTitle className="text-base">
                    <h2>{form.titulo}</h2>
                  </CardTitle>
                  <CardDescription className="mt-1">{form.descricao}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="flex-1" />
            <CardFooter className="gap-2">
              <Button onClick={() => imprimir(form)}>Imprimir formulário</Button>
              <Button variant="outline" onClick={() => navigate('/servicos')}>
                Voltar
              </Button>
            </CardFooter>
            <div className="px-6 pb-4">
              <Badge variant="outline" className="text-[11px] text-slate-500">
                Somente impressão — nada é gravado no banco
              </Badge>
            </div>
            <p className="sr-only">
              {`Formulário ${form.titulo}: abre a janela de impressão em folha A4 com o impresso em branco para preenchimento manual.`}
            </p>
          </Card>
        ))}
      </div>
    </div>
  )
}
