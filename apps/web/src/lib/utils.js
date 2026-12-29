const currencyFormatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const dateFormatter = new Intl.DateTimeFormat('pt-BR')

export function formatCurrency(value) {
  return currencyFormatter.format(value ?? 0)
}

export function formatDate(date) {
  if (!date) return '—'
  return dateFormatter.format(new Date(date))
}

export const ETAPAS = [
  { id: 'inativos', label: 'Inativos', cor: 'purple' },
  { id: 'primeiro_contato', label: '1º Contato', cor: 'blue' },
  { id: 'em_analise', label: 'Em Análise', cor: 'orange' },
  { id: 'lead_qualificado', label: 'Lead qualificado', cor: 'teal' },
  { id: 'nutricao', label: 'Nutrição', cor: 'sky' },
  { id: 'negociacao', label: 'Negociação', cor: 'amber' },
  { id: 'pos_venda', label: 'Pós-venda', cor: 'green' },
]

/** Espelha pipeline_cards.etapa em clientes.status (listagem de Clientes). */
export const ETAPA_PARA_STATUS = {
  inativos: 'inativo',
  primeiro_contato: 'em_contato',
  em_analise: 'em_contato',
  lead_qualificado: 'qualificado',
  nutricao: 'qualificado',
  negociacao: 'negociando',
  pos_venda: 'reativado',
}

export function statusFromEtapa(etapa) {
  return ETAPA_PARA_STATUS[etapa] ?? null
}

/** Nome visível no Kanban: fantasia → razão social → sisplan_id. */
export function cardDisplayName(cliente, fallback = 'Cliente sem nome') {
  if (!cliente) return fallback
  const fantasia = typeof cliente.nome_fantasia === 'string' ? cliente.nome_fantasia.trim() : ''
  const razao = typeof cliente.razao_social === 'string' ? cliente.razao_social.trim() : ''
  const sisplan = cliente.sisplan_id != null ? String(cliente.sisplan_id).trim() : ''
  return fantasia || razao || sisplan || fallback
}

/**
 * Merge de card do pipeline com payload cru (Realtime / UPDATE).
 * Preserva `cliente` e `tarefas_pendentes` se o incoming não trouxer esses objetos.
 */
export function mergePipelineCard(current = {}, incoming = {}) {
  if (!incoming || typeof incoming !== 'object') return current
  const merged = { ...current, ...incoming }

  const nextCliente = incoming.cliente
  const clientePopulado =
    nextCliente &&
    typeof nextCliente === 'object' &&
    Boolean(nextCliente.id || nextCliente.razao_social || nextCliente.nome_fantasia)
  if (!clientePopulado && current.cliente) {
    merged.cliente = current.cliente
  }

  if (!Array.isArray(incoming.tarefas_pendentes) && Array.isArray(current.tarefas_pendentes)) {
    merged.tarefas_pendentes = current.tarefas_pendentes
  }

  return merged
}

/** Funil compartilhado: qualquer usuário autenticado pode ver e mover cards nestas etapas. */
export const ETAPAS_FUNIL_ABERTO = ['inativos', 'primeiro_contato', 'em_analise', 'lead_qualificado']

export function etapaFunilAberto(etapa) {
  return ETAPAS_FUNIL_ABERTO.includes(etapa)
}

export function precisaLiberacaoParaMover({ etapaAtual, etapaDestino, liberado }) {
  return etapaAtual === 'lead_qualificado' && etapaDestino === 'negociacao' && !liberado
}

function ehGestor(perfil) {
  return ['supervisor', 'admin', 'superadmin'].includes(perfil)
}

export function podeInteragirComCard({ perfil, responsavelId, userId, etapaAtual }) {
  return ehGestor(perfil) || responsavelId === userId || etapaFunilAberto(etapaAtual)
}

export function podeMoverParaEtapa({ perfil, responsavelId, userId, etapaDestino }) {
  return ehGestor(perfil) || responsavelId === userId || etapaFunilAberto(etapaDestino)
}

export function podeMoverCard(ctx) {
  const { perfil, responsavelId, userId, etapaAtual, etapaDestino, liberado } = ctx
  if (!podeInteragirComCard({ perfil, responsavelId, userId, etapaAtual })) return false
  if (!podeMoverParaEtapa({ perfil, responsavelId, userId, etapaDestino })) return false
  return !precisaLiberacaoParaMover({ etapaAtual, etapaDestino, liberado })
}

export const MSG_LEAD_NAO_LIBERADO =
  'Este lead precisa ser liberado antes de avançar para a negociação.'

export function podeLiberar({ perfil, etapaAtual, liberado }) {
  return ehGestor(perfil) && etapaAtual === 'lead_qualificado' && !liberado
}

export const PRIORIDADE_CORES = {
  baixa: 'bg-slate-100 text-slate-700',
  media: 'bg-blue-100 text-blue-700',
  alta: 'bg-amber-100 text-amber-700',
  urgente: 'bg-red-100 text-red-700',
}

const COLUMN_ORDER_KEY = 'rca_kanban_column_order'
const CUSTOM_COLUMNS_KEY = 'rca_kanban_custom_columns'

export function getCustomColumns() {
  try {
    const stored = localStorage.getItem(CUSTOM_COLUMNS_KEY)
    if (stored) return JSON.parse(stored)
  } catch { /* ignore */ }
  return []
}

export function saveCustomColumns(columns) {
  try {
    localStorage.setItem(CUSTOM_COLUMNS_KEY, JSON.stringify(columns))
  } catch { /* ignore */ }
}

export function getPipelineColumns() {
  return [...ETAPAS, ...getCustomColumns()]
}

export function getColumnOrder() {
  try {
    const stored = localStorage.getItem(COLUMN_ORDER_KEY)
    if (stored) return JSON.parse(stored)
  } catch { /* ignore */ }
  return getPipelineColumns().map((e) => e.id)
}

export function saveColumnOrder(order) {
  try {
    localStorage.setItem(COLUMN_ORDER_KEY, JSON.stringify(order))
  } catch { /* ignore */ }
}

export function orderedEtapas(order, columns = getPipelineColumns()) {
  const etapaMap = Object.fromEntries(columns.map((e) => [e.id, e]))
  const ordered = order.map((id) => etapaMap[id]).filter(Boolean)
  const missing = columns.filter((col) => !order.includes(col.id))
  return [...ordered, ...missing]
}

export function createCustomColumn(label) {
  const normalized = label
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  const id = `custom_${normalized || 'coluna'}_${Date.now().toString(36)}`
  return { id, label: label.trim(), cor: 'slate', custom: true }
}

const COLUMN_LABELS_KEY = 'rca_kanban_column_labels'

export function getColumnLabels() {
  try {
    const stored = localStorage.getItem(COLUMN_LABELS_KEY)
    if (stored) return JSON.parse(stored)
  } catch { /* ignore */ }
  return {}
}

export function saveColumnLabels(labels) {
  try {
    localStorage.setItem(COLUMN_LABELS_KEY, JSON.stringify(labels))
  } catch { /* ignore */ }
}
