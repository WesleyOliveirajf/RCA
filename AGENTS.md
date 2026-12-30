# AGENTS.md — Guia de memória para agentes

Documento de contexto permanente do **Sistema RCA** (Reativação Comercial Automatizada).  
Leia este arquivo **antes** de alterar código, schema ou deploy. Complementa `README.md`, `docs/ARCHITECTURE.md` e `SDD_Sistema_RCA.md`.

**Última atualização:** 2026-12-29

---

## 1. O que é este sistema

Plataforma web para reativação de clientes inativos:

- Kanban de pipeline comercial
- Cadastro/consulta de clientes
- Sync com ERP SISPLAN (ODBC, read-only)
- Automações via N8N
- Auth + RLS no Supabase

### Stack

| Camada | Tecnologia | Deploy |
|--------|------------|--------|
| Frontend | React + Vite + Tailwind | Cloudflare Pages |
| Backend | Python FastAPI | Railway |
| Banco / Auth | Supabase PostgreSQL 17 + RLS | Supabase (`us-east-2`) |
| Automação | N8N | Hostinger |
| IA (sugestões do dia e organizar relato) | Supabase Edge Function (Deno) + Groq | Supabase (`supabase/functions/ia`) |
| ERP | SISPLAN via ODBC | On-prem / rede interna |

### Projeto Supabase (produção)

| Campo | Valor |
|-------|--------|
| Nome | `crm` |
| Project ref / ID | `lgsxqipuydyyxqkvbfth` |
| URL | `https://lgsxqipuydyyxqkvbfth.supabase.co` |
| Host DB | `db.lgsxqipuydyyxqkvbfth.supabase.co` |
| Região | `us-east-2` |

Há outro projeto na mesma org (`Requisicao` / `hufrhxszklljjznsmoan`) — **não é o RCA**.

---

## 2. Estrutura do monorepo

```
RCA/
├── apps/
│   ├── api/                 # FastAPI — regras, sync ODBC, webhooks
│   │   └── src/rca_api/
│   │       ├── routers/     # HTTP
│   │       ├── services/    # negócio
│   │       ├── repositories/# Supabase (service_role)
│   │       ├── schemas/     # Pydantic
│   │       └── integrations/
│   └── web/                 # React SPA
│       └── src/
│           ├── pages/       # telas (ClientesPage, Kanban, …)
│           ├── hooks/       # useClientes, etc. (API + fallback Supabase)
│           └── lib/
│               ├── api.js           # fetch → FastAPI + JWT
│               ├── supabase.js      # client anon
│               └── supabaseData.js  # queries/RPCs diretas no Supabase
├── supabase/migrations/     # fonte da verdade do schema + RLS + RPCs
├── supabase/functions/ia/   # Edge Function do assistente de IA (Deno) + testes
├── supabase/tests/          # testes SQL (rodar com psql; ver seção 8)
├── n8n/workflows/
├── docs/
├── odbc/
└── .github/workflows/
```

**Padrão backend:** Router → Service → Repository.  
**Padrão frontend resiliente:** tenta API FastAPI; se falhar, cai no Supabase (anon + JWT + RLS/RPC).

---

## 3. Perfis e autorização

Perfis em `public.usuarios`: `vendedor` | `supervisor` | `admin` | `superadmin`.

| Quem | Vê clientes / cards |
|------|---------------------|
| Gestor (`supervisor`, `admin`, `superadmin`) | Tudo |
| Vendedor | Clientes com card acessível no funil (próprio ou etapas abertas) |

Funções RLS importantes:

- `fn_eh_gestor()`, `fn_meu_perfil()`, `fn_eh_admin()`
- `fn_pode_acessar_cliente(cliente_id)` — gestor **ou** existe card visível
- `fn_pode_ver_card_row(responsavel_id, etapa)`

**Funil aberto** (todos autenticados veem/movem): `inativos`, `primeiro_contato`, `lead_qualificado`.

**Regra crítica:** cliente **sem** `pipeline_cards` some da listagem do vendedor (API filtra por IDs de cards; RLS de SELECT usa `fn_pode_acessar_cliente`). Todo cadastro manual **deve** criar card na etapa `inativos`.

