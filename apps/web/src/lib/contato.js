// Opções de tipo e resultado do contato: fonte única para o formulário (CardDetail) e para a proposta da IA.

export const TIPO_OPTIONS = [
  { value: 'ligacao', label: 'Ligação' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'E-mail' },
  { value: 'visita', label: 'Visita' },
  { value: 'pos_venda', label: 'Pós-venda' },
]

export const RESULTADO_OPTIONS = [
  { value: '', label: 'Sem resultado definido' },
  { value: 'sem_resposta', label: 'Sem resposta' },
  { value: 'sem_sucesso', label: 'Sem Sucesso' },
  { value: 'interessado', label: 'Interessado' },
  { value: 'sem_interesse', label: 'Sem interesse' },
  { value: 'agendar_retorno', label: 'Agendar retorno' },
  { value: 'pedido_realizado', label: 'Pedido realizado' },
  { value: 'reclamacao', label: 'Reclamação' },
  { value: 'outro', label: 'Outro' },
]

const comoMapa = (opcoes) => Object.fromEntries(opcoes.map((o) => [o.value, o.label]))

export const TIPO_LABELS = comoMapa(TIPO_OPTIONS)
export const RESULTADO_LABELS = comoMapa(RESULTADO_OPTIONS)
