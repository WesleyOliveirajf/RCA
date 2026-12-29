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
