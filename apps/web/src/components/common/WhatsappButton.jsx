import { useState } from 'react'
import { MessageCircle, X } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import {
  mensagemPadraoReativacao,
  montarLinkWhatsapp,
  normalizarTelefone,
} from '@/lib/whatsapp'

/**
 * Botão "WhatsApp": abre um modal com a mensagem editável e, ao confirmar,
 * abre o WhatsApp Web (wa.me) na conversa do cliente. Nada é enviado pelo sistema.
 */
export function WhatsappButton({ cliente, compact = false }) {
  const { profile } = useAuth()
  const [aberto, setAberto] = useState(false)
  const [mensagem, setMensagem] = useState('')

  const telefoneValido = Boolean(normalizarTelefone(cliente?.telefone))
  const nomeCliente = cliente?.nome_contato || cliente?.nome_fantasia || cliente?.razao_social

  function abrir(event) {
    event?.stopPropagation()
    setMensagem(
      mensagemPadraoReativacao({ nomeCliente, nomeVendedor: profile?.nome?.split(' ')[0] }),
    )
    setAberto(true)
  }

  function enviar(event) {
    event.preventDefault()
    const link = montarLinkWhatsapp(cliente?.telefone, mensagem)
    if (!link) return
    window.open(link, '_blank', 'noopener,noreferrer')
    setAberto(false)
  }

  const classes = compact
    ? 'inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100'
    : 'inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700'

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        disabled={!telefoneValido}
        title={telefoneValido ? 'Chamar no WhatsApp' : 'Telefone ausente ou inválido'}
        className={`${classes} disabled:cursor-not-allowed disabled:opacity-40`}
      >
        <MessageCircle size={compact ? 12 : 14} />
        WhatsApp
      </button>

      {aberto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm"
          onClick={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={enviar}
            className="w-full max-w-lg rounded-2xl bg-white shadow-2xl animate-fade-in-up"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Chamar no WhatsApp</h2>
                <p className="text-xs text-slate-500">
                  {nomeCliente} · {cliente?.telefone}
                </p>
              </div>
              <button type="button" onClick={() => setAberto(false)} className="btn-ghost btn-icon" aria-label="Fechar">
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 px-5 py-4">
              <label className="block space-y-1 text-xs font-medium text-slate-500">
                Mensagem (edite como quiser)
                <textarea
                  value={mensagem}
                  onChange={(e) => setMensagem(e.target.value)}
                  rows={5}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-rca-primary focus:ring-2 focus:ring-rca-primary/10"
                />
              </label>
              <p className="text-[11px] text-slate-400">
                O WhatsApp abre com o texto pronto. Você revisa e envia por lá.
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-4">
              <button
                type="button"
                onClick={() => setAberto(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <MessageCircle size={16} />
                Abrir WhatsApp
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
