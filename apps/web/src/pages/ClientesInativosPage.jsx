import { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { UserX, RefreshCw, AlertCircle, Plus } from 'lucide-react'
import { useClientes } from '@/hooks/useClientes'
import { formatCurrency, formatDate } from '@/lib/utils'
import { SearchInput } from '@/components/common/SearchInput'
import { EmptyState } from '@/components/common/EmptyState'
import { WhatsappButton } from '@/components/common/WhatsappButton'
import { NovoClienteModal } from '@/components/clientes/NovoClienteModal'

const FILTROS = { status: 'inativo', limite: 200 }

export function ClientesInativosPage() {
  const [busca, setBusca] = useState('')
  const [modalAberto, setModalAberto] = useState(false)

  const { clientes, loading, error, criarCliente, refetch } = useClientes(FILTROS)

  const clientesFiltrados = useMemo(() => {
    if (!busca.trim()) return clientes
    const q = busca.toLowerCase()
    return clientes.filter(
      (c) =>
        (c.nome_fantasia ?? c.razao_social).toLowerCase().includes(q) ||
        c.razao_social?.toLowerCase().includes(q) ||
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
          <h1 className="text-xl font-bold text-slate-900">Clientes Inativos</h1>
          <p className="text-sm text-slate-500">
            {loading ? 'Carregando...' : `${clientes.length} clientes inativos para reativar`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setModalAberto(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-rca-primary px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rca-primary/90"
          >
            <Plus size={14} />
            Cadastrar cliente inativo
          </button>
          <button
            onClick={refetch}
            disabled={loading}
            className="btn-ghost btn-sm text-slate-400 hover:text-rca-primary"
            aria-label="Atualizar"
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

      <div className="w-full sm:max-w-xs">
        <SearchInput value={busca} onChange={setBusca} placeholder="Buscar por nome, CNPJ, telefone, cidade..." />
      </div>

      <div className="overflow-hidden rounded-rca-lg border border-slate-100 bg-white shadow-soft-sm">
        {loading && clientes.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-sm text-slate-400">
            <RefreshCw size={16} className="mr-2 animate-spin" />
            Carregando clientes inativos...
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
                  <th className="px-4 py-3 font-medium text-slate-600 text-right">Contato</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {clientesFiltrados.map((c) => (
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
                      {c.cidade ? `${c.cidade}${c.estado ? `, ${c.estado}` : ''}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-600 hidden lg:table-cell">{formatDate(c.ultima_compra)}</td>
                    <td className="px-4 py-3 font-medium text-slate-800">{formatCurrency(c.valor_historico)}</td>
                    <td className="px-4 py-3 text-right">
                      <WhatsappButton cliente={c} compact />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {clientesFiltrados.length === 0 && (
              <EmptyState
                icon={UserX}
                title="Nenhum cliente inativo"
                description={
                  busca.trim()
                    ? 'Ajuste a busca ou cadastre um novo cliente inativo.'
                    : 'Cadastre um cliente inativo para começar a reativação.'
                }
              />
            )}

            {clientesFiltrados.length > 0 && (
              <div className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-400">
                {clientesFiltrados.length} de {clientes.length} clientes inativos
              </div>
            )}
          </>
        )}
      </div>

      {modalAberto && (
        <NovoClienteModal
          titulo="Cadastrar cliente inativo"
          subtitulo="O cliente entra como inativo e aparece na etapa Inativos do Pipeline."
          textoBotao="Salvar cliente inativo"
          onClose={() => setModalAberto(false)}
          onSalvar={handleSalvar}
        />
      )}
    </div>
  )
}
