import { useEffect, useRef, useState } from 'react'
import { Sparkles, Loader2, Check, X } from 'lucide-react'
import { isDemoMode } from '@/lib/supabase'
import { organizarRelato } from '@/lib/ia'
import { TIPO_LABELS, RESULTADO_LABELS } from '@/lib/contato'

const RELATO_MIN = 10
const RELATO_MAX = 2000

const DATA_RE = /^\d{4}-\d{2}-\d{2}$/
const DATA_HORA_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const texto = (v) => (typeof v === 'string' && v.trim() ? v : null)

/** A resposta vem de fora: só passa o que bate com as opções e formatos do formulário. */
function sanear(r) {
  const resumo = texto(r?.resumo)
  if (!resumo) return null
  return {
    resumo,
    tipo: Object.hasOwn(TIPO_LABELS, r.tipo) ? r.tipo : null,
    resultado: r.resultado && Object.hasOwn(RESULTADO_LABELS, r.resultado) ? r.resultado : null,
    proximo_contato: DATA_RE.test(r.proximo_contato) ? r.proximo_contato : null,
    tarefa_titulo: texto(r.tarefa_titulo),
    tarefa_agendada_para: DATA_HORA_RE.test(r.tarefa_agendada_para) ? r.tarefa_agendada_para : null,
  }
}

/** AAAA-MM-DD -> DD/MM/AAAA, sem passar por Date (evita deslocar o dia por fuso). */
function formatarData(iso) {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

function formatarDataHora(isoLocal) {
  const [data, hora] = isoLocal.split('T')
  return `${formatarData(data)} às ${hora}`
}

/** Só os campos preenchidos: aplicar nunca sobrescreve o formulário com null. */
function semNulos(objeto) {
  return Object.fromEntries(Object.entries(objeto).filter(([, v]) => v !== null && v !== undefined && v !== ''))
}

/**
 * Botão "Organizar com IA" e prévia da proposta. A IA sugere, a pessoa decide:
 * este componente não salva nada; "Aplicar" só entrega os campos para `onAplicar`.
 *
 * onAplicar({ contato, tarefa }): `contato` e `tarefa` trazem apenas campos não nulos,
 * com as mesmas chaves de contatoForm e tarefaForm.
 */
export default function OrganizarRelato({ card, relato, nomeContato, onAplicar }) {
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState(null)
  const [proposta, setProposta] = useState(null)
  const [substituir, setSubstituir] = useState(false)

  // A resposta só vale se o card e o relato continuam os mesmos de quando o pedido saiu.
  const atual = useRef({ cardId: card?.id, relato })
  atual.current = { cardId: card?.id, relato }
  const montado = useRef(true)
  useEffect(() => {
    montado.current = true
    return () => {
      montado.current = false
    }
  }, [])

  if (isDemoMode) return null

  const tamanho = relato.trim().length
  const curto = tamanho < RELATO_MIN
  const longo = tamanho > RELATO_MAX

  async function organizar() {
    const enviado = { cardId: card.id, relato: relato.trim() }
    setCarregando(true)
    setErro(null)
    setProposta(null)
    try {
      const resposta = await organizarRelato({
        card_id: enviado.cardId,
        relato: enviado.relato,
        nome_contato: nomeContato?.trim() || null,
      })
      const mudou = atual.current.cardId !== enviado.cardId || atual.current.relato.trim() !== enviado.relato
      if (!montado.current || mudou) return
      setSubstituir(false)
      const saneada = sanear(resposta)
      if (saneada === null) throw new Error('A IA devolveu uma resposta inválida. Preencha o contato manualmente.')
      setProposta(saneada)
    } catch (err) {
      if (!montado.current || atual.current.cardId !== enviado.cardId) return
      setErro(err?.message || 'Não foi possível organizar o relato agora.')
    } finally {
      if (montado.current) setCarregando(false)
    }
  }

  function aplicar() {
    const contato = semNulos({
      tipo: proposta.tipo,
      resultado: proposta.resultado,
      proximo_contato: proposta.proximo_contato,
      resumo: substituir ? proposta.resumo : null,
    })
    const tarefa = semNulos({
      tarefa_titulo: proposta.tarefa_titulo,
      tarefa_agendada_para: proposta.tarefa_agendada_para,
    })
    onAplicar({ contato, tarefa })
    setProposta(null)
  }

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={organizar}
          disabled={curto || longo || carregando}
          className="flex items-center gap-1.5 rounded-xl border border-rca-primary/30 bg-white px-3 py-1.5 text-xs font-semibold text-rca-primary transition-colors hover:bg-rca-primary/5 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {carregando ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {carregando ? 'Organizando...' : 'Organizar com IA'}
        </button>
        <p className="text-[11px] text-slate-400">
          O texto é enviado a um serviço externo de IA. Evite dados pessoais de terceiros.
        </p>
      </div>

      {longo && (
        <p className="text-[11px] text-amber-600">O relato passa de {RELATO_MAX} caracteres; reduza para usar a IA.</p>
      )}

      {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">{erro}</p>}

      {proposta && (
        <div className="space-y-2 rounded-xl border border-rca-primary/20 bg-white p-3 text-xs text-slate-600 shadow-sm">
          <p className="font-bold text-slate-800">Proposta da IA — confira antes de aplicar</p>
          <dl className="space-y-1">
            <div>
              <dt className="inline font-semibold text-slate-500">Resumo: </dt>
              <dd className="inline">{proposta.resumo}</dd>
            </div>
            {proposta.tipo && (
              <div>
                <dt className="inline font-semibold text-slate-500">Tipo: </dt>
                <dd className="inline">{TIPO_LABELS[proposta.tipo] ?? proposta.tipo}</dd>
              </div>
            )}
            {proposta.resultado && (
              <div>
                <dt className="inline font-semibold text-slate-500">Resultado: </dt>
                <dd className="inline">{RESULTADO_LABELS[proposta.resultado] ?? proposta.resultado}</dd>
              </div>
            )}
            {proposta.proximo_contato && (
              <div>
                <dt className="inline font-semibold text-slate-500">Próximo contato: </dt>
                <dd className="inline">{formatarData(proposta.proximo_contato)}</dd>
              </div>
            )}
            {proposta.tarefa_titulo && (
              <div>
                <dt className="inline font-semibold text-slate-500">Tarefa: </dt>
                <dd className="inline">
                  {proposta.tarefa_titulo}
                  {proposta.tarefa_agendada_para ? ` — ${formatarDataHora(proposta.tarefa_agendada_para)}` : ''}
                </dd>
              </div>
            )}
          </dl>

          <label className="flex items-center gap-2 text-[11px] text-slate-500">
            <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} />
            Substituir meu relato pelo texto organizado
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={aplicar}
              className="flex items-center gap-1.5 rounded-xl bg-rca-primary px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rca-primary/90"
            >
              <Check size={14} />
              Aplicar
            </button>
            <button
              type="button"
              onClick={() => setProposta(null)}
              className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50"
            >
              <X size={14} />
              Descartar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
