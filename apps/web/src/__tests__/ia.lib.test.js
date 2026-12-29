import { describe, it, expect, vi, beforeEach } from 'vitest'

const invoke = vi.fn()
const rpc = vi.fn()
vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: (...args) => invoke(...args) }, rpc: (...args) => rpc(...args) },
  isDemoMode: false,
}))

import { organizarRelato, buscarSugestoes, IAError } from '@/lib/ia'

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

describe('lib/ia buscarSugestoes', () => {
  beforeEach(() => {
    invoke.mockReset()
    rpc.mockReset()
  })

  const resposta = { origem: 'ia', gerado_em: '2026-12-29T11:00:00Z', itens: [{ card_id: 'c1', acao: 'Ligar', canal: 'ligacao', motivo: 'm', feito: false }] }

  it('envia o contrato do pedido e devolve a resposta da função', async () => {
    invoke.mockResolvedValue({ data: resposta, error: null })
    expect(await buscarSugestoes()).toEqual(resposta)
    expect(invoke).toHaveBeenCalledWith('ia', { body: { acao: 'sugestoes', atualizar: false } })
    await buscarSugestoes({ atualizar: true })
    expect(invoke).toHaveBeenLastCalledWith('ia', { body: { acao: 'sugestoes', atualizar: true } })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('função fora do ar: cai nas regras do banco, com o motivo padrão', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('Failed to fetch') })
    rpc.mockResolvedValue({
      data: [
        { card_id: 'c1', tarefa_titulo: 'Enviar tabela' },
        { card_id: 'c2', tarefa_titulo: null },
      ],
      error: null,
    })
    const r = await buscarSugestoes()
    expect(rpc).toHaveBeenCalledWith('fn_ia_candidatos', { p_limite: 10 })
    expect(r.origem).toBe('regras')
    expect(r.itens).toEqual([
      { card_id: 'c1', acao: 'Enviar tabela', canal: 'ligacao', motivo: 'Selecionado pelas regras do sistema.', feito: false },
      { card_id: 'c2', acao: 'Fazer contato', canal: 'ligacao', motivo: 'Selecionado pelas regras do sistema.', feito: false },
    ])
  })

  it('503 ia_indisponivel vindo da função também usa as regras', async () => {
    invoke.mockResolvedValue({ data: null, error: erroHttp({ codigo: 'ia_indisponivel', mensagem: 'x' }) })
    rpc.mockResolvedValue({ data: [], error: null })
    expect((await buscarSugestoes()).itens).toEqual([])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('ia_desligada é repassada, sem usar as regras', async () => {
    invoke.mockResolvedValue({ data: null, error: erroHttp({ codigo: 'ia_desligada', mensagem: 'Desligada.' }) })
    const err = await buscarSugestoes().catch((e) => e)
    expect(err).toBeInstanceOf(IAError)
    expect(err.codigo).toBe('ia_desligada')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('acesso_negado também é repassado', async () => {
    invoke.mockResolvedValue({ data: null, error: erroHttp({ codigo: 'acesso_negado', mensagem: 'Sem acesso.' }) })
    const err = await buscarSugestoes().catch((e) => e)
    expect(err.codigo).toBe('acesso_negado')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('se até a RPC falhar, lança ia_indisponivel', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('Failed to fetch') })
    rpc.mockResolvedValue({ data: null, error: { message: 'boom' } })
    const err = await buscarSugestoes().catch((e) => e)
    expect(err.codigo).toBe('ia_indisponivel')
  })
})
