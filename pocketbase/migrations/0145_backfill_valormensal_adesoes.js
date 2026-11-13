migrate(
  (app) => {
    // Backfill de valormensal: associados ATIVOS (sem motivo_exclusao) que
    // entraram com valormensal = 0 pelo fluxo de adesão do portal recebem o
    // valor vigente da mensalidade (R$ 105,00).
    //
    // NÃO tocados (isentos legítimos ou já com valor):
    // - valormensal != 0 (já têm valor próprio, inclusive isencao_adm com valor)
    // - vinculo 'funcionario' ou 'diretoria' (isentos legítimos)
    // - motivo_exclusao preenchido (excluídos, mantêm histórico como está)
    const r = app
      .db()
      .newQuery(
        "UPDATE members SET valormensal = 105 WHERE vinculo = 'associado' AND (motivo_exclusao IS NULL OR motivo_exclusao = '') AND (valormensal IS NULL OR valormensal = 0)",
      )
      .execute()

    console.log('[0145_backfill_valormensal_adesoes]', 'associados corrigidos:', r.rowsAffected)
  },
  (app) => {
    // Reversão não restaurável: não há como distinguir os 0 legítimos dos
    // corrigidos após o backfill. No-op intencional.
    console.log('[0145_backfill_valormensal_adesoes] down: no-op (valormensal não é restaurado)')
  },
)
