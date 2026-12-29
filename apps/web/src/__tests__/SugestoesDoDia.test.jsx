import { StrictMode } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const estado = vi.hoisted(() => ({ demo: false }))
vi.mock('@/lib/supabase', () => ({
  supabase: {},
  get isDemoMode() {
    return estado.demo
  },
}))
vi.mock('@/lib/ia', () => ({ buscarSugestoes: vi.fn() }))

import SugestoesDoDia from '../components/ia/SugestoesDoDia'
import { buscarSugestoes } from '@/lib/ia'

const CHAVE = 'rca_ia_painel_recolhido'

// O localStorage do jsdom não está disponível neste ambiente (o Node define o dele, sem arquivo).
// Um armazenamento em memória basta para o painel e deixa o teste independente do ambiente.
function criarArmazenamento() {
  const dados = new Map()
  return {
    getItem: (k) => (dados.has(k) ? dados.get(k) : null),
    setItem: (k, v) => dados.set(k, String(v)),
    removeItem: (k) => dados.delete(k),
    clear: () => dados.clear(),
  }
}

const cards = Array.from({ length: 6 }, (_, i) => ({
  id: `card-${i + 1}`,
  cliente: { nome_fantasia: `Cliente ${i + 1}`, razao_social: `Razão ${i + 1}` },
}))

const item = (n, extra = {}) => ({
  card_id: `card-${n}`,
  acao: `Ação ${n}`,
  canal: 'ligacao',
  motivo: `Motivo ${n}`,
  feito: false,
  ...extra,
})

const respostaIa = (n = 5, extra = {}) => ({
  origem: 'ia',
  gerado_em: '2026-12-29T11:02:00Z',
  itens: Array.from({ length: n }, (_, i) => item(i + 1)),
  ...extra,
})

function erroIA(codigo) {
  return Object.assign(new Error('x'), { codigo })
}

beforeEach(() => {
  cleanup()
  vi.stubGlobal('localStorage', criarArmazenamento())
  estado.demo = false
  buscarSugestoes.mockReset()
})

