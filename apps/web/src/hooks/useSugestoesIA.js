import { useCallback, useEffect, useRef, useState } from 'react'
import { isDemoMode } from '@/lib/supabase'
import { buscarSugestoes } from '@/lib/ia'

/**
 * Carrega as sugestões do dia uma vez, ao montar. Não reage ao Realtime nem a mudanças em `cards`,
 * para não gastar a cota da IA. `atualizar()` pede uma nova geração (a função limita a 2 por dia).
 *
 * `oculto` fica true quando a IA está desligada ou nada pôde ser carregado: o painel some,
 * e o Kanban nunca quebra por causa da IA.
 */
export function useSugestoesIA() {
  const [dados, setDados] = useState(null)
  const [carregando, setCarregando] = useState(!isDemoMode)
  const [oculto, setOculto] = useState(isDemoMode)

  // StrictMode roda o efeito duas vezes em desenvolvimento; a segunda não pode gastar outra chamada.
  const iniciou = useRef(false)
  const montado = useRef(true)

  const carregar = useCallback(async (atualizar) => {
    setCarregando(true)
    try {
      const resposta = await buscarSugestoes({ atualizar })
      if (!montado.current) return
      setDados(resposta)
      setOculto(false)
    } catch (err) {
      if (!montado.current) return
      // Desligada: some. Falha ao atualizar: mantém o que já estava na tela.
      if (err?.codigo === 'ia_desligada' || !atualizar) setOculto(true)
    } finally {
      if (montado.current) setCarregando(false)
    }
  }, [])

  useEffect(() => {
    montado.current = true
    if (!isDemoMode && !iniciou.current) {
      iniciou.current = true
      carregar(false)
    }
    return () => {
      montado.current = false
    }
  }, [carregar])

  const atualizar = useCallback(() => carregar(true), [carregar])

  return { dados, carregando, oculto, atualizar }
}
