import { useState } from 'react'
import { AlertCircle, Loader2, X } from 'lucide-react'

const CLIENTE_INICIAL = {
  razao_social: '',
  nome_fantasia: '',
  cnpj: '',
  telefone: '',
  email: '',
  endereco: '',
  cidade: '',
  estado: '',
  segmento: '',
}

/**
 * Modal de cadastro manual. Sempre cria o cliente com status `inativo`
 * (o card em `inativos` é criado pela API / RPC fn_criar_cliente).
 */
export function NovoClienteModal({
  onClose,
  onSalvar,
  titulo = 'Cadastrar cliente manualmente',
  subtitulo = 'Cliente criado fora da importação SISPLAN.',
  textoBotao = 'Salvar cliente',
}) {
  const [cliente, setCliente] = useState(CLIENTE_INICIAL)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState(null)

  const set = (campo) => (valor) => setCliente((prev) => ({ ...prev, [campo]: valor }))

  async function handleSubmit(event) {
    event.preventDefault()
    const razaoSocial = cliente.razao_social.trim()

    if (!razaoSocial) {
      setErro('Informe a razão social do cliente.')
      return
    }

    if (cliente.email && !cliente.email.includes('@')) {
      setErro('Informe um e-mail válido ou deixe o campo vazio.')
      return
    }

    const payload = Object.fromEntries(
      Object.entries({ ...cliente, razao_social: razaoSocial, status: 'inativo' })
        .map(([key, value]) => [key, typeof value === 'string' ? value.trim() : value])
        .filter(([, value]) => value !== '')
    )

    setSalvando(true)
    setErro(null)
    try {
      await onSalvar(payload)
      onClose()
    } catch (err) {
      setErro(err.message ?? 'Não foi possível cadastrar o cliente.')
    } finally {
      setSalvando(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4 backdrop-blur-sm">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl animate-fade-in-up">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">{titulo}</h2>
            <p className="text-xs text-slate-500">{subtitulo}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost btn-icon">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Razão social *" value={cliente.razao_social} onChange={set('razao_social')} />
            <Field label="Nome fantasia" value={cliente.nome_fantasia} onChange={set('nome_fantasia')} />
            <Field label="CNPJ" value={cliente.cnpj} onChange={set('cnpj')} />
            <Field label="Telefone" value={cliente.telefone} onChange={set('telefone')} />
            <Field label="E-mail" type="email" value={cliente.email} onChange={set('email')} />
            <Field label="Segmento" value={cliente.segmento} onChange={set('segmento')} />
            <Field label="Cidade" value={cliente.cidade} onChange={set('cidade')} />
            <Field label="Estado" value={cliente.estado} onChange={set('estado')} />
          </div>

          <Field label="Endereço" value={cliente.endereco} onChange={set('endereco')} />

          {erro && (
            <div className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
              <AlertCircle size={14} />
              {erro}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={salvando}
              className="inline-flex items-center gap-2 rounded-xl bg-rca-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rca-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {salvando && <Loader2 size={16} className="animate-spin" />}
              {textoBotao}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function Field({ label, value, onChange, type = 'text' }) {
  return (
    <label className="block space-y-1 text-xs font-medium text-slate-500">
      {label}
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition-colors focus:border-rca-primary focus:ring-2 focus:ring-rca-primary/10"
      />
    </label>
  )
}
