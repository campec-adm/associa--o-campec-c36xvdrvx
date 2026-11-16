import { Link } from 'react-router-dom'
import { ShieldOff, ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Tela exibida quando o usuário acessa por URL uma rota cujo menu
 * não está liberado para ele na Matriz de Permissões (/admin/permissoes).
 */
export default function SemPermissaoPage() {
  return (
    <div className="flex h-[70vh] w-full items-center justify-center p-6">
      <div className="max-w-md rounded-xl bg-white p-8 text-center shadow-lg border border-red-100">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-[#C0392B]">
          <ShieldOff className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-bold text-[#1A2B3C]">Sem permissão</h2>
        <p className="mt-2 text-sm text-[#5A6D7E]">
          Você não possui permissão para acessar este módulo. Solicite acesso ao administrador da
          associação — a liberação é feita na Matriz de Permissões.
        </p>
        <Button asChild className="mt-6 bg-[#0F3A4D] hover:bg-[#0c2e3e]">
          <Link to="/">
            <ArrowLeft className="h-4 w-4 mr-2" />
            Voltar ao início
          </Link>
        </Button>
      </div>
    </div>
  )
}