describe('SugestoesDoDia', () => {
  it('com IA: mostra 3 itens, o rodapé de IA e "Ver todas"', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(5))
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)

    expect(await screen.findByText('Cliente 1')).toBeTruthy()
    expect(screen.getByText('Cliente 3')).toBeTruthy()
    expect(screen.queryByText('Cliente 4')).toBeNull()
    expect(screen.getByText('Motivo 1')).toBeTruthy()
    expect(screen.getByText(/Gerado por IA às .*Confira antes de agir/)).toBeTruthy()
    expect(screen.getByText(/enviado a um serviço externo de IA/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Ver todas (5)' }))
    expect(screen.getByText('Cliente 5')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ver menos' }))
    expect(screen.queryByText('Cliente 5')).toBeNull()
  })

  it('"Abrir" entrega o card ao Kanban', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(2))
    const onAbrir = vi.fn()
    render(<SugestoesDoDia cards={cards} onAbrir={onAbrir} />)
    await screen.findByText('Cliente 2')

    fireEvent.click(screen.getAllByRole('button', { name: 'Abrir' })[1])
    expect(onAbrir).toHaveBeenCalledWith(cards[1])
  })

  it('origem "regras": rodapé de regras do sistema', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(2, { origem: 'regras' }))
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    expect(await screen.findByText(/Ordenado por regras do sistema \(IA indisponível no momento\)/)).toBeTruthy()
    expect(screen.queryByText(/Gerado por IA/)).toBeNull()
    expect(screen.getByText(/nenhum dado foi enviado a serviço externo/)).toBeTruthy()
  })

  it('lista vazia: mensagem de nenhum contato prioritário', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(0))
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    expect(await screen.findByText('Nenhum contato prioritário para hoje.')).toBeTruthy()
  })

  it('falha total: oculta o painel', async () => {
    buscarSugestoes.mockRejectedValue(erroIA('ia_indisponivel'))
    const { container } = render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await waitFor(() => expect(buscarSugestoes).toHaveBeenCalled())
    await waitFor(() => expect(container.firstChild).toBeNull())
    expect(screen.queryByText('Sugestões do dia')).toBeNull()
  })

  it('IA desligada: oculta o painel', async () => {
    buscarSugestoes.mockRejectedValue(erroIA('ia_desligada'))
    const { container } = render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await waitFor(() => expect(container.firstChild).toBeNull())
  })

  it('card ausente é ignorado e não entra na contagem', async () => {
    buscarSugestoes.mockResolvedValue({
      ...respostaIa(0),
      itens: [item(1), item(99), item(2), item(3), item(4)],
    })
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('Cliente 1')
    expect(screen.queryByText('Ação 99')).toBeNull()
    expect(screen.getByRole('button', { name: 'Ver todas (4)' })).toBeTruthy()
  })

  it('sem nenhum card correspondente (cards ainda carregando) não mostra painel vazio', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(3))
    const { container } = render(<SugestoesDoDia cards={[]} onAbrir={vi.fn()} />)
    await waitFor(() => expect(buscarSugestoes).toHaveBeenCalled())
    await waitFor(() => expect(container.firstChild).toBeNull())
  })

  it('feito: esmaecido, com "Contatado hoje"', async () => {
    buscarSugestoes.mockResolvedValue({ ...respostaIa(0), itens: [item(1, { feito: true }), item(2)] })
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('Cliente 1')
    expect(screen.getAllByText('Contatado hoje')).toHaveLength(1)
    expect(screen.getByText('Cliente 1').closest('.opacity-50')).toBeTruthy()
    expect(screen.getByText('Cliente 2').closest('.opacity-50')).toBeNull()
  })

  it('recolher guarda o estado e esconde o conteúdo; ao voltar já abre recolhido', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(2))
    const { unmount } = render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('Cliente 1')

    fireEvent.click(screen.getByRole('button', { name: /recolher/i }))
    expect(localStorage.getItem(CHAVE)).toBe('1')
    expect(screen.queryByText('Cliente 1')).toBeNull()
    expect(screen.getByText('Sugestões do dia')).toBeTruthy()
    unmount()

    buscarSugestoes.mockResolvedValue(respostaIa(2))
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await waitFor(() => expect(screen.getByRole('button', { name: /expandir/i })).toBeTruthy())
    expect(screen.queryByText('Cliente 1')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /expandir/i }))
    expect(localStorage.getItem(CHAVE)).toBe('0')
    expect(await screen.findByText('Cliente 1')).toBeTruthy()
  })

  it('"Atualizar" pede nova geração e troca a lista', async () => {
    buscarSugestoes.mockResolvedValueOnce(respostaIa(1)).mockResolvedValueOnce({
      ...respostaIa(0),
      itens: [item(2)],
    })
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('Cliente 1')

    fireEvent.click(screen.getByRole('button', { name: /atualizar/i }))
    expect(await screen.findByText('Cliente 2')).toBeTruthy()
    expect(buscarSugestoes).toHaveBeenLastCalledWith({ atualizar: true })
    expect(screen.queryByText('Cliente 1')).toBeNull()
  })

  it('falha ao atualizar mantém as sugestões que já estavam na tela', async () => {
    buscarSugestoes.mockResolvedValueOnce(respostaIa(1)).mockRejectedValueOnce(erroIA('ia_indisponivel'))
    render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('Cliente 1')

    fireEvent.click(screen.getByRole('button', { name: /atualizar/i }))
    await waitFor(() => expect(buscarSugestoes).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.getByRole('button', { name: /atualizar/i }).disabled).toBe(false))
    expect(screen.getByText('Cliente 1')).toBeTruthy()
  })

  it('carrega uma vez só, mesmo em StrictMode, e não reage a mudanças em cards', async () => {
    buscarSugestoes.mockResolvedValue(respostaIa(2))
    const { rerender } = render(
      <StrictMode>
        <SugestoesDoDia cards={cards} onAbrir={vi.fn()} />
      </StrictMode>,
    )
    await screen.findByText('Cliente 1')
    expect(buscarSugestoes).toHaveBeenCalledTimes(1)

    rerender(
      <StrictMode>
        <SugestoesDoDia cards={[...cards]} onAbrir={vi.fn()} />
      </StrictMode>,
    )
    await Promise.resolve()
    expect(buscarSugestoes).toHaveBeenCalledTimes(1)
  })

  it('em modo demo não renderiza nada nem chama a IA', async () => {
    estado.demo = true
    const { container } = render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await Promise.resolve()
    expect(container.firstChild).toBeNull()
    expect(buscarSugestoes).not.toHaveBeenCalled()
  })

  it('o texto da IA é exibido como texto, nunca como HTML', async () => {
    buscarSugestoes.mockResolvedValue({
      ...respostaIa(0),
      itens: [item(1, { motivo: '<img src=x onerror="alert(1)">', acao: '<b>negrito</b>' })],
    })
    const { container } = render(<SugestoesDoDia cards={cards} onAbrir={vi.fn()} />)
    await screen.findByText('<img src=x onerror="alert(1)">')
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('b')).toBeNull()
  })
})