---

## 4. Tabelas principais (`public`)

| Tabela | Uso |
|--------|-----|
| `usuarios` | Perfil + vínculo com `auth.users` |
| `clientes` | Cadastro comercial (`sisplan_id` unique, sync ERP) |
| `pipeline_cards` | Cards do kanban (`cliente_id` → cliente) |
| `contatos` | Contatos / follow-ups |
| `atividades` | Timeline |
| `historico_compras` | Pedidos (sync) |
| `qualificacoes` | Checklist lead |
| `lead_desqualificacoes` / `lead_tarefas` / `lead_nutricao` | Fluxo de desqualificação |
| `configuracoes` | Config por usuário/sistema |
| `sync_logs` / `audit_logs` | Operacional / auditoria |
| `ia_sugestoes` | Cache diário das sugestões da IA (sem policy: só a Edge Function acessa) |
| `ia_uso` | Registro de consumo da IA (sem prompt nem relato); admin lê, vendedor não |

Migrations: `supabase/migrations/`. Preferir `apply_migration` via MCP **e** gravar o mesmo SQL no repositório.

---

## 5. RPCs intencionais (frontend)

Expostas a `authenticated` (após hardening — migration 013):

| RPC | Uso |
|-----|-----|
| `fn_admin_create_user` | Admin cria usuário |
| `fn_liberar_lead` | Liberação de lead |
| `fn_criar_cliente` | **Cadastro manual** de cliente + card `inativos` |
| `fn_ia_candidatos` | Candidatos do assistente de IA. `SECURITY INVOKER`: o RLS do usuário decide o que é visível |

Helpers internas (`fn_pode_*`, etc.) **não** devem ser re-expostas a `anon`/`PUBLIC` sem necessidade.

---

## 6. Changelog de agentes — 2026-07-20

### Problema

Na tela **Clientes**, cadastro de novos clientes falhava. No banco **não havia nenhum** cliente com `sisplan_id IS NULL` — o insert nunca persistia.

### Causa raiz

Em `ClienteService.criar`, o payload usava:

```python
dados.model_dump(exclude_none=True)
```

`ClienteCreate.valor_historico` é `Decimal("0")`. O client Supabase serializa JSON e quebra com:

`Object of type Decimal is not JSON serializable`

O handler genérico devolvia só `"Erro interno do servidor"`.

### Correções aplicadas

#### A) Banco (MCP Supabase `apply_migration`)

- Migration: `supabase/migrations/20260720000001_fn_criar_cliente.sql`
- Nome remoto da migration: `fn_criar_cliente_com_card`
- Função `public.fn_criar_cliente(...)` (`SECURITY DEFINER`, `search_path = public`):
  1. Valida `auth.uid()` e perfil
  2. Insere em `clientes` (`status = inativo`)
  3. Insere em `pipeline_cards` (`etapa = inativos`, `responsavel_id = auth.uid()`)
  4. Retorna JSON do cliente + `card_id`
- `GRANT EXECUTE … TO authenticated`

#### B) Frontend

- `apps/web/src/lib/supabaseData.js` → `sbCriarCliente()` chama `supabase.rpc('fn_criar_cliente', …)`
- `apps/web/src/hooks/useClientes.js` → `criarCliente` tenta `POST /api/clientes`; em falha usa `sbCriarCliente`

#### C) Backend

- `apps/api/src/rca_api/services/cliente_service.py`:
  - `model_dump(mode="json", exclude_none=True)` no criar/atualizar
  - Após insert do cliente, cria card em `inativos` via `PipelineRepository.criar`

### Como validar

1. UI: Clientes → Novo cliente → salvar → deve aparecer na lista e no kanban (`inativos`).
2. SQL (MCP): cliente com `sisplan_id IS NULL` + card correspondente.
3. Python: `ClienteCreate(...).model_dump(mode="json")` deve ser serializável com `json.dumps`.

---

## 6.1 Changelog de agentes — 2026-12-29: Assistente de IA

