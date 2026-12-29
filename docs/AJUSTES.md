# AJUSTES.md — Histórico de correções do Sistema RCA

Documento vivo para **agentes e desenvolvedores**.  
Antes de alterar código, schema ou deploy: leia `AGENTS.md` e **este arquivo**.

**Objetivo:** registrar o que foi encontrado, o que foi (ou será) alterado, o que **não** pode quebrar e como validar.

**Última atualização:** 2026-12-29

---

## Como usar este arquivo

1. Leia a seção **Em andamento** e o último item do histórico.
2. Não refaça um ajuste já documentado sem evidência nova.
3. Ao concluir um ajuste, mova o item para **Histórico** com data, arquivos, causa, correção e validação.
4. Não commitar `.env` / chaves. Não ampliar escopo além do pedido + consistência mínima.

### Template de entrada

```md
### AAAA-MM-DD — Título curto
- **Status:** planejado | em andamento | concluído
- **Sintoma:** o que o usuário via
- **Causa raiz:**
- **Arquivos:**
- **O que mudou:**
- **O que NÃO mudou (não quebrar):**
- **Como validar:**
```

---

## Em andamento

### 2026-12-29 — Assistente de IA (sugestões do dia e organizar relato)

- **Status:** em andamento — código e testes prontos; falta publicar (migration, secret e deploy) e fazer a avaliação manual do F2
- **Sintoma:** o vendedor decide sozinho quem contatar e digita todo o contato (resultado, retorno, tarefa) à mão.
- **Causa raiz:** não é um defeito. É uma funcionalidade nova, especificada em `docs/SDD_Assistente_IA.md`.
- **Arquivos:**
  - `supabase/migrations/20261229000002_assistente_ia.sql` (tabelas `ia_sugestoes` e `ia_uso`, flag `ia_habilitada`, RPC `fn_ia_candidatos`)
  - `supabase/functions/ia/` (Edge Function e testes Deno) e `supabase/tests/assistente_ia.test.sql`
  - `apps/web/src/lib/ia.js`, `hooks/useSugestoesIA.js`, `components/ia/SugestoesDoDia.jsx` e `OrganizarRelato.jsx`
  - `KanbanBoard.jsx` (painel) e `CardDetail.jsx` (botão; também removido o import `Building2` sem uso que quebrava o lint)
  - `.github/workflows/functions-ci.yml`
- **O que mudou:**
  - F1: painel "Sugestões do dia" acima do Kanban (até 10 clientes, com ação, canal e motivo).
  - F2: botão "Organizar com IA" na aba Contatos; a prévia só preenche os formulários, sem salvar.
  - Sem IA, o F1 usa regras fixas e o F2 mostra aviso.
- **O que NÃO mudou (não quebrar):**
  - `pipeline_cards.score` e `prioridade`, e `prioridade_service.py`.
  - O fluxo manual de registrar contato e agendar tarefa.
  - A IA nunca move card, salva contato, cria tarefa nem envia mensagem.
- **Como validar:**
  - `cd supabase/functions/ia && deno check *.ts && deno test`
  - `cd apps/web && npm run lint && npm test -- --run && npm run build`
  - Testes SQL: `psql -v ON_ERROR_STOP=1 -f supabase/tests/assistente_ia.test.sql` num banco com todas as migrations.
  - Com `GROQ_API_KEY` inválida: F1 mostra "regras do sistema" e F2 mostra aviso, sem quebrar o Kanban.

**Fase 0 — conferências no banco `crm` (2026-12-29, somente leitura, relatadas e não corrigidas):**

| Item | Resultado |
|------|-----------|
| Colunas usadas pela RPC | 5 de 5 presentes (inclui `clientes.nome_contato`) |
| Dados | 1.013 clientes (964 com `ultima_compra` e valor); 1.560 contatos (1.046 com resultado) |
| Cards por etapa | `primeiro_contato` 651, `inativos` 175, `desqualificados` 166, `pos_venda` 21 |
| Usuários ativos | 6 (3 vendedores, 2 admins, 1 superadmin): bem abaixo do limite de 20 |
| `lead_tarefas.tipo` | aceita `contato`, `requalificacao` e `lgpd_revisao` |
| `configuracoes.valor` | `jsonb` |
| **RLS de `pipeline_cards`** | **só `cards_all_authenticated` (`ALL`, `true`) e `cards_insert_scoped`**: qualquer usuário autenticado lê e altera todos os cards |
| Constraint de etapa | **ausente** (o repositório define 7 valores) |

Os dois últimos itens mostram que o remoto não aplicou as políticas das migrations `20260630000011/12`. Está **fora do escopo** deste ajuste e precisa de decisão do responsável. Efeito sobre a IA: o isolamento de cards em `negociacao` depende só do filtro dentro de `fn_ia_candidatos`.

**Pendências para publicar** (seção 13 do SDD):

1. Conectar o conector Supabase ao projeto `crm` (na sessão de 2026-12-29 ele só enxergava outro projeto).
2. Criar a chave do Groq, ativar o Zero Data Retention e gravá-la com `npx supabase secrets set GROQ_API_KEY=...`.
3. Aplicar a migration `20261229000002`, com autorização.
4. `npx supabase functions deploy ia` e testar com um vendedor e um gestor.
5. Avaliação manual do F2 com 20 relatos reais anonimizados (meta: `resultado` correto em 17, data correta em 18, nenhum fato inventado).

**Observações:**
- **Testes do backend (`apps/api`) não foram executados** nesta entrega: faltou Python 3.11 ou 3.12 na máquina. Nada em `apps/api` foi alterado por este ajuste; `test_security_authorization_deny.py` deve falhar hoje (as funções `pode_*` sempre retornam `True`), e isso não é regressão.
- Teste real no Groq (4 relatos fictícios) mostrou 3 erros de prompt no F2 (dia da semana igual a hoje, `tipo` inventado, prazo de entrega virando retorno); foram corrigidos no prompt (`relato.ts`). Isso **não** substitui a avaliação manual.
- A chave usada nesse teste foi colada em uma conversa: revogue-a e crie outra para produção.

