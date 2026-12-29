-- Hardening de funções e índices para o CRM escalável.

ALTER FUNCTION public.fn_meu_perfil() SET search_path = public;
ALTER FUNCTION public.fn_calcular_prioridade(uuid) SET search_path = public;

CREATE OR REPLACE VIEW public.v_funil_resumo
WITH (security_invoker = true) AS
SELECT
  c.etapa,
  COUNT(*)::int AS total,
  COALESCE(SUM(cl.valor_historico), 0)::numeric AS valor_historico_total,
  COALESCE(ROUND(AVG(c.score)), 0)::int AS score_medio
FROM public.pipeline_cards c
LEFT JOIN public.clientes cl ON cl.id = c.cliente_id
GROUP BY c.etapa;

CREATE OR REPLACE VIEW public.v_contatos_hoje
WITH (security_invoker = true) AS
SELECT
  c.id AS card_id,
  cl.nome_fantasia,
  cl.telefone,
  c.etapa,
  c.prioridade,
  c.proximo_contato,
  u.nome AS responsavel
FROM public.pipeline_cards c
JOIN public.clientes cl ON cl.id = c.cliente_id
LEFT JOIN public.usuarios u ON u.id = c.responsavel_id
WHERE c.proximo_contato <= CURRENT_DATE
  AND c.proximo_contato IS NOT NULL
ORDER BY
  CASE c.prioridade
    WHEN 'urgente' THEN 1
    WHEN 'alta' THEN 2
    WHEN 'media' THEN 3
    ELSE 4
  END,
  c.proximo_contato ASC;

CREATE INDEX IF NOT EXISTS idx_pipeline_etapa_posicao
  ON public.pipeline_cards(etapa, posicao);
CREATE INDEX IF NOT EXISTS idx_pipeline_responsavel_etapa
  ON public.pipeline_cards(responsavel_id, etapa);
CREATE INDEX IF NOT EXISTS idx_tarefas_card_status_agendado
  ON public.lead_tarefas(card_id, status, agendado_para);
CREATE INDEX IF NOT EXISTS idx_qualificacoes_card_created
  ON public.qualificacoes(card_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_atividades_card_created
  ON public.atividades(card_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_historico_cliente_data
  ON public.historico_compras(cliente_id, data_pedido DESC);
CREATE INDEX IF NOT EXISTS idx_clientes_updated_id
  ON public.clientes(updated_at, id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_usuario_created
  ON public.audit_logs(usuario_id, created_at DESC);

ALTER TABLE public.lead_tarefas
  ALTER COLUMN tipo SET DEFAULT 'contato';

REVOKE EXECUTE ON FUNCTION public.fn_etapa_para_status(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.fn_sync_cliente_status_from_etapa() FROM PUBLIC, anon;
