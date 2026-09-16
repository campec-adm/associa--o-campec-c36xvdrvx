import React, { useState, useEffect, useCallback } from 'react'
import {
  Gift,
  Plus,
  ShieldCheck,
  HeartHandshake,
  Percent,
  CheckCircle2,
  XCircle,
  Users,
  Edit2,
  Trash2,
  UserPlus,
  Unlink,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import {
  getBenefits,
  createBenefit,
  updateBenefit,
  deleteBenefit,
  getBenefitMembers,
  linkMemberBenefit,
  unlinkMemberBenefit,
} from '@/services/benefits'
import { getAllMembersSimple } from '@/services/members'
import { Benefit, MemberBenefit, Member } from '@/types/association'

export default function BenefitsPage() {
  const { toast } = useToast()

  const [benefits, setBenefits] = useState<Benefit[]>([])
  const [loading, setLoading] = useState(true)

  // Modais
  const [benefitModalOpen, setBenefitModalOpen] = useState(false)
  const [editingBenefit, setEditingBenefit] = useState<Benefit | null>(null)
  const [formData, setFormData] = useState<Partial<Benefit>>({
    nome: '',
    descricao: '',
    icone: 'ShieldCheck',
    situacao: 'ativo',
  })

  // Modal de Associados Contemplados
  const [membersModalOpen, setMembersModalOpen] = useState(false)
  const [activeBenefit, setActiveBenefit] = useState<Benefit | null>(null)
  const [benefitMembers, setBenefitMembers] = useState<MemberBenefit[]>([])
  const [allMembers, setAllMembers] = useState<Member[]>([])
  const [selectedMemberToLink, setSelectedMemberToLink] = useState('')

  const fetchBenefitsList = useCallback(async () => {
    try {
      setLoading(true)
      const res = await getBenefits()
      setBenefits(res)
    } catch (err) {
      console.error(err)
      toast({
        title: 'Erro ao carregar benefícios',
        description: 'Não foi possível buscar a lista.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    fetchBenefitsList()
    getAllMembersSimple().then(setAllMembers).catch(console.error)
  }, [fetchBenefitsList])

  const handleOpenCreate = () => {
    setEditingBenefit(null)
    setFormData({
      nome: '',
      descricao: '',
      icone: 'ShieldCheck',
      situacao: 'ativo',
    })
    setBenefitModalOpen(true)
  }

  const handleOpenEdit = (b: Benefit) => {
    setEditingBenefit(b)
    setFormData({
      nome: b.nome,
      descricao: b.descricao,
      icone: b.icone || 'ShieldCheck',
      situacao: b.situacao,
    })
    setBenefitModalOpen(true)
  }

  const handleSaveBenefit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formData.nome?.trim()) {
      toast({ title: 'Atenção', description: 'O nome é obrigatório.', variant: 'destructive' })
      return
    }

    try {
      if (editingBenefit) {
        await updateBenefit(editingBenefit.id, formData)
        toast({ title: 'Sucesso', description: 'Benefício atualizado com sucesso!' })
      } else {
        await createBenefit(formData)
        toast({ title: 'Sucesso', description: 'Benefício criado com sucesso!' })
      }
      setBenefitModalOpen(false)
      fetchBenefitsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro ao salvar',
        description: err instanceof Error ? err.message : 'Falha na operação.',
        variant: 'destructive',
      })
    }
  }

  const handleDeleteBenefit = async (id: string) => {
    if (!confirm('Deseja realmente excluir este benefício?')) return
    try {
      await deleteBenefit(id)
      toast({ title: 'Sucesso', description: 'Benefício removido.' })
      fetchBenefitsList()
    } catch (err: unknown) {
      toast({
        title: 'Erro',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const handleOpenMembers = async (b: Benefit) => {
    setActiveBenefit(b)
    setMembersModalOpen(true)
    try {
      const res = await getBenefitMembers(b.id)
      setBenefitMembers(res)
    } catch (err) {
      console.error(err)
    }
  }

  const handleLinkMember = async () => {
    if (!activeBenefit || !selectedMemberToLink) return
    try {
      await linkMemberBenefit(selectedMemberToLink, activeBenefit.id)
      toast({ title: 'Associado vinculado!', description: 'Benefício concedido com sucesso.' })
      setSelectedMemberToLink('')
      const res = await getBenefitMembers(activeBenefit.id)
      setBenefitMembers(res)
    } catch (err: unknown) {
      toast({
        title: 'Erro ao vincular',
        description: err instanceof Error ? err.message : 'Falha ao vincular.',
        variant: 'destructive',
      })
    }
  }

  const handleUnlink = async (mbId: string) => {
    try {
      await unlinkMemberBenefit(mbId)
      toast({ title: 'Vínculo removido' })
      if (activeBenefit) {
        const res = await getBenefitMembers(activeBenefit.id)
        setBenefitMembers(res)
      }
    } catch (err: unknown) {
      toast({
        title: 'Erro ao desvincular',
        description: err instanceof Error ? err.message : 'Falha ao remover.',
        variant: 'destructive',
      })
    }
  }

  const renderIcon = (name?: string) => {
    if (name === 'HeartHandshake') return <HeartHandshake className="h-6 w-6 text-[#2E9E6B]" />
    if (name === 'Percent') return <Percent className="h-6 w-6 text-[#E07B39]" />
    return <ShieldCheck className="h-6 w-6 text-[#0F3A4D]" />
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-[#0F3A4D] flex items-center gap-2">
            <Gift className="h-7 w-7 text-[#2E9E6B]" />
            Catálogo de Benefícios & Convênios
          </h2>
          <p className="text-sm text-slate-500">
            Gerencie planos de saúde, seguro de vida, parcerias e vincule associados contemplados.
          </p>
        </div>

        <Button
          onClick={handleOpenCreate}
          className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D] gap-2 h-10 shadow-sm"
        >
          <Plus className="h-4 w-4" />
          Novo Benefício
        </Button>
      </div>

      {/* Cards de Benefícios */}
      {loading ? (
        <div className="p-12 text-center text-slate-500">Carregando benefícios...</div>
      ) : benefits.length === 0 ? (
        <div className="p-12 text-center text-slate-500">Nenhum benefício cadastrado.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {benefits.map((b) => (
            <div
              key={b.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:shadow-md transition-shadow"
            >
              <div>
                <div className="flex items-center justify-between mb-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-50 border border-teal-100">
                    {renderIcon(b.icone)}
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      b.situacao === 'ativo'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-slate-100 text-slate-500'
                    }
                  >
                    {b.situacao === 'ativo' ? 'Ativo' : 'Inativo'}
                  </Badge>
                </div>

                <h3 className="text-base font-bold text-[#1A2B3C] mb-1">{b.nome}</h3>
                <p className="text-xs text-slate-500 line-clamp-3">
                  {b.descricao || 'Sem descrição cadastrada.'}
                </p>
              </div>

              <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenMembers(b)}
                  className="h-8 text-xs gap-1.5 text-teal-900 border-teal-200 hover:bg-teal-50"
                >
                  <Users className="h-3.5 w-3.5 text-[#2E9E6B]" />
                  Associados Contemplados
                </Button>

                <div className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => handleOpenEdit(b)}
                    className="h-8 w-8 text-slate-600 hover:bg-slate-100"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => handleDeleteBenefit(b.id)}
                    className="h-8 w-8 text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal Criar / Editar Benefício */}
      <Dialog open={benefitModalOpen} onOpenChange={setBenefitModalOpen}>
        <DialogContent className="max-w-[500px] rounded-xl border-t-4 border-t-[#2E9E6B] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D]">
              {editingBenefit ? 'Editar Benefício' : 'Novo Benefício'}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveBenefit} className="space-y-4 py-2 text-xs">
            <div>
              <label className="font-semibold text-slate-700 block mb-1">Nome do Benefício *</label>
              <Input
                required
                value={formData.nome || ''}
                onChange={(e) => setFormData({ ...formData, nome: e.target.value })}
                placeholder="Ex: Convênio Farmácia"
                className="h-9"
              />
            </div>

            <div>
              <label className="font-semibold text-slate-700 block mb-1">Descrição</label>
              <Textarea
                rows={3}
                value={formData.descricao || ''}
                onChange={(e) => setFormData({ ...formData, descricao: e.target.value })}
                placeholder="Detalhes da cobertura ou desconto..."
                className="text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-slate-700 block mb-1">Ícone</label>
                <Select
                  value={formData.icone || 'ShieldCheck'}
                  onValueChange={(val) => setFormData({ ...formData, icone: val })}
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ShieldCheck">Escudo / Seguro</SelectItem>
                    <SelectItem value="HeartHandshake">Saúde / Apoio</SelectItem>
                    <SelectItem value="Percent">Descontos / Convênio</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <label className="font-semibold text-slate-700 block mb-1">Situação</label>
                <Select
                  value={formData.situacao || 'ativo'}
                  onValueChange={(val: 'ativo' | 'inativo') =>
                    setFormData({ ...formData, situacao: val })
                  }
                >
                  <SelectTrigger className="h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ativo">Ativo</SelectItem>
                    <SelectItem value="inativo">Inativo</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setBenefitModalOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-[#0F3A4D] text-white hover:bg-[#0C2F3D]">
                Salvar Benefício
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Associados Contemplados (N:N) */}
      <Dialog open={membersModalOpen} onOpenChange={setMembersModalOpen}>
        <DialogContent className="max-w-[650px] rounded-xl border-t-4 border-t-[#0F3A4D] p-6 shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-[#0F3A4D] flex items-center gap-2">
              <Users className="h-5 w-5 text-[#2E9E6B]" />
              Associados Vinculados: {activeBenefit?.nome}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Vincular Novo */}
            <div className="flex items-center gap-2 rounded-lg bg-teal-50/60 p-3 border border-teal-200">
              <Select value={selectedMemberToLink} onValueChange={setSelectedMemberToLink}>
                <SelectTrigger className="h-9 bg-white flex-1 text-xs">
                  <SelectValue placeholder="Selecione um associado para incluir..." />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {allMembers.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.nome} (CPF: {m.cpf || '-'})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={handleLinkMember}
                disabled={!selectedMemberToLink}
                className="bg-[#2E9E6B] text-white hover:bg-[#258257] gap-1 h-9 text-xs"
              >
                <UserPlus className="h-3.5 w-3.5" /> Vincular
              </Button>
            </div>

            {/* Lista dos já vinculados */}
            <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {benefitMembers.length === 0 ? (
                <div className="p-6 text-center text-slate-500">
                  Nenhum associado vinculado a este benefício até o momento.
                </div>
              ) : (
                benefitMembers.map((mb) => (
                  <div
                    key={mb.id}
                    className="p-3 flex items-center justify-between hover:bg-slate-50"
                  >
                    <div>
                      <div className="font-bold text-[#1A2B3C]">
                        {mb.expand?.member?.nome || 'Associado'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        CPF: {mb.expand?.member?.cpf || '-'} &bull; Início:{' '}
                        {mb.data_inicio
                          ? new Date(mb.data_inicio).toLocaleDateString('pt-BR')
                          : '-'}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleUnlink(mb.id)}
                      className="text-red-500 hover:bg-red-50 h-8 gap-1 text-xs"
                    >
                      <Unlink className="h-3.5 w-3.5" /> Desvincular
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setMembersModalOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
