-- Testes SQL do Assistente de IA (docs/SDD_Assistente_IA.md, seção 11).
-- Rodar contra um banco com todas as migrations aplicadas, incluindo 20261229000001:
--   psql -v ON_ERROR_STOP=1 -f supabase/tests/assistente_ia.test.sql
-- Tudo roda dentro de uma transação revertida no final: nada fica gravado.
-- SET LOCAL ROLE authenticated é obrigatório; sem ele o RLS não é testado.

BEGIN;

-- ---------- Fixtures (como dono do banco) ----------
-- Usuários: A e B vendedores, G admin (gestor).
-- O gatilho fn_handle_new_user cria a linha em public.usuarios como 'vendedor'.
INSERT INTO auth.users (id, email) VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@teste.local'),
  ('aaaaaaaa-0000-0000-0000-000000000002', 'b@teste.local'),
  ('aaaaaaaa-0000-0000-0000-000000000003', 'g@teste.local');
UPDATE public.usuarios SET perfil = 'admin' WHERE id = 'aaaaaaaa-0000-0000-0000-000000000003';

-- Clientes (c1..c9). Prefixo cccccccc.
INSERT INTO public.clientes (id, razao_social, valor_historico, qtd_compras, ultima_compra, comunicacao_ativa) VALUES
  ('cccccccc-0000-0000-0000-000000000001', 'C1 negociacao de B',   90000, 6, current_date - 300, true),
  ('cccccccc-0000-0000-0000-000000000002', 'C2 normal',            10000, 2, current_date - 250, true),
  ('cccccccc-0000-0000-0000-000000000003', 'C3 retorno vencido',    1000, 1, current_date - 500, true),
  ('cccccccc-0000-0000-0000-000000000004', 'C4 comunicacao off',   80000, 9, current_date - 200, false),
  ('cccccccc-0000-0000-0000-000000000005', 'C5 contatado hoje',    80000, 9, current_date - 200, true),
  ('cccccccc-0000-0000-0000-000000000006', 'C6 tarefa futura',     80000, 9, current_date - 200, true),
  ('cccccccc-0000-0000-0000-000000000007', 'C7 pos venda',         80000, 9, current_date - 200, true),
  ('cccccccc-0000-0000-0000-000000000008', 'C8 sem interesse',     80000, 9, current_date - 200, true),
  ('cccccccc-0000-0000-0000-000000000009', 'C9 excluivel',          9000, 2, current_date - 250, true);

INSERT INTO public.pipeline_cards (id, cliente_id, etapa, responsavel_id, prioridade, proximo_contato) VALUES
  ('dddddddd-0000-0000-0000-000000000001', 'cccccccc-0000-0000-0000-000000000001', 'negociacao',  'aaaaaaaa-0000-0000-0000-000000000002', 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000002', 'cccccccc-0000-0000-0000-000000000002', 'inativos',    NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000003', 'cccccccc-0000-0000-0000-000000000003', 'inativos',    NULL, 'media', current_date - 2),
  ('dddddddd-0000-0000-0000-000000000004', 'cccccccc-0000-0000-0000-000000000004', 'inativos',    NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000005', 'cccccccc-0000-0000-0000-000000000005', 'inativos',    NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000006', 'cccccccc-0000-0000-0000-000000000006', 'inativos',    NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000007', 'cccccccc-0000-0000-0000-000000000007', 'pos_venda',   NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000008', 'cccccccc-0000-0000-0000-000000000008', 'inativos',    NULL, 'media', NULL),
  ('dddddddd-0000-0000-0000-000000000009', 'cccccccc-0000-0000-0000-000000000009', 'inativos',    NULL, 'media', NULL);

-- C5: contato hoje. C8: "sem_interesse" há 10 dias.
INSERT INTO public.contatos (cliente_id, card_id, usuario_id, tipo, resumo, resultado, data_contato) VALUES
  ('cccccccc-0000-0000-0000-000000000005', 'dddddddd-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000002', 'ligacao', 'ligou hoje', 'sem_resposta', now()),
  ('cccccccc-0000-0000-0000-000000000008', 'dddddddd-0000-0000-0000-000000000008', 'aaaaaaaa-0000-0000-0000-000000000002', 'ligacao', 'recusou', 'sem_interesse', now() - interval '10 days');

-- C6: tarefa futura pendente
INSERT INTO public.lead_tarefas (card_id, cliente_id, usuario_id, titulo, tipo, vencimento, agendado_para) VALUES
  ('dddddddd-0000-0000-0000-000000000006', 'cccccccc-0000-0000-0000-000000000006', NULL, 'Ligar depois', 'contato', current_date + 5, now() + interval '5 days');

