import { supabase } from './supabase'

const MENSAGEM_PADRAO = 'A IA está indisponível no momento. Preencha o contato manualmente.'

/** Erro da Edge Function "ia", com o `codigo` do contrato (ex.: limite_usuario, ia_desligada). */
export class IAError extends Error {
  constructor(codigo, mensagem) {
    super(mensagem || MENSAGEM_PADRAO)
    this.name = 'IAError'
    this.codigo = codigo
  }
}

/**
 * Em FunctionsHttpError o corpo da resposta fica em `error.context`.
 * Qualquer outra falha (rede, relay, corpo ilegível) vira "indisponível".
 */
async function lerErro(error) {
  try {
    const corpo = await error.context.json()
    if (corpo && typeof corpo.codigo === 'string') {
      return new IAError(corpo.codigo, corpo.mensagem)
    }
  } catch {
    // corpo ilegível: cai no erro padrão
  }
  return new IAError('ia_indisponivel', MENSAGEM_PADRAO)
}

/**
 * Pede à IA que organize o relato. Só devolve uma proposta: não salva nada.
 * @returns {Promise<{resumo: string, tipo: string|null, resultado: string|null, proximo_contato: string|null, tarefa_titulo: string|null, tarefa_agendada_para: string|null}>}
 */
export async function organizarRelato({ card_id, relato, nome_contato }) {
  const body = { acao: 'organizar_relato', card_id, relato }
  if (nome_contato) body.nome_contato = nome_contato
  const { data, error } = await supabase.functions.invoke('ia', { body })
  if (error) throw await lerErro(error)
  return data
}

const MOTIVO_REGRAS = 'Selecionado pelas regras do sistema.'

/**
 * Plano B do F1: a função está fora do ar, mas o banco ainda responde.
 * A RPC roda com o JWT do usuário (RLS ativo) e já filtra e ordena por pontos.
 */
async function sugestoesPelasRegras() {
  const { data, error } = await supabase.rpc('fn_ia_candidatos', { p_limite: 10 })
  if (error) throw new IAError('ia_indisponivel', MENSAGEM_PADRAO)
  return {
    origem: 'regras',
    gerado_em: new Date().toISOString(),
    itens: (data ?? []).map((c) => ({
      card_id: c.card_id,
      acao: c.tarefa_titulo || 'Fazer contato',
      canal: 'ligacao',
      motivo: MOTIVO_REGRAS,
      feito: false,
    })),
  }
}

/**
 * Sugestões do dia: até 10 clientes para contatar, em ordem, com motivo e canal.
 * Se a função estiver indisponível, cai nas regras do banco. `ia_desligada` (e qualquer
 * outro código do contrato) é repassado: o painel deve se esconder.
 * @returns {Promise<{origem: 'ia'|'regras', gerado_em: string, itens: {card_id: string, acao: string, canal: string, motivo: string, feito: boolean}[]}>}
 */
export async function buscarSugestoes({ atualizar = false } = {}) {
  const { data, error } = await supabase.functions.invoke('ia', { body: { acao: 'sugestoes', atualizar } })
  if (!error) return data
  const erroIA = await lerErro(error)
  if (erroIA.codigo !== 'ia_indisponivel') throw erroIA
  return sugestoesPelasRegras()
}
