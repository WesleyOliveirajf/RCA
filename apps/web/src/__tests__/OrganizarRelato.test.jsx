import { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const estado = vi.hoisted(() => ({ demo: false }))
vi.mock('@/lib/supabase', () => ({
  supabase: {},
  get isDemoMode() {
    return estado.demo
  },
}))
vi.mock('@/lib/ia', () => ({ organizarRelato: vi.fn() }))

import OrganizarRelato from '../components/ia/OrganizarRelato'
import { organizarRelato } from '@/lib/ia'

const RELATO = 'falei com a maria, pediu tabela, ligar terça 14h'

const PROPOSTA = {
  resumo: 'Cliente pediu a tabela de preços e novo contato na terça às 14h.',
  tipo: 'ligacao',
  resultado: 'agendar_retorno',
  proximo_contato: '2027-01-05',
  tarefa_titulo: 'Ligar sobre a tabela de preços',
  tarefa_agendada_para: '2027-01-05T14:00',
}

function adiado() {
  let resolver, rejeitar
  const promessa = new Promise((res, rej) => {
    resolver = res
    rejeitar = rej
  })
  return { promessa, resolver, rejeitar }
}

/** Mini formulário para exercitar o componente como o CardDetail faz. */
function Casa({ onAplicar, relatoInicial = RELATO, cardId = 'card-1' }) {
  const [relato, setRelato] = useState(relatoInicial)
  return (
    <div>
      <textarea aria-label="relato" value={relato} onChange={(e) => setRelato(e.target.value)} />
      <OrganizarRelato key={cardId} card={{ id: cardId }} relato={relato} nomeContato="Maria" onAplicar={onAplicar} />
    </div>
  )
}

const botao = () => screen.getByRole('button', { name: /organizar com ia/i })
const digitar = (texto) => fireEvent.change(screen.getByLabelText('relato'), { target: { value: texto } })

beforeEach(() => {
  cleanup()
  estado.demo = false
  organizarRelato.mockReset()
})

describe('OrganizarRelato', () => {
  it('não renderiza nada em modo demo', () => {
    estado.demo = true
    const { container } = render(<Casa onAplicar={vi.fn()} />)
    expect(container.querySelector('button')).toBeNull()
    expect(screen.queryByText(/organizar com ia/i)).toBeNull()
  })

  it('mostra o aviso de privacidade e desabilita com menos de 10 caracteres', () => {
    render(<Casa onAplicar={vi.fn()} relatoInicial="curto" />)
    expect(screen.getByText(/enviado a um serviço externo de IA/i)).toBeTruthy()
    expect(botao().disabled).toBe(true)
    digitar('agora tem tamanho suficiente')
    expect(botao().disabled).toBe(false)
  })

  it('desabilita acima de 2000 caracteres', () => {
    render(<Casa onAplicar={vi.fn()} relatoInicial={'x'.repeat(2001)} />)
    expect(botao().disabled).toBe(true)
    expect(screen.getByText(/passa de 2000/i)).toBeTruthy()
  })

  it('é um botão type=button (não envia o formulário do contato)', () => {
    render(<Casa onAplicar={vi.fn()} />)
    expect(botao().getAttribute('type')).toBe('button')
  })

  it('chama a IA com card, relato e nome do contato, e mostra a prévia sem aplicar nada', async () => {
    organizarRelato.mockResolvedValue(PROPOSTA)
    const onAplicar = vi.fn()
    render(<Casa onAplicar={onAplicar} />)
    fireEvent.click(botao())

    await screen.findByText(/Proposta da IA/i)
    expect(organizarRelato).toHaveBeenCalledWith({ card_id: 'card-1', relato: RELATO, nome_contato: 'Maria' })
    expect(screen.getByText(PROPOSTA.resumo)).toBeTruthy()
    expect(screen.getByText('05/01/2027')).toBeTruthy()
    expect(screen.getByText(/05\/01\/2027 às 14:00/)).toBeTruthy()
    expect(onAplicar).not.toHaveBeenCalled()
  })

  it('descarta campos malformados da resposta em vez de quebrar a tela', async () => {
    organizarRelato.mockResolvedValue({
      ...PROPOSTA,
      tipo: 'constructor',
      resultado: 'inventado',
      proximo_contato: 'amanhã',
      tarefa_agendada_para: '2027-01-05',
    })
    render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())
    await screen.findByText(/Proposta da IA/i)
    expect(screen.getByText(PROPOSTA.resumo)).toBeTruthy()
    expect(screen.queryByText('amanhã')).toBeNull()
  })

  it('resposta sem resumo vira aviso, sem proposta', async () => {
    organizarRelato.mockResolvedValue({ tipo: 'ligacao' })
    render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())
    await screen.findByText(/resposta inválida/i)
    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
  })

  it('Aplicar entrega só os campos preenchidos e mantém o relato do usuário por padrão', async () => {
    organizarRelato.mockResolvedValue({ ...PROPOSTA, tipo: null, tarefa_titulo: null, tarefa_agendada_para: null })
    const onAplicar = vi.fn()
    render(<Casa onAplicar={onAplicar} />)
    fireEvent.click(botao())
    await screen.findByText(/Proposta da IA/i)

    expect(screen.getByRole('checkbox').checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: /aplicar/i }))

    expect(onAplicar).toHaveBeenCalledTimes(1)
    const { contato, tarefa } = onAplicar.mock.calls[0][0]
    expect(contato).toEqual({ resultado: 'agendar_retorno', proximo_contato: '2027-01-05' })
    expect(contato).not.toHaveProperty('tipo') // null não sobrescreve
    expect(contato).not.toHaveProperty('resumo') // relato do usuário preservado
    expect(tarefa).toEqual({})
    expect(screen.getByLabelText('relato').value).toBe(RELATO)
    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
  })

  it('com a opção marcada, o resumo organizado também é entregue', async () => {
    organizarRelato.mockResolvedValue(PROPOSTA)
    const onAplicar = vi.fn()
    render(<Casa onAplicar={onAplicar} />)
    fireEvent.click(botao())
    await screen.findByText(/Proposta da IA/i)

    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: /aplicar/i }))

    const { contato, tarefa } = onAplicar.mock.calls[0][0]
    expect(contato.resumo).toBe(PROPOSTA.resumo)
    expect(contato.tipo).toBe('ligacao')
    expect(tarefa).toEqual({
      tarefa_titulo: 'Ligar sobre a tabela de preços',
      tarefa_agendada_para: '2027-01-05T14:00',
    })
  })

  it('Descartar fecha a prévia sem aplicar', async () => {
    organizarRelato.mockResolvedValue(PROPOSTA)
    const onAplicar = vi.fn()
    render(<Casa onAplicar={onAplicar} />)
    fireEvent.click(botao())
    await screen.findByText(/Proposta da IA/i)

    fireEvent.click(screen.getByRole('button', { name: /descartar/i }))
    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
    expect(onAplicar).not.toHaveBeenCalled()
  })

  it('o relato permanece após erro, e a mensagem aparece', async () => {
    const erro = Object.assign(new Error('A IA está indisponível no momento.'), { codigo: 'ia_indisponivel' })
    organizarRelato.mockRejectedValue(erro)
    render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())

    await screen.findByText('A IA está indisponível no momento.')
    expect(screen.getByLabelText('relato').value).toBe(RELATO)
    expect(botao().disabled).toBe(false)
  })

  it('durante a chamada o botão fica desabilitado', async () => {
    const d = adiado()
    organizarRelato.mockReturnValue(d.promessa)
    render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())

    expect(screen.getByRole('button', { name: /organizando/i }).disabled).toBe(true)
    d.resolver(PROPOSTA)
    await screen.findByText(/Proposta da IA/i)
  })

  it('descarta a resposta se o relato mudar durante a chamada', async () => {
    const d = adiado()
    organizarRelato.mockReturnValue(d.promessa)
    render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())

    digitar(RELATO + ' e mais um detalhe')
    d.resolver(PROPOSTA)

    await waitFor(() => expect(botao().disabled).toBe(false))
    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
  })

  it('descarta a resposta se o card mudar durante a chamada', async () => {
    const d = adiado()
    organizarRelato.mockReturnValue(d.promessa)
    const { rerender } = render(<Casa onAplicar={vi.fn()} cardId="card-1" />)
    fireEvent.click(botao())

    rerender(<Casa onAplicar={vi.fn()} cardId="card-2" />)
    d.resolver(PROPOSTA)
    await Promise.resolve()

    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
  })

  it('descarta a resposta se o componente for desmontado', async () => {
    const d = adiado()
    organizarRelato.mockReturnValue(d.promessa)
    const { unmount } = render(<Casa onAplicar={vi.fn()} />)
    fireEvent.click(botao())
    unmount()
    d.resolver(PROPOSTA)
    await Promise.resolve()
    expect(screen.queryByText(/Proposta da IA/i)).toBeNull()
  })
})
