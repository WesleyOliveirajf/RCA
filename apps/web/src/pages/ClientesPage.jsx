import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Users, RefreshCw, AlertCircle, Plus } from 'lucide-react'
import { useClientes } from '@/hooks/useClientes'
import { formatCurrency, formatDate } from '@/lib/utils'
import { Badge, STATUS_BADGE } from '@/components/common/Badge'
import { SearchInput } from '@/components/common/SearchInput'
import { EmptyState } from '@/components/common/EmptyState'
import { NovoClienteModal } from '@/components/clientes/NovoClienteModal'

const FILTROS_STATUS = [
  { value: '',           label: 'Todos' },
  { value: 'em_contato', label: 'Em contato' },
  { value: 'inativo',    label: 'Inativos' },
  { value: 'qualificado', label: 'Qualificados' },
  { value: 'negociando', label: 'Negociando' },
  { value: 'reativado',  label: 'Reativados' },
  { value: 'descartado', label: 'Descartados' },
  { value: 'desqualificado', label: 'Desqualificados' },
]

export function ClientesPage() {
  const [busca, setBusca] = useState('')
  const [filtroStatus, setFiltroStatus] = useState('')
  const [modalAberto, setModalAberto] = useState(false)

  const filtrosApi = useMemo(
    () => (filtroStatus ? { status: filtroStatus, limite: 200 } : { limite: 200 }),
    [filtroStatus]
  )

  const { clientes, loading, error, criarCliente, refetch } = useClientes(filtrosApi)

  const clientesFiltrados = useMemo(() => {
    if (!busca.trim()) return clientes
    const q = busca.toLowerCase()
    return clientes.filter(
      (c) =>
        (c.nome_fantasia ?? c.razao_social).toLowerCase().includes(q) ||
        c.cnpj?.toLowerCase().includes(q) ||
        c.telefone?.toLowerCase().includes(q) ||
        c.cidade?.toLowerCase().includes(q) ||
        c.segmento?.toLowerCase().includes(q),
    )
  }, [clientes, busca])

  async function handleSalvar(payload) {
    await criarCliente(payload)
    await refetch()
  }

  return (
    <div className="space-y-5 animate-fade-in-up">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Clientes</h1>
          <p className="text-sm text-slate-500">
            {loading ? 'Carregando...' : `${clientes.length} clientes cadastrados`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setModalAberto(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-rca-primary px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rca-primary/90"
          >
            <Plus size={14} />
            Novo cliente
          </button>
          <button
            onClick={refetch}
            disabled={loading}
            className="btn-ghost btn-sm text-slate-400 hover:text-rca-primary"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-600">
          <AlertCircle size={14} />
          {error}
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="w-full sm:max-w-xs">
          <SearchInput value={busca} onChange={setBusca} placeholder="Buscar por nome, CNPJ, telefone, cidade..." />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {FILTROS_STATUS.map((f) => (
            <button
              key={f.value}
              onClick={() => setFiltroStatus(f.value)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                filtroStatus === f.value
                  ? 'bg-rca-primary text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-rca-lg border border-slate-100 bg-white shadow-soft-sm">
        {loading && clientes.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400">
            <RefreshCw size={16} className="mr-2 animate-spin" />
            Carregando clientes...
          </div>
        ) : (
          <>
            <table className="w-full text-sm">
              <thead className="border-b border-slate-100 bg-slate-50 text-left">
                <tr>
                  <th className="px-4 py-3 font-medium text-slate-600">Cliente</th>
                  <th className="px-4 py-3 font-medium text-slate-600 hidden xl:table-cell">CNPJ</th>
                  <th className="px-4 py-3 font-medium text-slate-600 hidden xl:table-cell">Telefone</th>
                  <th className="px-4 py-3 font-medium text-slate-600 hidden sm:table-cell">Segmento</th>
                  <th className="px-4 py-3 font-medium text-slate-600 hidden md:table-cell">Cidade/UF</th>
                  <th className="px-4 py-3 font-medium text-slate-600 hidden lg:table-cell">Última compra</th>
                  <th className="px-4 py-3 font-medium text-slate-600">Valor hist.</th>
                  <th className="px-4 py-3 font-medium text-slate-600">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {clientesFiltrados.map((c) => {
                  const badgeCfg = STATUS_BADGE[c.status] ?? { variant: 'default', label: c.status }
                  return (
                    <tr key={c.id} className="group hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-3">
                        <Link
                          to={`/clientes/${c.id}`}
                          className="font-medium text-rca-primary hover:underline"
                        >
                          {c.nome_fantasia ?? c.razao_social}
                        </Link>
                        <p className="text-xs text-slate-400">{c.razao_social}</p>
                        <div className="mt-1 space-y-0.5 text-xs text-slate-500 xl:hidden">
                          <p>CNPJ: {c.cnpj ?? '—'}</p>
                          <p>Telefone: {c.telefone ?? '—'}</p>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 hidden xl:table-cell">{c.cnpj ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600 hidden xl:table-cell">{c.telefone ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600 hidden sm:table-cell">{c.segmento ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-600 hidden md:table-cell">
                        {c.cidade ? `${c.cidade}, ${c.estado}` : '—'}
                      </td>
                      <td className="px-4 py-3 text-slate-600 hidden lg:table-cell">{formatDate(c.ultima_compra)}</td>
                      <td className="px-4 py-3 font-medium text-slate-800">{formatCurrency(c.valor_historico)}</td>
                      <td className="px-4 py-3">
                        <Badge variant={badgeCfg.variant} dot>{badgeCfg.label}</Badge>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {clientesFiltrados.length === 0 && (
              <EmptyState
                icon={Users}
                title="Nenhum cliente encontrado"
                description="Ajuste os filtros ou tente outra busca."
              />
            )}

            {clientesFiltrados.length > 0 && (
              <div className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-400">
                {clientesFiltrados.length} de {clientes.length} clientes
              </div>
            )}
          </>
        )}
      </div>

      {modalAberto && (
        <NovoClienteModal onClose={() => setModalAberto(false)} onSalvar={handleSalvar} />
      )}
    </div>
  )
}