Duas ajudas ao vendedor. **A IA sugere, a pessoa decide:** ela nunca move card, salva contato, cria tarefa nem envia mensagem.

- **F1 Sugestões do dia:** painel acima do Kanban, até 10 clientes com ação, canal e motivo.
- **F2 Organizar relato:** botão na aba Contatos do card; propõe resultado, próximo contato e tarefa para a pessoa revisar.

### Como funciona

- Edge Function `ia` (Deno) em `supabase/functions/ia/`, autenticada com o JWT do usuário, que chama o Groq. Modelos: `openai/gpt-oss-120b` no F1 e `openai/gpt-oss-20b` no F2; cada um é reserva do outro.
- O banco filtra e pontua (`fn_ia_candidatos`); a IA recebe só 15 finalistas, em **uma chamada por usuário por dia**.
- Sem IA (falha, cota ou chave ausente): F1 usa regras fixas (`origem: "regras"`); F2 mostra aviso e o formulário manual segue igual. O F1 nunca devolve erro por falha da IA.
- **Privacidade:** e-mail, CNPJ/CPF, telefone e nomes cadastrados viram marcadores antes de sair e são restaurados na resposta. `card_id` e `cliente_id` nunca saem. Detalhes em `privacidade.ts`.
- **Cotas** (contadas em `ia_uso`): F1 = 1 geração + 2 atualizações por dia (só sucessos) e teto de 6 tentativas por dia contando falhas; F2 = 15 tentativas por 24 h por usuário (um pedido que cai no modelo reserva gasta 2); 90 por modelo em 24 h, todos somados. O limite do Groq vale para a **organização inteira**: projetar para 100 req/dia por modelo.
- Camadas: `index.ts` liga o `withSupabase`; `rota.ts` valida, aplica cotas e orquestra (sem conhecer o Supabase); `uso.ts` é o acesso a dados; `groq.ts` é a única que usa rede; os demais módulos são funções puras.

### Operação

- **Segredo:** `GROQ_API_KEY` só em `supabase secrets` (nunca em `VITE_*`, no Git ou em chat). Opcionais: `IA_BASE_URL`, `IA_MODELO_SUGESTOES`, `IA_MODELO_RELATO`.
- **Nasce desligado:** a migration insere `ia_habilitada = false`. Ligar só depois do Zero Data Retention e da avaliação do F2: `UPDATE public.configuracoes SET valor = 'true'::jsonb WHERE chave = 'ia_habilitada';`.
- **Retenção:** a função apaga `ia_sugestoes` com mais de 7 dias e `ia_uso` com mais de 90 dias a cada geração do F1 (best effort).
- **Desligar sem deploy:** `UPDATE public.configuracoes SET valor = 'false' WHERE chave = 'ia_habilitada';` (a coluna é JSONB; a função aceita `true` e `"true"`).
- **Consumo:** SQL do `docs/SDD_Assistente_IA.md`, seção 13, sobre `ia_uso`.
- **Antes de usar dados reais:** ativar Zero Data Retention em console.groq.com/settings/data-controls.

### Estado em 2026-12-29

Código, migration `20261229000002_assistente_ia.sql` e testes prontos (Deno, Vitest e SQL). **A migration, o secret e o deploy ainda não foram aplicados em produção**, e a avaliação manual do F2 (SDD, seção 11) ainda não foi feita.

---

## 7. Armadilhas conhecidas (não repetir)

1. **`Decimal` / `date` / `datetime` no `model_dump`**  
   Sempre usar `mode="json"` antes de enviar ao Supabase Python client.

2. **Cliente sem card**  
   Vendedor “perde” o cliente no refetch. Sempre criar `pipeline_cards`.

3. **Create só via API sem fallback**  
   Listagem já tem fallback Supabase; mutações críticas também devem ter (padrão `fn_criar_cliente`).

4. **service_role no backend ignora RLS**  
   Autorização deve estar no Service (perfil + ownership). RLS protege o caminho direto do browser.

5. **`nome_contato`**  
   Existe no banco e no schema Pydantic; UI atual do modal pode não enviar — ok.

