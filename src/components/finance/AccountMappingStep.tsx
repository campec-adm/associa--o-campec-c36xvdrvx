import { useState, useMemo } from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { PlusCircle, CheckCircle2, AlertCircle } from 'lucide-react'
import { Account } from '@/types/association'

export interface AccountMappingStepProps {
  contasNoArquivo: string[]
  mapping: Record<string, string> // nomeArquivo -> accountId
  accounts: Account[]
  onUpdateMapping: (nomeArquivo: string, accountId: string) => void
  onRequestCreateAccount: (nomeArquivo: string) => void
}

export function AccountMappingStep({
  contasNoArquivo,
  mapping,
  accounts,
  onUpdateMapping,
  onRequestCreateAccount,
}: AccountMappingStepProps) {
  const formatCurrency = (val: number) => {
    return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val)
  }

  const todasMapeadas = useMemo(() => {
    return contasNoArquivo.every((c) => !!mapping[c])
  }, [contasNoArquivo, mapping])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            Roteamento por Conta ({contasNoArquivo.length} contas encontradas no arquivo)
          </h3>
          <p className="text-xs text-muted-foreground">
            Associe cada conta original do balancete a uma conta cadastrada no sistema. O mapeamento
            é salvo automaticamente para reuso.
          </p>
        </div>
        {todasMapeadas ? (
          <Badge className="bg-emerald-600 gap-1 text-xs">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Todas as contas vinculadas
          </Badge>
        ) : (
          <Badge variant="outline" className="border-amber-400 text-amber-600 gap-1 text-xs">
            <AlertCircle className="w-3.5 h-3.5" />
            Vincule as contas restantes
          </Badge>
        )}
      </div>

      <div className="border rounded-md overflow-hidden max-h-[360px] overflow-y-auto">
        <Table>
          <TableHeader className="bg-muted/50 sticky top-0 z-10">
            <TableRow>
              <TableHead className="w-[45%]">Nome no Arquivo do Balancete</TableHead>
              <TableHead className="w-[40%]">Conta Correspondente no Sistema</TableHead>
              <TableHead className="text-right w-[15%]">Ações</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {contasNoArquivo.map((contaNome) => {
              const selectedId = mapping[contaNome] || ''
              const matchedAccount = accounts.find((a) => a.id === selectedId)

              return (
                <TableRow
                  key={contaNome}
                  className={!selectedId ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''}
                >
                  <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                    <div className="flex flex-col">
                      <span className="font-semibold text-sm">{contaNome}</span>
                      {contaNome.toLowerCase().includes('caixa') && (
                        <span className="text-[11px] text-muted-foreground">
                          Caixinha / Dinheiro
                        </span>
                      )}
                      {(contaNome.toLowerCase().includes('rende fácil') ||
                        contaNome.toLowerCase().includes('cdb') ||
                        contaNome.toLowerCase().includes('lp') ||
                        contaNome.toLowerCase().includes('aplicação')) && (
                        <span className="text-[11px] text-amber-600 font-medium">
                          Aplicação / Investimento
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Select
                      value={selectedId || 'none'}
                      onValueChange={(val) => onUpdateMapping(contaNome, val === 'none' ? '' : val)}
                    >
                      <SelectTrigger className="w-full h-9">
                        <SelectValue placeholder="Selecione uma conta cadastrada..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none" className="text-muted-foreground italic">
                          -- Não mapeada --
                        </SelectItem>
                        {accounts.map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            <div className="flex items-center gap-2">
                              <span>{acc.apelido}</span>
                              <Badge variant="outline" className="text-[10px] uppercase py-0 px-1">
                                {acc.tipo}
                              </Badge>
                            </div>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-right">
                    {!matchedAccount && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 gap-1 text-xs text-primary hover:text-primary"
                        onClick={() => onRequestCreateAccount(contaNome)}
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        Criar
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
