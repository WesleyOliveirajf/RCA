-- Assistente de IA: cache de sugestões, registro de uso e seleção de candidatos.
-- Ver docs/SDD_Assistente_IA.md (seção 5). Idempotente: pode ser reaplicada.

-- O banco remoto já possui esta coluna (usada por fn_criar_cliente); as migrations antigas não a criam.
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS nome_contato TEXT;

CREATE TABLE IF NOT EXISTS public.ia_sugestoes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  dia DATE NOT NULL,
  origem TEXT NOT NULL CHECK (origem IN ('ia', 'regras')),
  modelo TEXT,
  itens JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, dia)
);
CREATE INDEX IF NOT EXISTS idx_ia_sugestoes_dia ON public.ia_sugestoes(dia);

-- Nunca guardar prompt, relato ou resposta nesta tabela
CREATE TABLE IF NOT EXISTS public.ia_uso (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  funcao TEXT NOT NULL CHECK (funcao IN ('sugestoes', 'organizar_relato')),
  modelo TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sucesso', 'limite', 'timeout', 'erro', 'invalido')),
  tokens_entrada INTEGER,
  tokens_saida INTEGER,
  latencia_ms INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ia_uso_modelo_data ON public.ia_uso(modelo, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_uso_usuario_data ON public.ia_uso(usuario_id, funcao, created_at DESC);

ALTER TABLE public.ia_sugestoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ia_uso ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.ia_sugestoes, public.ia_uso FROM anon, authenticated;
GRANT SELECT ON public.ia_uso TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.ia_sugestoes, public.ia_uso TO service_role;
GRANT SELECT ON public.configuracoes TO service_role;

-- ia_sugestoes fica sem policy: só a Edge Function (service_role) acessa
DROP POLICY IF EXISTS "ia_uso_select_admin" ON public.ia_uso;
CREATE POLICY "ia_uso_select_admin" ON public.ia_uso
  FOR SELECT TO authenticated USING (public.fn_eh_admin());

-- configuracoes.valor é JSONB. Nasce DESLIGADO: ligar só depois do Zero Data Retention e da avaliação do F2:
--   UPDATE public.configuracoes SET valor = 'true'::jsonb WHERE chave = 'ia_habilitada';
INSERT INTO public.configuracoes (chave, valor, descricao)
VALUES ('ia_habilitada', 'false'::jsonb, 'Liga/desliga o assistente de IA')
ON CONFLICT (chave) DO NOTHING;

-- SECURITY INVOKER: o RLS do usuário decide o que é visível
CREATE OR REPLACE FUNCTION public.fn_ia_candidatos(
  p_limite INTEGER DEFAULT 15,
  p_excluir UUID[] DEFAULT '{}'
)
RETURNS TABLE (
  card_id UUID, cliente_id UUID, etapa TEXT, prioridade TEXT, segmento TEXT,
  razao_social TEXT, nome_fantasia TEXT, nome_contato TEXT,
  valor_historico NUMERIC, qtd_compras INTEGER, meses_sem_comprar INTEGER,
  dias_sem_contato INTEGER, ultimo_resultado TEXT, ultimo_resumo TEXT,
  tarefa_titulo TEXT, dias_atraso_tarefa INTEGER, dias_atraso_retorno INTEGER,
  pontos INTEGER
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
  WITH hoje AS (
    SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date AS d
  ),
  base AS (
    SELECT
      pc.id AS b_card, c.id AS b_cliente, pc.etapa AS b_etapa,
      pc.prioridade AS b_prioridade, pc.responsavel_id AS b_resp,
      c.segmento AS b_segmento, c.razao_social AS b_razao,
      c.nome_fantasia AS b_fantasia, c.nome_contato AS b_contato,
      COALESCE(c.valor_historico, 0) AS b_valor,
      COALESCE(c.qtd_compras, 0) AS b_qtd,
      (h.d - c.ultima_compra) / 30 AS b_meses,
      h.d - (uc.data_contato AT TIME ZONE 'America/Sao_Paulo')::date AS b_dias_contato,
      uc.resultado AS b_resultado, left(uc.resumo, 300) AS b_resumo,
      t.titulo AS b_tarefa,
      h.d - (t.agendado_para AT TIME ZONE 'America/Sao_Paulo')::date AS b_atraso_tarefa,
      h.d - pc.proximo_contato AS b_atraso_retorno
    FROM public.pipeline_cards pc
    CROSS JOIN hoje h
    JOIN public.clientes c ON c.id = pc.cliente_id
    LEFT JOIN LATERAL (
      SELECT ct.data_contato, ct.resultado, ct.resumo
      FROM public.contatos ct
      WHERE ct.cliente_id = c.id AND ct.tipo <> 'sistema'
      ORDER BY ct.data_contato DESC LIMIT 1
    ) uc ON true
    LEFT JOIN LATERAL (
      SELECT lt.titulo, lt.agendado_para
      FROM public.lead_tarefas lt
      WHERE lt.card_id = pc.id AND lt.status = 'pendente'
        AND lt.tipo <> 'lgpd_revisao'
        AND (lt.usuario_id = auth.uid() OR lt.usuario_id IS NULL)
      ORDER BY lt.agendado_para LIMIT 1
    ) t ON true
    WHERE pc.etapa NOT IN ('pos_venda', 'desqualificados', 'banco_potenciais')
      AND (pc.etapa <> 'negociacao' OR pc.responsavel_id = auth.uid())
      AND c.comunicacao_ativa IS DISTINCT FROM false
  ),
  elegiveis AS (
    SELECT b.*,
      (COALESCE(b.b_atraso_tarefa, -1) >= 0 OR COALESCE(b.b_atraso_retorno, -1) >= 0) AS b_vencido
    FROM base b
  )
  SELECT
    e.b_card, e.b_cliente, e.b_etapa, e.b_prioridade, e.b_segmento,
    e.b_razao, e.b_fantasia, e.b_contato, e.b_valor, e.b_qtd, e.b_meses,
    e.b_dias_contato, e.b_resultado, e.b_resumo, e.b_tarefa,
    e.b_atraso_tarefa, e.b_atraso_retorno,
    ( CASE WHEN e.b_atraso_tarefa >= 0 THEN 40 ELSE 0 END
    + CASE WHEN e.b_atraso_retorno >= 0 THEN 30 ELSE 0 END
    + CASE WHEN e.b_resultado IN ('interessado', 'agendar_retorno') THEN 20 ELSE 0 END
    + CASE WHEN e.b_valor > 50000 THEN 20 WHEN e.b_valor > 20000 THEN 12
           WHEN e.b_valor > 5000 THEN 6 ELSE 0 END
    + CASE e.b_prioridade WHEN 'urgente' THEN 15 WHEN 'alta' THEN 10 ELSE 0 END
    + CASE WHEN e.b_meses BETWEEN 6 AND 12 THEN 10 WHEN e.b_meses > 12 THEN 5 ELSE 0 END
    + CASE WHEN e.b_qtd >= 5 THEN 5 ELSE 0 END
    + CASE WHEN e.b_resp = auth.uid() THEN 10 ELSE 0 END
    )::INTEGER AS total
  FROM elegiveis e
  WHERE e.b_dias_contato IS DISTINCT FROM 0            -- já contatado hoje
    AND (e.b_vencido OR (
          e.b_cliente <> ALL (COALESCE(p_excluir, '{}'))    -- já sugerido a outra pessoa hoje
      AND e.b_atraso_tarefa IS NULL                         -- já há tarefa futura
      AND e.b_atraso_retorno IS NULL                        -- já há retorno futuro
      AND (e.b_dias_contato IS NULL OR e.b_dias_contato > 5)
      AND NOT (e.b_resultado IS NOT DISTINCT FROM 'sem_interesse'
               AND e.b_dias_contato < 90)
    ))
  ORDER BY total DESC, e.b_valor DESC, e.b_card
  LIMIT LEAST(GREATEST(COALESCE(p_limite, 15), 1), 30);
$$;

REVOKE EXECUTE ON FUNCTION public.fn_ia_candidatos(INTEGER, UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_ia_candidatos(INTEGER, UUID[]) TO authenticated;
