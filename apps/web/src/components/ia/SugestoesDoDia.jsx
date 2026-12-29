import { useMemo, useState } from 'react'
import { Sparkles, RefreshCw, ChevronDown, ChevronUp, Phone, MessageSquare, Mail, MapPin, Loader2 } from 'lucide-react'
import { isDemoMode } from '@/lib/supabase'
import { cardDisplayName } from '@/lib/utils'
import { useSugestoesIA } from '@/hooks/useSugestoesIA'

const CHAVE_RECOLHIDO = 'rca_ia_painel_recolhido'
const VISIVEIS_INICIAL = 3

const CANAIS = {
  ligacao: { label: 'Ligar', Icone: Phone },
  whatsapp: { label: 'WhatsApp', Icone: MessageSquare },
  email: { label: 'E-mail', Icone: Mail },
  visita: { label: 'Visitar', Icone: MapPin },
}

function lerRecolhido() {
  try {
    return localStorage.getItem(CHAVE_RECOLHIDO) === '1'
  } catch {
    return false
  }
}

function gravarRecolhido(valor) {
  try {
    localStorage.setItem(CHAVE_RECOLHIDO, valor ? '1' : '0')
  } catch {
    // sem armazenamento: o painel só não lembra o estado
  }
}

function horaLocal(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
}

/**
 * Painel "Sugestões do dia" acima do Kanban. A IA sugere, a pessoa decide:
 * o painel só abre o card; não move, não salva e não envia nada.
 */
export default function SugestoesDoDia({ cards, onAbrir }) {
  const { dados, carregando, oculto, atualizar } = useSugestoesIA()
  const [recolhido, setRecolhido] = useState(lerRecolhido)
  const [verTodas, setVerTodas] = useState(false)

  const porId = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards])

  if (isDemoMode || oculto) return null

  // Sugestão cujo card não está carregado na tela é ignorada.
  const itens = (dados?.itens ?? [])
    .map((item) => ({ item, card: porId.get(item.card_id) }))
    .filter(({ card }) => card)

  // Há sugestões, mas nenhum card correspondente (cards ainda carregando): não mostra um painel vazio.
  if (dados && dados.itens.length > 0 && itens.length === 0) return null

  const mostrados = verTodas ? itens : itens.slice(0, VISIVEIS_INICIAL)

  function alternarRecolhido() {
    const novo = !recolhido
    setRecolhido(novo)
    gravarRecolhido(novo)
  }

  return (
    <section
      aria-label="Sugestões do dia"
      className="rounded-2xl border border-rca-primary/15 bg-gradient-to-br from-indigo-50/70 to-white px-4 py-3 shadow-sm"
    >
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-slate-800">
          <Sparkles size={16} className="text-rca-primary" />
          Sugestões do dia
        </h3>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={atualizar}
            disabled={carregando}
            className="btn-ghost btn-sm inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {carregando ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
            Atualizar
          </button>
          <button
            type="button"
            onClick={alternarRecolhido}
            aria-expanded={!recolhido}
            className="btn-ghost btn-sm inline-flex items-center gap-1.5"
          >
            {recolhido ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            {recolhido ? 'Expandir' : 'Recolher'}
          </button>
        </div>
      </div>

      {!recolhido && (
        <div className="mt-2 space-y-2">
          {!dados && carregando && <p className="py-2 text-xs text-slate-400">Buscando sugestões...</p>}

          {dados && dados.itens.length === 0 && (
            <p className="py-2 text-xs text-slate-500">Nenhum contato prioritário para hoje.</p>
          )}

          {mostrados.map(({ item, card }, indice) => {
            const canal = Object.hasOwn(CANAIS, item.canal) ? CANAIS[item.canal] : CANAIS.ligacao
            const Icone = canal.Icone
            return (
              <div
                key={item.card_id}
                className={`flex flex-col gap-2 rounded-xl bg-white/80 px-3 py-2 sm:flex-row sm:items-center sm:justify-between ${
                  item.feito ? 'opacity-50' : ''
                }`}
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rca-primary/10 text-[11px] font-bold text-rca-primary">
                    {indice + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-800">
                      {cardDisplayName(card.cliente)}
                      <span className="ml-2 font-normal text-slate-600">{item.acao}</span>
                    </p>
                    <p className="text-xs text-slate-500">{item.motivo}</p>
                    {item.feito && <p className="text-[11px] font-semibold text-emerald-600">Contatado hoje</p>}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Icone size={12} />
                    {canal.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onAbrir(card)}
                    className="btn-secondary btn-sm"
                  >
                    Abrir
                  </button>
                </div>
              </div>
            )
          })}

          {itens.length > VISIVEIS_INICIAL && (
            <button
              type="button"
              onClick={() => setVerTodas((v) => !v)}
              className="text-xs font-semibold text-rca-primary hover:underline"
            >
              {verTodas ? 'Ver menos' : `Ver todas (${itens.length})`}
            </button>
          )}

          {dados && (
            <p className="text-[11px] text-slate-400">
              {dados.origem === 'ia'
                ? `Gerado por IA às ${horaLocal(dados.gerado_em)}. Confira antes de agir.`
                : 'Ordenado por regras do sistema (IA indisponível no momento)'}
            </p>
          )}
          <p className="text-[11px] text-slate-400">
            {dados?.origem === 'ia'
              ? 'Um resumo dos dados comerciais (sem nome, telefone, e-mail ou CNPJ) foi enviado a um serviço externo de IA.'
              : 'Esta lista usa só regras do sistema; nenhum dado foi enviado a serviço externo.'}
          </p>
        </div>
      )}
    </section>
  )
}
