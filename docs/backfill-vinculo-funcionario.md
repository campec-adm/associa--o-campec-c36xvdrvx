# Backfill manual — vinculo 'associado' → 'funcionario' (11 members)

> **Este arquivo é um runbook, não código.** Não contém migration, hook ou lógica:
> as alterações devem ser executadas no **painel Skip Cloud → aba Collections**
> (ou por migration de backfill autorizada — ver opção B no fim). Nenhum arquivo
> em `pocketbase/migrations/` ou `pocketbase/hooks/` foi criado para este backfill.

## Contexto

- A coleção `employees` tem 12 pessoas; em `members` só Fellipe e Quiteria estão
  com `vinculo='funcionario'`. Os 11 abaixo estão com `vinculo='associado'` e
  precisam ser atualizados.
- Verificação de pré-condição feita por consulta de leitura à base em 14/12/2026:
  todos os 11 existem, com `vinculo='associado'` e `valormensal=105`.
- Rodapé do app permanece **0.0.448** (nenhuma versão nova).

## Regras inegociáveis

1. **Não alterar `valormensal`** — fica como está (105).
2. **Não tocar** em payments, finance_transactions, lançamentos de mensalidade ou Asaas.
3. **Não tocar** em Fellipe Neves Meira Lobo (`97x2jvda5y1y2et`) nem em
   Quiteria da Silva Santos Amancio (`quxsovqsbnlghmr`) — já estão `funcionario`
   (Quiteria tem `valormensal=0` por isenção, é correto).
4. Se algum registro não existir ou o `vinculo` não estiver mais `associado`,
   **não alterar** e reportar.

## Opção A — painel Skip Cloud (recomendada)

### Passo 1 — atualizar `members` (11 registros)

Coleção `members`, campo `vinculo`: trocar `associado` → `funcionario` em cada id:

| #   | id              | nome                             | CPF         |
| --- | --------------- | -------------------------------- | ----------- |
| 1   | dy3d3tyjq9fybsy | Ana Paula Ferreira Araujo        | 22260040845 |
| 2   | 2za0739m3njh6bj | Elisangela Balero de Carvalho    | 34376667897 |
| 3   | 5ih64nbe61lolew | Maria Gracineide Barbosa         | 24738509845 |
| 4   | 3wlz0wkq081iggp | Lisie Fonseca de Souza           | 40854839860 |
| 5   | qs4dxyj47yyapek | Rita de Cássia Alves Moreira     | 05492562886 |
| 6   | uaxblpluq7y7fvh | Carolina Silva Nogueira          | 32392262861 |
| 7   | nj1gnbp36458ksi | Maria Izabel de Andrade          | 07354794880 |
| 8   | lr01079c3rw8bfp | Mariana Ortiz de Camargo Rissato | 36081293831 |
| 9   | dt1fonuc8367v9h | Gisleide Pereira Felix Silva     | 38528339149 |
| 10  | 49anbw77ywtrpb9 | Genicleiton Andre da Silva       | 37632895850 |
| 11  | whmsw0dlqlbu2dm | Matheus Alves dos Santos         | 90087675897 |

### Passo 2 — trilha em `member_audit_log` (11 registros)

Um registro por membro, seguindo o padrão dos registros existentes da coleção
(exemplo real: `pq4dxm6rxe5n25o`, gravado pela "Correção automática 0.0.438"):

| campo        | valor                                                       |
| ------------ | ----------------------------------------------------------- |
| member       | relation → o id da tabela acima                             |
| campo        | `vinculo`                                                   |
| valor_antigo | `associado`                                                 |
| valor_novo   | `funcionario`                                               |
| usuario      | `Correção automática backfill vinculo funcionário`          |
| data         | data/hora da alteração (formato `2026-12-14 12:00:00.000Z`) |

### Passo 3 — conferência (leitura, não altera nada)

Confirmar por consulta na base:

- Os 11 ids acima estão com `vinculo='funcionario'` e `valormensal=105`.
- `member_audit_log` tem 11 registros novos com `campo='vinculo'`,
  `valor_antigo='associado'`, `valor_novo='funcionario'`.
- Fellipe (`97x2jvda5y1y2et`) e Quiteria (`quxsovqsbnlghmr`) intocados.
- Nenhum payment/finance_transaction alterado; nenhuma cobrança Asaas criada ou cancelada.

## Opção B — migration de backfill idempotente (só se autorizada)

Se o usuário autorizar, criar `pocketbase/migrations/0187_backfill_vinculo_funcionario.js`
seguindo o padrão já usado no projeto (correção 0.0.438 / 0121_isentos): buscar
cada um dos 11 ids, alterar `vinculo` apenas se estiver `associado`, gravar a
trilha em `member_audit_log` na mesma execução e tornar a migração no-op quando
reaplicada (idempotente). **Não criar sem autorização** — o pedido foi
"vincular e nada mais", sem migration nem hook.

## Situação atual desta entrega

- `db_query` nesta instância é **somente leitura** → os updates não puderam ser
  executados pelo agente; bloqueio reportado conforme previsto no pedido.
- Nenhum arquivo de código foi alterado; nenhum commit de código; rodapé 0.0.448.
