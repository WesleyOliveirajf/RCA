import { describe, it, expect } from 'vitest'
import {
  normalizarTelefone,
  montarLinkWhatsapp,
  mensagemPadraoReativacao,
} from '@/lib/whatsapp'

describe('normalizarTelefone', () => {
  it('acrescenta 55 em celular e fixo com DDD', () => {
    expect(normalizarTelefone('(11) 98765-4321')).toBe('5511987654321')
    expect(normalizarTelefone('11 3456-7890')).toBe('551134567890')
  })

  it('mantém número que já tem 55 e remove zero à esquerda', () => {
    expect(normalizarTelefone('+55 11 98765-4321')).toBe('5511987654321')
    expect(normalizarTelefone('011987654321')).toBe('5511987654321')
  })

  it('rejeita vazio ou curto demais', () => {
    expect(normalizarTelefone('')).toBeNull()
    expect(normalizarTelefone(null)).toBeNull()
    expect(normalizarTelefone('1234')).toBeNull()
  })
})

describe('montarLinkWhatsapp', () => {
  it('codifica a mensagem', () => {
    expect(montarLinkWhatsapp('11987654321', 'Olá, tudo bem?')).toBe(
      'https://wa.me/5511987654321?text=Ol%C3%A1%2C%20tudo%20bem%3F',
    )
  })

  it('sem mensagem devolve só o número e sem telefone válido devolve null', () => {
    expect(montarLinkWhatsapp('11987654321', '  ')).toBe('https://wa.me/5511987654321')
    expect(montarLinkWhatsapp('abc', 'oi')).toBeNull()
  })
})

describe('mensagemPadraoReativacao', () => {
  it('usa nomes quando existem', () => {
    const msg = mensagemPadraoReativacao({ nomeCliente: 'Padaria X', nomeVendedor: 'Ana' })
    expect(msg).toContain('Olá, Padaria X!')
    expect(msg).toContain('Aqui é Ana.')
  })

  it('funciona sem nomes', () => {
    expect(mensagemPadraoReativacao()).toMatch(/^Olá! Tudo bem\? Faz um tempo/)
  })
})