---

## Histórico

### 2026-08-17 — Cards em Pós-venda sem nome e sem dados

- **Status:** concluído
- **Sintoma:** ao mover um cliente para a coluna **Pós-venda**, o card aparece como **"Cliente sem nome"**, sem cidade, telefone ou valor. Em geral só passa a mostrar os dados depois que outro card é retirado/movido.

- **Causa raiz (evidência no código):** combinação de 3 problemas no frontend. Nenhum exige mudança de schema/RLS para o sintoma da foto.

  1. **Merge destrutivo do card após mover e no Realtime**  
     Em [apps/web/src/hooks/usePipeline.js](../apps/web/src/hooks/usePipeline.js):
     - Depois de `sbMoverCard`, o estado faz `{ ...card, ...data }`.
     - No canal `postgres_changes` de `UPDATE` em `pipeline_cards`, faz `{ ...c, ...payload.new }`.
     - `data` / `payload.new` são a **linha crua** de `pipeline_cards` (sem join de `clientes`).
     - Se o payload trouxer `cliente: null` (ou chave ausente tratada de forma inconsistente) **ou** se um refetch posterior reescrever o card sem o objeto aninhado, a UI perde `card.cliente`.
     - A UI em [KanbanCard.jsx](../apps/web/src/components/pipeline/KanbanCard.jsx) e [KanbanBoard.jsx](../apps/web/src/components/pipeline/KanbanBoard.jsx) usa só `card.cliente?.nome_fantasia`. Sem `cliente`, cai no fallback **"Cliente sem nome"** e some cidade/telefone/valor histórico.

  2. **Enrich incompleto no refetch**  
     Em [apps/web/src/lib/supabaseData.js](../apps/web/src/lib/supabaseData.js) (`sbEnrichCardsWithClientes`):
     - Se houver **até 100** `cliente_id` distintos: busca com `.in('id', ids)`.
     - Se houver **mais de 100**: chama `sbFetchClientes()` com `.limit(1000)` **sem filtrar pelos IDs dos cards**.
     - Cards cujo cliente não veio nesse lote ficam com `cliente: null`.
     - Mover/retirar um card dispara refetch (Realtime de `lead_tarefas` também chama `fetchCards({ silent: true })`). Isso explica: **tirar um card faz outro “ganhar” nome** — o lote seguinte passa a incluir aquele cliente.

  3. **Fallback de nome incompleto**  
     Muitos cadastros SISPLAN têm o nome em `razao_social` e `nome_fantasia` vazio. Mesmo com `cliente` presente, o card mostra "Cliente sem nome". Os cards que já aparecem corretos na foto usam `nome_fantasia` preenchido.

- **Conferência no banco (MCP, projeto `crm` / `lgsxqipuydyyxqkvbfth`):**
  - 1013 cards no total; **0** sem `cliente_id` válido.
  - Pós-venda: 7 cards, todos com `nome_fantasia` preenchido.
  - O dado existe no Postgres. O defeito era só no estado/join do frontend (Kanban com >100 cards: 698 em 1º contato + 267 inativos).

- **Arquivos alterados (somente frontend; sem migration):**
  - `apps/web/src/lib/utils.js` — `cardDisplayName` e `mergePipelineCard`
  - `apps/web/src/hooks/usePipeline.js` — merge no Realtime UPDATE, `moverCard` e `desqualificarLead`
  - `apps/web/src/lib/supabaseData.js` — enrich por IDs em lotes de 80
  - `apps/web/src/components/pipeline/KanbanCard.jsx`
  - `apps/web/src/components/pipeline/KanbanBoard.jsx`
  - `apps/web/src/__tests__/KanbanCard.test.jsx`
  - `apps/web/src/__tests__/utils.liberacao.test.js`

- **O que mudou:**
  1. `mergePipelineCard`: ao aplicar update, **preserva** `cliente` e `tarefas_pendentes` se o payload novo não trouxer esses objetos populados.
  2. Esse merge é usado no `moverCard`, Realtime `UPDATE`, `desqualificarLead` e `handleCardUpdate`.
  3. `sbEnrichCardsWithClientes` sempre busca clientes pelos IDs dos cards, em lotes de 80 — **não** usa mais `sbFetchClientes()` com `limit(1000)` da tabela inteira.
  4. Se a carga de tarefas falhar, o card **não zera** `tarefas_pendentes` já existentes.
  5. Nome do card: `nome_fantasia || razao_social || sisplan_id || 'Cliente sem nome'`.

- **O que NÃO mudou:**
  - Drag-and-drop, permissões (`podeMoverCard` continua como está).
  - Trigger `fn_sync_cliente_status_from_etapa` / status `reativado`.
  - Webhook N8N de `pos_venda`.
  - Schema, RLS, RPCs.
  - Criação de card em `inativos` no cadastro de cliente.

- **Como validar:**
  1. Abrir o Kanban (há mais de 100 cards; o enrich antigo falhava nesse cenário).
  2. Arrastar um card com nome/cidade/telefone para **Pós-venda**.
  3. O card deve manter nome, cidade e telefone **na hora**, sem precisar mover outro.
  4. Arrastar de volta para outra etapa — dados continuam.
  5. Recarregar a página — cards de Pós-venda continuam com cliente.
  6. Testes: `npm test -- --run` em `apps/web`.

- **Risco residual:** refetch do Realtime em `lead_tarefas` ainda recarrega a lista inteira (agora com enrich correto). Sem mudança de schema.
