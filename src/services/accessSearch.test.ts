import { describe, expect, it } from 'vitest'
import { nameMatches, nameServerFilter, normalizeText } from './accessSearch'

describe('normalizeText', () => {
  it('remove diacríticos e normaliza ambos os lados da comparação', () => {
    expect(normalizeText('JOÃO')).toBe('joao')
    expect(normalizeText('AUIÁR')).toBe('auiar')
    expect(normalizeText('JOSÉ')).toBe('jose')
    expect(normalizeText('Antônio')).toBe('antonio')
  })
})

describe('nameMatches (comparação cliente, sem acento dos DOIS lados)', () => {
  it('JOAO encontra JOÃO', () => {
    expect(nameMatches('JOÃO DA SILVA', 'JOAO')).toBe(true)
  })
  it('AUIAR encontra AUIÁR', () => {
    expect(nameMatches('AUIÁR SANTOS', 'AUIAR')).toBe(true)
  })
  it('JOSÉ encontrado por JOSE', () => {
    expect(nameMatches('JOSÉ ALMEIDA', 'JOSE')).toBe(true)
  })
  it('não casa nomes diferentes', () => {
    expect(nameMatches('MARIA SOUZA', 'JOAO')).toBe(false)
  })
})

describe('nameServerFilter (filtro do servidor, variantes acentuadas)', () => {
  it('expande o prefixo com variantes acentuadas em lower e UPPER', () => {
    const f = nameServerFilter('JOAO')
    // prefixo de 3 letras "joa" — "ão" (upper) e "ã" (lower) devem estar presentes
    expect(f).toContain("~ 'joã'")
    expect(f).toContain("~ 'joÃO'")
    expect(f).toContain("~ 'joa'")
  })

  it('AUIAR gera variantes com Á maiúsculo (registro gravado como AUIÁR)', () => {
    const f = nameServerFilter('AUIAR')
    expect(f).toContain("~ 'auiÁ'")
  })

  it('inclui o termo cru digitado pelo usuário', () => {
    expect(nameServerFilter('JOÃO')).toContain("~ 'JO'")
  })

  it('encurta o prefixo quando as combinações passam do limite', () => {
    const f = nameServerFilter('AAAA')
    expect(f).toContain("~ 'aa'")
  })
})
