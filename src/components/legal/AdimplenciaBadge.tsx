import React from 'react'
import { Badge } from '@/components/ui/badge'
import { AdimplenciaStatus } from '@/services/legalCases'
import { CheckCircle2, AlertTriangle, ShieldCheck, HelpCircle } from 'lucide-react'

interface AdimplenciaBadgeProps {
  statusInfo?: AdimplenciaStatus | null
  loading?: boolean
  className?: string
  showIcon?: boolean
}

export const AdimplenciaBadge: React.FC<AdimplenciaBadgeProps> = ({
  statusInfo,
  loading = false,
  className = '',
  showIcon = true,
}) => {
  if (loading) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-500 animate-pulse">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
        Consultando adimplência...
      </span>
    )
  }

  if (!statusInfo) {
    return (
      <Badge
        variant="outline"
        className={`text-slate-500 bg-slate-50 border-slate-200 text-xs ${className}`}
      >
        {showIcon && <HelpCircle className="h-3 w-3 mr-1 text-slate-400" />}
        Não informado
      </Badge>
    )
  }

  // 1. ISENTO: azul/esmeralda com escudo
  if (statusInfo.status === 'isento') {
    return (
      <Badge
        className={`bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100 font-semibold text-xs py-0.5 px-2.5 gap-1.5 shadow-xs ${className}`}
        title={statusInfo.detalhe || 'Isento de mensalidades'}
      >
        {showIcon && <ShieldCheck className="h-3.5 w-3.5 text-blue-600" />}
        <span>{statusInfo.label}</span>
      </Badge>
    )
  }

  // 2. INADIMPLENTE: amarelo/âmbar com alerta
  if (statusInfo.status === 'inadimplente') {
    return (
      <Badge
        className={`bg-amber-100/90 text-amber-900 border-amber-300 hover:bg-amber-200 font-semibold text-xs py-0.5 px-2.5 gap-1.5 shadow-xs ${className}`}
        title={statusInfo.detalhe || statusInfo.label}
      >
        {showIcon && <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0" />}
        <span>{statusInfo.label}</span>
      </Badge>
    )
  }

  // 3. NÃO SÓCIO: vermelho discreto
  if (statusInfo.status === 'nao_socio') {
    return (
      <Badge
        className={`bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100 font-semibold text-xs py-0.5 px-2.5 gap-1.5 ${className}`}
        title="Não associado ao quadro social"
      >
        {showIcon && <span className="h-2 w-2 rounded-full bg-rose-500" />}
        <span>Não Sócio</span>
      </Badge>
    )
  }

  // 4. NÃO CALCULADO: cinza neutro discreto com tooltip explicativo
  if (statusInfo.status === 'nao_calculado') {
    return (
      <Badge
        variant="outline"
        className={`bg-slate-100 text-slate-600 border-slate-300 font-medium text-xs py-0.5 px-2.5 gap-1.5 ${className}`}
        title={statusInfo.detalhe || 'Adimplência não calculada no momento'}
      >
        {showIcon && <HelpCircle className="h-3.5 w-3.5 text-slate-400" />}
        <span>Não calculado</span>
      </Badge>
    )
  }

  // 5. ADIMPLENTE: verde com check
  return (
    <Badge
      className={`bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100 font-semibold text-xs py-0.5 px-2.5 gap-1.5 shadow-xs ${className}`}
      title={statusInfo.detalhe || 'Em dia com as mensalidades'}
    >
      {showIcon && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
      <span>Adimplente</span>
    </Badge>
  )
}

export default AdimplenciaBadge