6. **Erros 500 genéricos**  
   `exceptions.py` engole detalhe. Olhar logs da API + Postgres (`get_logs` MCP).

7. **Logs recorrentes**  
   `permission denied for table sync_logs` aparece com frequência — investigar grants/policies se for tarefa relacionada a sync.

8. **Não confundir projetos Supabase**  
   RCA = `lgsxqipuydyyxqkvbfth` (`crm`).

9. **O banco remoto `crm` difere das migrations** (conferido em 2026-12-29, **não corrigido**):
   - `pipeline_cards` tem a política `cards_all_authenticated` (`ALL`, `true`): qualquer usuário autenticado lê e altera todos os cards. As políticas restritivas das migrations `20260630000011/12` não estão aplicadas, e não há `CHECK` de etapa.
   - `lead_tarefas.tipo` aceita `contato` (a constraint do repositório não).
   - `clientes.nome_contato` existe no remoto, mas só é criada no repositório pela migration da IA.
   - Consequência: no remoto, o isolamento de cards em `negociacao` do assistente depende do filtro dentro de `fn_ia_candidatos`. Relate a divergência ao usuário antes de mexer em RLS.

10. **O conector Supabase pode enxergar outro projeto.** Em 2026-12-29 a sessão só listava `biblicoestudo`, não o `crm`, e as consultas foram recusadas. Confira `list_projects` e o ref antes de qualquer SQL ou migration; se o `crm` não aparecer, peça ao usuário para rodar o SQL no editor.

11. **Versão de migration duplicada quebra o `db push`.** Antes de criar uma, rode `ls supabase/migrations | tail`: outra pessoa ou sessão pode ter criado a mesma data (aconteceu com `20261229000001`).

12. **Assistente de IA:**
    - Nunca enviar nome, telefone, e-mail, CNPJ ou ids ao provedor.
    - `configuracoes.valor` é JSONB.
    - `service_role` na Edge Function só toca `ia_sugestoes`, `ia_uso` e `configuracoes`; todo dado de negócio passa pelo cliente do usuário (RLS).
    - Texto vindo da IA nunca vai em `dangerouslySetInnerHTML`.
    - Não alterar `pipeline_cards.score`/`prioridade` nem `prioridade_service.py` por causa da IA.

---

## 8. Como o agente deve usar o Supabase MCP

Servidores: `plugin-supabase-supabase` e/ou `user-supabase`.

Fluxo típico:

1. `list_projects` / confirmar ref `lgsxqipuydyyxqkvbfth`
2. `list_tables` / `execute_sql` para inspecionar
3. DDL → `apply_migration` (nome snake_case) **e** arquivo em `supabase/migrations/`
4. `get_logs` (`postgres`, `api`, `auth`) e `get_advisors` após mudanças sensíveis
5. Nunca expor `service_role` no frontend; nunca colar secrets na documentação

Para testar RPC com usuário simulado:

```sql
SELECT set_config('request.jwt.claim.sub', '<uuid-usuario>', true);
SELECT set_config(
  'request.jwt.claims',
  '{"sub":"<uuid-usuario>","role":"authenticated"}',
  true
);
SELECT public.fn_criar_cliente(p_razao_social := 'Teste');
-- limpar dados de teste depois
```

Testes SQL do assistente: `supabase/tests/assistente_ia.test.sql` (`psql -v ON_ERROR_STOP=1 -f ...`). Diferente do método acima, rodam dentro de `BEGIN ... ROLLBACK` e usam `SET LOCAL ROLE authenticated`: sem isso o MCP roda como `postgres` e o RLS não é testado.

---

## 9. Mapa rápido de arquivos (cadastro de clientes)

| Etapa | Arquivo |
|-------|---------|
| Tela / modal | `apps/web/src/pages/ClientesPage.jsx` |
| Hook | `apps/web/src/hooks/useClientes.js` |
| Fallback RPC | `apps/web/src/lib/supabaseData.js` → `sbCriarCliente` |
| HTTP client | `apps/web/src/lib/api.js` |
| Router | `apps/api/src/rca_api/routers/clientes.py` |
| Service | `apps/api/src/rca_api/services/cliente_service.py` |
| Schema | `apps/api/src/rca_api/schemas/cliente.py` |
| Repo | `apps/api/src/rca_api/repositories/cliente_repository.py` |
| RPC SQL | `supabase/migrations/20260720000001_fn_criar_cliente.sql` |

