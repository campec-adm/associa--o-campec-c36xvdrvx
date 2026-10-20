import React, { useState } from 'react'
import {
  CheckCircle2,
  XCircle,
  HelpCircle,
  Shield,
  Sun,
  Eye,
  Camera,
  ChevronDown,
  ChevronUp,
} from 'lucide-react'

interface PhotoCaptureGuideProps {
  currentDateString?: string
}

export const PhotoCaptureGuide: React.FC<PhotoCaptureGuideProps> = ({
  currentDateString = new Date().toLocaleDateString('pt-BR'),
}) => {
  const [isExpanded, setIsExpanded] = useState(true)

  return (
    <div className="rounded-lg border border-teal-200/90 bg-gradient-to-b from-teal-50/40 via-white to-slate-50/60 p-4 shadow-xs space-y-4">
      {/* Header com botão de colapso */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-full bg-teal-100 flex items-center justify-center text-teal-800 shrink-0">
            <Camera className="h-4 w-4" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
              Guia Visual para Captura das Fotos
              <span className="text-[10px] font-normal uppercase tracking-wider bg-teal-100 text-teal-800 px-1.5 py-0.5 rounded">
                Dicas de Aprovação
              </span>
            </h4>
            <p className="text-xs text-slate-500">
              Siga os exemplos para garantir que seus documentos sejam aprovados sem retrabalho.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          className="text-xs font-medium text-teal-800 hover:text-teal-900 flex items-center gap-1 shrink-0 py-1 px-2 rounded hover:bg-teal-100/50 transition-colors"
          aria-expanded={isExpanded}
        >
          {isExpanded ? (
            <>
              Ocultar guia <ChevronUp className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              Ver exemplos <ChevronDown className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {isExpanded && (
        <>
          {/* Grid de 2 colunas: Foto do Documento vs Selfie */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* GUIA 1: FOTO DO DOCUMENTO OFICIAL */}
            <div className="rounded-md border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-teal-600 inline-block" />
                  1. Foto do Documento (RG ou CNH)
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Frente e verso abertos ou legíveis, fora de capinhas plásticas.
                </p>
              </div>

              {/* Lado a Lado: Correto vs Incorreto */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {/* Exemplo CORRETO */}
                <div className="rounded border-2 border-emerald-300 bg-emerald-50/40 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center gap-1 text-emerald-800 font-bold text-[11px] mb-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>CORRETO</span>
                  </div>

                  {/* Ilustração SVG de Documento Correto */}
                  <div className="relative aspect-4/3 rounded bg-slate-800 flex items-center justify-center p-2 mb-2 overflow-hidden shadow-inner">
                    <div className="w-[85%] h-[80%] bg-emerald-100 border border-emerald-400 rounded-xs p-1.5 flex flex-col justify-between shadow-sm">
                      <div className="flex items-center gap-1 border-b border-emerald-200 pb-0.5">
                        <div className="w-3 h-3 rounded-full bg-emerald-300" />
                        <div className="h-1 w-12 bg-emerald-400 rounded-full" />
                      </div>
                      <div className="space-y-1">
                        <div className="h-1 w-full bg-emerald-300 rounded-full" />
                        <div className="h-1 w-3/4 bg-emerald-300 rounded-full" />
                      </div>
                      <div className="flex justify-between items-end pt-0.5">
                        <div className="h-2 w-6 bg-emerald-400 rounded-xs" />
                        <div className="h-1.5 w-8 bg-emerald-400 rounded-full" />
                      </div>
                    </div>
                    {/* Badge de fundo escuro contrastante */}
                    <div className="absolute bottom-1 right-1 bg-black/60 text-[9px] text-emerald-300 px-1 rounded">
                      Fundo escuro
                    </div>
                  </div>

                  <ul className="text-[10.5px] text-slate-700 space-y-1 leading-tight">
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Documento inteiro no quadro (sem cortes)</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Fundo escuro/liso de bom contraste</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Sem reflexo de flash; dados 100% legíveis</span>
                    </li>
                  </ul>
                </div>

                {/* Exemplo INCORRETO */}
                <div className="rounded border-2 border-rose-300 bg-rose-50/40 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center gap-1 text-rose-800 font-bold text-[11px] mb-2">
                    <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                    <span>INCORRETO</span>
                  </div>

                  {/* Ilustração SVG de Documento Incorreto */}
                  <div className="relative aspect-4/3 rounded bg-slate-200 flex items-center justify-center p-2 mb-2 overflow-hidden shadow-inner">
                    {/* Documento cortado e com reflexo */}
                    <div className="w-[95%] h-[85%] translate-x-3 -translate-y-2 rotate-6 bg-slate-300 border border-slate-400 rounded-xs p-1.5 flex flex-col justify-between shadow-sm opacity-80">
                      <div className="flex items-center gap-1">
                        <div className="w-3 h-3 rounded-full bg-slate-400" />
                        <div className="h-1 w-12 bg-slate-400 rounded-full" />
                      </div>
                      <div className="space-y-1">
                        <div className="h-1 w-full bg-slate-400 rounded-full" />
                      </div>
                    </div>
                    {/* Simulação de Flash / Reflexo cegante */}
                    <div className="absolute inset-0 bg-gradient-to-tr from-transparent via-white/80 to-transparent flex items-center justify-center">
                      <Sun className="h-6 w-6 text-amber-500 animate-pulse" />
                    </div>
                    <div className="absolute bottom-1 left-1 bg-rose-700/80 text-[9px] text-white px-1 rounded">
                      Cortado / Reflexo
                    </div>
                  </div>

                  <ul className="text-[10.5px] text-slate-700 space-y-1 leading-tight">
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Bordas cortadas ou documento dobrado</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Reflexo de luz cobrindo números</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Foto borrada ou sem foco legível</span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            {/* GUIA 2: SELFIE SEGURANDO O DOCUMENTO */}
            <div className="rounded-md border border-slate-200 bg-white p-3.5 space-y-3">
              <div className="border-b border-slate-100 pb-2">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-teal-600 inline-block" />
                  2. Selfie Segurando o Documento
                </span>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Validação biométrica para certificar a titularidade do cadastro.
                </p>
              </div>

              {/* Lado a Lado: Correto vs Incorreto */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                {/* Exemplo CORRETO */}
                <div className="rounded border-2 border-emerald-300 bg-emerald-50/40 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center gap-1 text-emerald-800 font-bold text-[11px] mb-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                    <span>CORRETO</span>
                  </div>

                  {/* Ilustração SVG de Selfie Correta */}
                  <div className="relative aspect-4/3 rounded bg-teal-900/90 flex items-center justify-center p-2 mb-2 overflow-hidden shadow-inner">
                    {/* Rosto centralizado */}
                    <div className="flex items-center justify-center gap-2">
                      <div className="flex flex-col items-center">
                        <div className="w-8 h-8 rounded-full bg-emerald-200 border-2 border-emerald-400 flex items-center justify-center">
                          <Eye className="h-3.5 w-3.5 text-emerald-800" />
                        </div>
                        <div className="w-10 h-4 bg-emerald-300/80 rounded-t-full mt-0.5" />
                      </div>
                      {/* Documento segurado ao lado (sem cobrir) */}
                      <div className="w-9 h-11 bg-white border border-emerald-400 rounded-xs p-0.5 flex flex-col justify-between shadow-md">
                        <div className="w-2.5 h-2.5 rounded-full bg-slate-300 mx-auto" />
                        <div className="space-y-0.5">
                          <div className="h-0.5 w-full bg-slate-300 rounded-full" />
                          <div className="h-0.5 w-full bg-slate-300 rounded-full" />
                        </div>
                      </div>
                    </div>
                    <div className="absolute bottom-1 right-1 bg-black/60 text-[9px] text-emerald-300 px-1 rounded">
                      Rosto + Doc visíveis
                    </div>
                  </div>

                  <ul className="text-[10.5px] text-slate-700 space-y-1 leading-tight">
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Rosto inteiro e documento bem visíveis</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Braço estendido, olhando p/ a câmera</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-emerald-600 font-bold shrink-0">✓</span>
                      <span>Documento ao lado, sem tapar o rosto</span>
                    </li>
                  </ul>
                </div>

                {/* Exemplo INCORRETO */}
                <div className="rounded border-2 border-rose-300 bg-rose-50/40 p-2.5 flex flex-col justify-between">
                  <div className="flex items-center gap-1 text-rose-800 font-bold text-[11px] mb-2">
                    <XCircle className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                    <span>INCORRETO</span>
                  </div>

                  {/* Ilustração SVG de Selfie Incorreta */}
                  <div className="relative aspect-4/3 rounded bg-slate-200 flex items-center justify-center p-2 mb-2 overflow-hidden shadow-inner">
                    {/* Documento cobrindo o rosto */}
                    <div className="relative flex flex-col items-center">
                      <div className="w-8 h-8 rounded-full bg-slate-300 border-2 border-slate-400" />
                      <div className="w-10 h-4 bg-slate-300 rounded-t-full mt-0.5" />
                      {/* Documento em cima da face */}
                      <div className="absolute top-1 w-10 h-10 bg-slate-100 border border-rose-400 rounded-xs p-1 shadow-md flex flex-col items-center justify-center">
                        <XCircle className="h-4 w-4 text-rose-500" />
                        <span className="text-[7.5px] text-rose-700 font-bold">Cobre o rosto</span>
                      </div>
                    </div>
                    <div className="absolute bottom-1 left-1 bg-rose-700/80 text-[9px] text-white px-1 rounded">
                      Rosto obstruído
                    </div>
                  </div>

                  <ul className="text-[10.5px] text-slate-700 space-y-1 leading-tight">
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Documento cobrindo a boca ou o rosto</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Uso de boné, óculos escuros ou máscara</span>
                    </li>
                    <li className="flex items-start gap-1">
                      <span className="text-rose-600 font-bold shrink-0">✕</span>
                      <span>Ambiente escuro ou contra a luz</span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Aviso claro da Marca D'água Institucional de Segurança */}
          <div className="rounded-md border border-teal-300 bg-teal-50/70 p-3 flex items-start gap-2.5">
            <Shield className="h-4 w-4 text-teal-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5 text-xs">
              <span className="font-bold text-teal-950 block">
                Marca D&apos;água de Segurança SACCAMPEC (Aplicação Automática):
              </span>
              <p className="text-[11px] text-teal-900/90 leading-relaxed">
                Fique tranquilo quanto à privacidade dos seus documentos: todas as imagens
                capturadas recebem <strong>automaticamente</strong> uma marca d&apos;água de
                proteção translúcida em diagonal com a identificação institucional:{' '}
                <span className="font-mono bg-teal-100/80 px-1 py-0.5 rounded text-teal-950">
                  &ldquo;Uso exclusivo SACCAMPEC · Cadastro de associados · {currentDateString}
                  &rdquo;
                </span>
                . Isso inviabiliza que sua foto ou documento sejam utilizados para qualquer outra
                finalidade fora desta associação.
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
export default PhotoCaptureGuide
