import pb from '@/lib/pocketbase/client'
import { Benefit, MemberBenefit } from '@/types/association'

export async function getBenefits() {
  return await pb.collection('benefits').getFullList<Benefit>({
    sort: 'nome',
  })
}

export async function createBenefit(data: Partial<Benefit>) {
  return await pb.collection('benefits').create<Benefit>(data)
}

export async function updateBenefit(id: string, data: Partial<Benefit>) {
  return await pb.collection('benefits').update<Benefit>(id, data)
}

export async function deleteBenefit(id: string) {
  return await pb.collection('benefits').delete(id)
}

export async function getMemberBenefits(memberId: string) {
  return await pb.collection('member_benefits').getFullList<MemberBenefit>({
    filter: `member = '${memberId}'`,
    expand: 'benefit',
    sort: '-created',
  })
}

export async function getBenefitMembers(benefitId: string) {
  return await pb.collection('member_benefits').getFullList<MemberBenefit>({
    filter: `benefit = '${benefitId}'`,
    expand: 'member',
    sort: '-created',
  })
}

export async function linkMemberBenefit(
  memberId: string,
  benefitId: string,
  dataInicio?: string,
  dataFim?: string,
) {
  return await pb.collection('member_benefits').create<MemberBenefit>({
    member: memberId,
    benefit: benefitId,
    data_inicio: dataInicio || new Date().toISOString(),
    data_fim: dataFim || undefined,
    status: 'ativo',
  })
}

export async function unlinkMemberBenefit(id: string) {
  return await pb.collection('member_benefits').delete(id)
}