-- Linha de uso para testar visibilidade de ia_uso
INSERT INTO public.ia_uso (usuario_id, funcao, modelo, status)
VALUES ('aaaaaaaa-0000-0000-0000-000000000001', 'organizar_relato', 'openai/gpt-oss-20b', 'sucesso');
INSERT INTO public.ia_sugestoes (usuario_id, dia, origem, itens)
VALUES ('aaaaaaaa-0000-0000-0000-000000000001', current_date, 'regras', '[]'::jsonb);

-- ---------- 1. Vendedor A ----------
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(cliente_id) INTO ids FROM public.fn_ia_candidatos(30);
  -- negociacao de outro vendedor não aparece
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000001'::uuid = ANY (ids)), 'A recebeu negociacao de B';
  -- candidatos normais aparecem
  ASSERT 'cccccccc-0000-0000-0000-000000000002'::uuid = ANY (ids), 'C2 deveria aparecer';
  ASSERT 'cccccccc-0000-0000-0000-000000000003'::uuid = ANY (ids), 'C3 vencido deveria aparecer';
  -- comunicacao_ativa=false, contatado hoje, tarefa futura, pos_venda e sem_interesse recente ficam fora
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000004'::uuid = ANY (ids)), 'C4 (comunicacao off) apareceu';
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000005'::uuid = ANY (ids)), 'C5 (contatado hoje) apareceu';
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000006'::uuid = ANY (ids)), 'C6 (tarefa futura) apareceu';
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000007'::uuid = ANY (ids)), 'C7 (pos_venda) apareceu';
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000008'::uuid = ANY (ids)), 'C8 (sem_interesse recente) apareceu';
  RAISE NOTICE 'OK: filtros de elegibilidade';
END $$;

-- p_excluir remove cliente sem vencimento e mantém cliente vencido
DO $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(cliente_id) INTO ids
  FROM public.fn_ia_candidatos(30, ARRAY['cccccccc-0000-0000-0000-000000000009', 'cccccccc-0000-0000-0000-000000000003']::uuid[]);
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000009'::uuid = ANY (ids)), 'p_excluir nao removeu C9';
  ASSERT 'cccccccc-0000-0000-0000-000000000003'::uuid = ANY (ids), 'p_excluir removeu cliente vencido C3';
  RAISE NOTICE 'OK: p_excluir';
END $$;

-- vencido vem primeiro; limite é respeitado
DO $$
DECLARE primeiro uuid; n int;
BEGIN
  SELECT cliente_id INTO primeiro FROM public.fn_ia_candidatos(30) LIMIT 1;
  ASSERT primeiro = 'cccccccc-0000-0000-0000-000000000003', 'vencido deveria ser o primeiro';
  SELECT count(*) INTO n FROM public.fn_ia_candidatos(1);
  ASSERT n = 1, 'limite 1 nao respeitado';
  RAISE NOTICE 'OK: ordenacao e limite';
END $$;

-- authenticated não lê ia_sugestoes; vendedor não vê linhas de ia_uso
DO $$
DECLARE n int;
BEGIN
  BEGIN
    PERFORM 1 FROM public.ia_sugestoes LIMIT 1;
    RAISE EXCEPTION 'authenticated leu ia_sugestoes';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'OK: ia_sugestoes bloqueada para authenticated';
  END;
  SELECT count(*) INTO n FROM public.ia_uso;
  ASSERT n = 0, 'vendedor viu linhas de ia_uso';
  RAISE NOTICE 'OK: ia_uso invisivel ao vendedor';
END $$;

-- anon não executa a RPC
RESET ROLE;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.fn_ia_candidatos(5);
    RAISE EXCEPTION 'anon executou fn_ia_candidatos';
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'OK: anon sem EXECUTE';
  END;
END $$;
RESET ROLE;

-- ---------- 2. Gestor (admin) ----------
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000003', true);
SET LOCAL ROLE authenticated;

DO $$
DECLARE ids uuid[]; n int;
BEGIN
  -- gestor enxerga todos os cards pelo RLS, mas a RPC ainda esconde negociacao alheia
  SELECT array_agg(cliente_id) INTO ids FROM public.fn_ia_candidatos(30);
  ASSERT NOT ('cccccccc-0000-0000-0000-000000000001'::uuid = ANY (ids)), 'gestor recebeu negociacao de B';
  -- admin vê as linhas de ia_uso
  SELECT count(*) INTO n FROM public.ia_uso;
  ASSERT n >= 1, 'admin nao viu ia_uso';
  RAISE NOTICE 'OK: gestor';
END $$;
RESET ROLE;

-- ---------- 3. Dono da negociacao ----------
SELECT set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000002', true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE ids uuid[];
BEGIN
  SELECT array_agg(cliente_id) INTO ids FROM public.fn_ia_candidatos(30);
  ASSERT 'cccccccc-0000-0000-0000-000000000001'::uuid = ANY (ids), 'B nao recebeu a propria negociacao';
  RAISE NOTICE 'OK: responsavel ve a propria negociacao';
END $$;
RESET ROLE;

ROLLBACK;
