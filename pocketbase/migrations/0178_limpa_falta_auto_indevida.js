// Migration 0178 (one-shot idempotente) — limpeza das ausências automáticas
// (origem='falta_auto') gravadas INDEVIDAMENTE pelo hook pilates_ausencia_
// automatica.js com relógio do servidor em UTC (3h à frente do Brasil):
// o primeiro acesso da manhã (~08:00 BRT = 11:00 UTC) via o dia como já
// encerrado e gravou falta de aulas que nem tinham começado.
//
// Apaga um falta_auto APENAS quando:
//  (a) o MESMO matricula+data tem presença de acesso OU manual (qualquer
//      slot) — o aluno veio, a falta é indevida; ou
//  (b) o falta_auto foi gravado ANTES do fim real da aula no horário do
//      Brasil (UTC-3): created < fim_da_aula(BRT) do próprio dia — ex. hoje
//      19/11, slots 0740/0840/0940 apagados às 11:0x–13:2x UTC.
//
// Idempotência (padrão do projeto): chave em system_notifications.dados_json
// ('migracao_0178_limp_falta_auto') gravada SÓ ao final, com total real.
// Sem $app/require nesta migration — usa o parâmetro app da migrate().
migrate(
  (app) => {
    const CHAVE = 'migracao_0178_limp_falta_auto'
    const FUSO_BRT_MIN = -180 // UTC-3, offset fixo do Brasil
    // Fim real de cada slot no horário do Brasil (espelha PILATES_SLOTS).
    const SLOT_FIM_BRT = {
      '0740': '08:30',
      '0840': '09:30',
      '0940': '10:30',
      1040: '11:30',
      1140: '12:30',
      1240: '13:30',
      1340: '14:30',
      1440: '15:30',
      1540: '16:30',
    }

    // Trilha em system_notifications (exigem campo tipo; lida=true).
    function notificar(titulo, msg) {
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const n = new Record(sysCol)
        n.set('tipo', 'migracao')
        n.set('titulo', titulo)
        n.set('mensagem', msg)
        n.set('lida', true)
        n.set('destinatario_perfil', 'admin')
        n.set('dados_json', JSON.stringify({ origem: 'migration_0178', chave: CHAVE }))
        app.save(n)
        return true
      } catch (errN) {
        console.log('[0178] Falha ao gravar notificação: ' + errN)
        return false
      }
    }

    try {
      // ---- Idempotência: one-shot já rodou? ----
      let jaAplicada = false
      try {
        const sysCol = app.findCollectionByNameOrId('system_notifications')
        const marks = app.findRecordsByFilter(
          sysCol,
          "tipo = 'migracao' && dados_json ~ {:chave}",
          '',
          1,
          0,
          { chave: CHAVE },
        )
        jaAplicada = marks.length > 0
      } catch (errChk) {
        console.log('[0178] Falha ao checar marcador: ' + errChk)
      }
      if (jaAplicada) {
        console.log('[0178] already applied — skipping')
        return
      }

      const resultado = { inicio: new Date().toISOString(), apagados: 0, motivo: [] }

      // ---- 1) Carregar todas as presenças/faltas ----
      const colPres = app.findCollectionByNameOrId('pilates_presencas')
      const todas = app.findRecordsByFilter(colPres, '', '-created', 0, 0)

      // ---- 2) Presenças legítimas por (data + matricula) e (data + cpf) ----
      //    origem 'acesso' OU 'manual' = o aluno esteve lá.
      const presMatDia = {} // 'data|matricula' -> true
      const presCpfDia = {} // 'data|cpf'       -> true
      for (let i = 0; i < todas.length; i++) {
        const p = todas[i]
        const origem = String(p.getString('origem') || '')
        if (origem !== 'acesso' && origem !== 'manual') continue
        const data = String(p.getString('data') || '')
        const mat = String(p.getString('matricula') || '')
        const cpf = String(p.getString('member_cpf') || '')
        if (data && mat) presMatDia[data + '|' + mat] = true
        if (data && cpf) presCpfDia[data + '|' + cpf] = true
      }

      // ---- 3) Apagar cada falta_auto indevida ----
      for (let i = 0; i < todas.length; i++) {
        const f = todas[i]
        const origem = String(f.getString('origem') || '')
        if (origem !== 'falta_auto') continue
        const fid = f.id
        const data = String(f.getString('data') || '')
        const slot = String(f.getString('slot') || '')
        const mat = String(f.getString('matricula') || '')
        const cpf = String(f.getString('member_cpf') || '')
        const createdUtc = String(f.getString('created') || '') // UTC ISO
        let motivo = ''

        // (a) presença de acesso/manual do mesmo matricula OU cpf no dia
        if (presMatDia[data + '|' + mat] || presCpfDia[data + '|' + cpf]) {
          motivo = 'presenca_mesmo_dia'
        } else if (createdUtc && slot) {
          // (b) gravado antes do FIM REAL da aula no horário do Brasil
          //     (ex. slot 0740 encerra 08:30 BRT = 11:30 UTC)
          const fimBRT = SLOT_FIM_BRT[slot]
          if (fimBRT) {
            // 'created' (UTC) - (-3h) = horário do Brasil
            const createdBRT = new Date(new Date(createdUtc).getTime() + FUSO_BRT_MIN * 60000)
            const fimBRTmin = Number(fimBRT.slice(0, 2)) * 60 + Number(fimBRT.slice(3, 5))
            const fimBRTDate = new Date(createdBRT)
            fimBRTDate.setUTCHours(Math.floor(fimBRTmin / 60), fimBRTmin % 60, 0, 0)
            if (createdBRT.getTime() < fimBRTDate.getTime()) {
              motivo = 'gravada_antes_do_fim_da_aula_BRT'
            }
          }
        }

        if (!motivo) continue
        try {
          app.delete(f)
          resultado.apagados++
          resultado.motivo.push(fid + ':' + motivo)
        } catch (errDel) {
          resultado.motivo.push('ERRO ao apagar ' + fid + ': ' + errDel)
        }
      }

      notificar(
        '[0178] Limpeza de faltas automáticas indevidas concluída',
        'Falta_auto apagadas: ' + resultado.apagados + '. Detalhe: ' + resultado.motivo.join(', '),
      )
    } catch (err) {
      notificar('[0178] ERRO na limpeza', String(err))
      throw err
    }
  },
  (app) => {
    // Down: nada a desfazer (a limpeza é definitiva).
  },
)