### Assistente de IA

| Etapa | Arquivo |
|-------|---------|
| Entrada da função | `supabase/functions/ia/index.ts` |
| Rotas, cotas e orquestração | `supabase/functions/ia/rota.ts` |
| Acesso a dados | `supabase/functions/ia/uso.ts` |
| Chamada ao Groq | `supabase/functions/ia/groq.ts` |
| Privacidade, datas, config | `privacidade.ts`, `datas.ts`, `config.ts` (mesma pasta) |
| F1 e F2 (prompt, schema, validação) | `sugestoes.ts` e `relato.ts` (mesma pasta) |
| Migration e RPC | `supabase/migrations/20261229000002_assistente_ia.sql` |
| Testes SQL | `supabase/tests/assistente_ia.test.sql` |
| Cliente da função | `apps/web/src/lib/ia.js` |
| Painel do F1 | `apps/web/src/components/ia/SugestoesDoDia.jsx` + `hooks/useSugestoesIA.js` |
| Botão do F2 | `apps/web/src/components/ia/OrganizarRelato.jsx` (usado em `CardDetail.jsx`) |
| CI da função | `.github/workflows/functions-ci.yml` |

---

## 10. Convenções para novos trabalhos

- Responder e documentar em **português (Brasil)** quando o usuário estiver em PT.
- Mudanças de schema: migration versionada + aplicar no projeto remoto `crm`.
- Preferir corrigir causa raiz; fallback Supabase para resiliência da UI.
- Não commitiar `.env` / chaves. Usar `.env.example` sem secrets.
- Não ampliar escopo: só o pedido + o mínimo para não deixar o sistema inconsistente (ex.: cliente + card).
- Antes de aprovar “pronto pra produção”, considerar o agente/regra `revisor-producao` e `RELATORIO-PRODUCAO.md` se existir.

---

## 11. Documentação relacionada

| Doc | Conteúdo |
|-----|----------|
| `README.md` | Setup local, stack, segurança básica |
| `docs/ARCHITECTURE.md` | Camadas, authz, deploy |
| `docs/FOLDER_STRUCTURE.md` | Árvore de pastas |
| `SDD_Sistema_RCA.md` | Spec funcional completa |
| `RELATORIO-PRODUCAO.md` | Achados de audit de produção (se presente) |
| `odbc/README.md` | Sync SISPLAN / Excel |
| `docs/SDD_Assistente_IA.md` | Spec do assistente de IA (F1 e F2), cotas, privacidade e publicação |
| `docs/AJUSTES.md` | Histórico de ajustes e itens em andamento |

---

## 12. Checklist rápido ao tocar em “Clientes”

- [ ] Payload serializável (`mode="json"` se houver Decimal/date)
- [ ] Card `pipeline_cards` criado junto (API e/ou `fn_criar_cliente`)
- [ ] Fallback UI se a API estiver offline
- [ ] RLS/RPC: usuário autenticado + perfil permitido
- [ ] Migration no repo **e** aplicada no Supabase `crm`
- [ ] Teste: gestor e vendedor veem o cliente após criar
- [ ] Atualizar **esta seção 6** (changelog) se a regra mudar de novo

### Ao tocar no assistente de IA

- [ ] Nada pessoal no payload do provedor (rodar `deno test supabase/functions/ia`)
- [ ] Falha da IA não vira erro no F1 (cai em `regras`) e não quebra o Kanban
- [ ] `deno check`, `deno test`, `npm run lint`, `npm test -- --run` e `npm run build` passam
- [ ] Migration idempotente, com versão única, e testes SQL com `SET LOCAL ROLE`
- [ ] Segredo só em `supabase secrets`; nada de chave em arquivo ou chat
- [ ] Atualizar **a seção 6.1** (changelog) se a regra mudar
