import { useState } from 'react'
import { Printer } from 'lucide-react'
import { PendingItem, markSystemNotificationAsRead } from '@/services/notifications'
import { parseImpressaoDados, imprimirFichaArquivo } from '@/services/impressaoArquivo'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/contexts/AuthContext'

interface ImpressaoArquivoAcaoProps {
  item: PendingItem
  onConcluded: () => void
}

/**
 * Botão de ação do sino "Imprimir para Arquivo em Papel".
 *
 * Renderizado dentro do NotificationBell para notificações system criadas pelo
 * hook servidor (dados_json.chave_idempotencia começando com 'impressao_').
 * Em sucesso: conclui o sino (lida=true, preservando o histórico) e refaz a
 * lista; em falha: toast de erro e o sino permanece pendente.
 */
export function ImpressaoArquivoAcao({ item, onConcluded }: ImpressaoArquivoAcaoProps) {
  const { toast } = useToast()
  const { perfil } = useAuth()
  const [imprimindo, setImprimindo] = useState(false)

  const dados = parseImpressaoDados(item)
  if (!dados) return null

  const handleImprimir = async (e: React.MouseEvent) => {
    e.stopPropagation()
    e.preventDefault()
    if (imprimindo) return

    setImprimindo(true)
    try {
      await imprimirFichaArquivo(item)
      // Leitura POR PERFIL (0.0.458): registra o perfil deste usuário em lida_por.
      await markSystemNotificationAsRead(item.id, perfil)
      onConcluded()
      toast({
        title: 'Ficha enviada para impressão',
        description:
          'Confira a via impressa e guarde-a no arquivo físico. O sino foi concluído (histórico preservado).',
      })
    } catch (err) {
      console.error('Erro ao imprimir ficha para arquivo:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível imprimir a ficha',
        description:
          err instanceof Error
            ? err.message
            : 'Erro inesperado ao abrir o PDF arquivado na impressão.',
      })
    } finally {
      setImprimindo(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleImprimir}
      disabled={imprimindo}
      className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 transition-colors hover:bg-teal-100 hover:border-teal-400 disabled:opacity-60 disabled:cursor-not-allowed"
      title="Abrir o PDF arquivado do formulário na tela de impressão"
    >
      <Printer className="h-3.5 w-3.5" />
      {imprimindo ? 'Preparando impressão...' : 'Imprimir para arquivo em papel'}
    </button>
  )
}

export default ImpressaoArquivoAcao
