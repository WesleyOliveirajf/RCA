import { describe, it, expect, vi, beforeEach } from 'vitest'

const invoke = vi.fn()
vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: (...args) => invoke(...args) } },
  isDemoMode: false,
}))

import { organizarRelato, IAError } from '@/lib/ia'

const CARD = '11111111-2222-3333-4444-555555555555'

function erroHttp(corpo, { json = true } = {}) {
  return {
    name: 'FunctionsHttpError',
    context: { json: json ? () => Promise.resolve(corpo) : () => Promise.reject(new Error('sem corpo')) },
  }
}

describe('lib/ia organizarRelato', () => {
  beforeEach(() => invoke.mockReset())

  it('envia o contrato do pedido e devolve a proposta', async () => {
    const proposta = { resumo: 'ok', tipo: null, resultado: null, proximo_contato: null, tarefa_titulo: null, tarefa_agendada_para: null }
    invoke.mockResolvedValue({ data: proposta, error: null })

    const r = await organizarRelato({ card_id: CARD, relato: 'um relato qualquer', nome_contato: 'Maria' })

    expect(r).toEqual(proposta)
    expect(invoke).toHaveBeenCalledWith('ia', {
      body: { acao: 'organizar_relato', card_id: CARD, relato: 'um relato qualquer', nome_contato: 'Maria' },
    })
  })

  it('não envia nome_contato vazio', async () => {
    invoke.mockResolvedValue({ data: {}, error: null })
    await organizarRelato({ card_id: CARD, relato: 'um relato qualquer', nome_contato: null })
    expect(invoke.mock.calls[0][1].body).not.toHaveProperty('nome_contato')
  })

  it('lê codigo e mensagem do corpo do erro HTTP', async () => {
    invoke.mockResolvedValue({
      data: null,
      error: erroHttp({ codigo: 'limite_usuario', mensagem: 'Limite atingido.' }),
    })
    const err = await organizarRelato({ card_id: CARD, relato: 'um relato qualquer' }).catch((e) => e)
    expect(err).toBeInstanceOf(IAError)
    expect(err.codigo).toBe('limite_usuario')
    expect(err.message).toBe('Limite atingido.')
  })

  it('corpo de erro ilegível ou fora do contrato vira ia_indisponivel', async () => {
    invoke.mockResolvedValue({ data: null, error: erroHttp(null, { json: false }) })
    const a = await organizarRelato({ card_id: CARD, relato: 'um relato qualquer' }).catch((e) => e)
    expect(a.codigo).toBe('ia_indisponivel')

    invoke.mockResolvedValue({ data: null, error: erroHttp({ foo: 'bar' }) })
    const b = await organizarRelato({ card_id: CARD, relato: 'um relato qualquer' }).catch((e) => e)
    expect(b.codigo).toBe('ia_indisponivel')
  })

  it('falha de rede (sem context) vira ia_indisponivel', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('Failed to fetch') })
    const err = await organizarRelato({ card_id: CARD, relato: 'um relato qualquer' }).catch((e) => e)
    expect(err.codigo).toBe('ia_indisponivel')
    expect(err.message).toContain('indisponível')
  })
})
