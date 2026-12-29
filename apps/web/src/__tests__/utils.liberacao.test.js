import { describe, it, expect } from 'vitest'
import {
  podeLiberar,
  precisaLiberacaoParaMover,
  podeMoverCard,
  MSG_LEAD_NAO_LIBERADO,
  cardDisplayName,
  mergePipelineCard,
} from '../lib/utils'

describe('precisaLiberacaoParaMover', () => {
  it('exige liberação para sair de lead_qualificado para negociacao', () => {
    expect(
      precisaLiberacaoParaMover({
        etapaAtual: 'lead_qualificado',
        etapaDestino: 'negociacao',
        liberado: false,
      })
    ).toBe(true)
  })

  it('permite avanço quando liberado', () => {
    expect(
      precisaLiberacaoParaMover({
        etapaAtual: 'lead_qualificado',
        etapaDestino: 'negociacao',
        liberado: true,
      })
    ).toBe(false)
  })

  it('permite retorno no funil aberto sem liberação', () => {
    expect(
      precisaLiberacaoParaMover({
        etapaAtual: 'lead_qualificado',
        etapaDestino: 'primeiro_contato',
        liberado: false,
      })
    ).toBe(false)
  })
})

describe('podeLiberar', () => {
  it('somente gestor libera lead ainda não liberado no funil qualificado', () => {
    expect(
      podeLiberar({ perfil: 'admin', etapaAtual: 'lead_qualificado', liberado: false })
    ).toBe(true)
    expect(podeLiberar({ perfil: 'vendedor', etapaAtual: 'lead_qualificado', liberado: false })).toBe(false)
  })
})

describe('podeMoverCard com liberação', () => {
  it('bloqueia vendedor sem liberação', () => {
    expect(
      podeMoverCard({
        perfil: 'vendedor',
        responsavelId: 'u1',
        userId: 'u1',
        etapaAtual: 'lead_qualificado',
        etapaDestino: 'negociacao',
        liberado: false,
      })
    ).toBe(false)
  })
})

describe('MSG_LEAD_NAO_LIBERADO', () => {
  it('explica que o lead precisa ser liberado', () => {
    expect(MSG_LEAD_NAO_LIBERADO).toContain('liberado')
  })
})

describe('cardDisplayName', () => {
  it('prioriza nome fantasia', () => {
    expect(cardDisplayName({ nome_fantasia: 'Loja X', razao_social: 'Loja X LTDA' })).toBe('Loja X')
  })

  it('usa razão social quando fantasia está vazia', () => {
    expect(cardDisplayName({ nome_fantasia: '  ', razao_social: 'VERA LUCIA' })).toBe('VERA LUCIA')
  })

  it('usa sisplan_id quando não há nome', () => {
    expect(cardDisplayName({ nome_fantasia: null, razao_social: '', sisplan_id: '60456198' })).toBe('60456198')
  })

  it('retorna fallback sem cliente', () => {
    expect(cardDisplayName(null)).toBe('Cliente sem nome')
  })
})

describe('mergePipelineCard', () => {
  const current = {
    id: 'card-1',
    etapa: 'negociacao',
    cliente: { id: 'c1', nome_fantasia: 'Loja Teste', cidade: 'SP' },
    tarefas_pendentes: [{ id: 't1', status: 'pendente' }],
  }

  it('preserva cliente quando o payload do banco não traz o objeto', () => {
    const merged = mergePipelineCard(current, { id: 'card-1', etapa: 'pos_venda', cliente_id: 'c1' })
    expect(merged.etapa).toBe('pos_venda')
    expect(merged.cliente).toEqual(current.cliente)
    expect(merged.tarefas_pendentes).toEqual(current.tarefas_pendentes)
  })

  it('não deixa cliente nulo do Realtime apagar dados já carregados', () => {
    const merged = mergePipelineCard(current, { id: 'card-1', etapa: 'pos_venda', cliente: null })
    expect(merged.cliente).toEqual(current.cliente)
  })

  it('aceita cliente populado quando o incoming traz o objeto', () => {
    const incomingCliente = { id: 'c1', nome_fantasia: 'Loja Nova', cidade: 'RJ' }
    const merged = mergePipelineCard(current, { id: 'card-1', cliente: incomingCliente })
    expect(merged.cliente).toEqual(incomingCliente)
  })
})
