import { describe, expect, it } from 'vitest'
import { nameMatches, nameServerFilter } from './accessSearch'

describe('nameMatches (comparação cliente, sem acento dos DOIS lados)', () => {
  it('casa palavra única ignorando acento', () => {
    expect(nameMatches('JOÃO DA SILVA', 'JOAO')).toBe(true)
  })

  it('casa quando o acento está no TERMO (AUIÁR → AUIAR)', () => {
    expect(nameMatches('AUIÁR SANTOS', 'AUIAR')).toBe(true)
  })

  it('casa termo com acento contra nome sem acento', () => {
    expect(nameMatches('JOSE ALMEIDA', 'JOSÉ')).toBe(true)
  })

  it('não casa quando a palavra não existe no nome', () => {
    expect(nameMatches('MARIA SOUZA', 'JOAO')).toBe(false)
  })

  it('MULTI-PALAVRA: todas as palavras devem casar (AND), em qualquer ordem no nome', () => {
    expect(nameMatches('MARCO AURELIO COSTA DE SOUZA', 'marco aurelio')).toBe(true)
    expect(nameMatches('MARCO AURELIO COSTA DE SOUZA', 'aurelio souza')).toBe(true)
    expect(nameMatches('MARCO AURELIO COSTA DE SOUZA', 'marco aurelio costa')).toBe(true)
  })

  it('MULTI-PALAVRA: se UMA palavra não casa, o termo não casa', () => {
    // dezenas de MARCO ANTONIO não podem casar com "marco aurelio"
    expect(nameMatches('MARCO ANTONIO SILVA', 'marco aurelio')).toBe(false)
    expect(nameMatches('MARCONDES PINTO', 'marco aurelio')).toBe(false)
    expect(nameMatches('MARCO AURELIO COSTA', 'marco aurelio breno')).toBe(false)
  })

  it('MULTI-PALAVRA: sem acento dos dois lados', () => {
    expect(nameMatches('MARCO AURÉLIO SOUZA', 'marco aurelio')).toBe(true)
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

  it('MULTI-PALAVRA: combina os prefixos das palavras com AND', () => {
    const f = nameServerFilter('MARCO AURELIO')
    expect(f).toContain("~ 'mar'")
    expect(f).toContain("~ 'aur'")
    expect(f).toMatch(/&&/)
    // o grupo de "aurelio" não pode ter vazado prefixo de "marco"
    expect(f).not.toMatch(/\(nome ~ 'mar[^)]*&& nome ~ 'mar/)
  })

  it('MULTI-PALAVRA: aceita até 3 palavras', () => {
    const f = nameServerFilter('MARCO AURELIO COSTA DE SOUZA')
    expect(f).toContain("~ 'cos'")
    expect(f).not.toContain("~ 'sou'") // 4ª palavra é descartada
  })

  it('MULTI-PALAVRA: cada palavra encurta o PRÓPRIO prefixo ao estourar variantes', () => {
    // "aaa" (11 variantes por letra) estoura em 3 letras e encurta p/ "aa";
    // "b" (sem variantes) mantém o prefixo de 1 letra
    const f = nameServerFilter('b aaa')
    expect(f).toContain("~ 'b'")
    expect(f).toContain("~ 'aa'")
  })
})
