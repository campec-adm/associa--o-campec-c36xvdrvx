import pb from '@/lib/pocketbase/client'

export interface SendFuneralEmailParams {
  targetEmail: string
  memberName?: string
  memberCpf?: string
}

export interface SendFuneralEmailResult {
  success: boolean
  isSmtpUnconfigured?: boolean
  message: string
  detail?: string
  publicUrl?: string
  targetEmail?: string
}

/**
 * Dispara envio de e-mail ao interessado com o link da página pública /auxilio-funeral.
 * O remetente oficial é o e-mail da associação (saccampec@gmail.com).
 * Caso o SMTP ainda não esteja configurado, trata graciosamente e retorna mensagem clara.
 */
export async function sendFuneralInfoEmail(
  params: SendFuneralEmailParams,
): Promise<SendFuneralEmailResult> {
  try {
    const res = await pb.send<SendFuneralEmailResult>(
      '/backend/v1/benefits/send-funeral-info-email',
      {
        method: 'POST',
        body: {
          targetEmail: params.targetEmail.trim().toLowerCase(),
          memberName: params.memberName?.trim() || '',
          memberCpf: params.memberCpf?.trim() || '',
        },
      },
    )

    return res
  } catch (err: unknown) {
    const msg =
      err instanceof Error
        ? err.message
        : 'Não foi possível solicitar o envio do e-mail. Verifique a conexão com o servidor.'

    return {
      success: false,
      isSmtpUnconfigured: true,
      message:
        'Não foi possível concluir o envio por e-mail no momento. O servidor SMTP oficial (saccampec@gmail.com) ainda não está configurado.',
      detail: msg,
    }
  }
}
