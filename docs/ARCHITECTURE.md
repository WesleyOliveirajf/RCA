# Arquitetura — Sistema RCA

## Princípios

1. **Monorepo** — frontend, backend e infra versionados juntos
2. **Defense in depth** — JWT (API) + RLS (Supabase) + RBAC (backend)
3. **Separation of concerns** — Router → Service → Repository
4. **Backend for Frontend sensível** — sync ODBC, service role e webhooks só no FastAPI. **Única exceção:** a Edge Function `ia` (seção "Assistente de IA")
5. **Event-driven** — movimentações de card disparam webhooks N8N de forma assíncrona

## Camadas do Backend

```
Request
  → Middleware (CORS, rate limit, request ID)
  → Router (validação HTTP, status codes)
  → Service (regra de negócio, orquestração)
  → Repository (acesso Supabase / queries)
  → Integrations (SISPLAN ODBC, N8N webhooks)
```

## Fluxo de autorização

```
Frontend (anon key + JWT do usuário)
  → FastAPI valida JWT via Supabase Auth
  → Service verifica perfil (vendedor/supervisor/admin)
  → Repository usa service key (server-side only)
  → RLS no Postgres filtra linhas por auth.uid()
```

## Assistente de IA (exceção ao princípio 4)

O assistente (sugestões do dia e organizar relato) roda em uma **Supabase Edge Function**, não no FastAPI.

```
Frontend (supabase.functions.invoke('ia') + JWT do usuário)
  → Edge Function `ia` (withSupabase, auth: user)
      ├─ ctx.supabase       → RLS do usuário: TODO dado de negócio (cards, clientes, contatos)
      ├─ ctx.supabaseAdmin  → service_role, SOMENTE ia_sugestoes, ia_uso e configuracoes
      ├─ privacidade.ts     → troca dados pessoais por marcadores
      └─ groq.ts            → Groq (API compatível com OpenAI); 120b ↔ 20b; sem IA, regras fixas
```

**Por que fora do FastAPI:** a função herda o JWT e o RLS reais do usuário. No FastAPI o acesso usa `service_role`, e as funções `pode_*` de `core/security.py` hoje retornam sempre `True`, então não haveria isolamento por vendedor. Também é gratuita (cota do Supabase) e independe da API estar no ar, como o Kanban, que já lê direto do Supabase.

**Regras da exceção**

- `service_role` só nas três tabelas acima. Dado de negócio sempre pelo cliente do usuário.
- A chave do provedor só em `supabase secrets` (`GROQ_API_KEY`).
- Nada pessoal sai para o provedor; `card_id` e `cliente_id` nunca saem.
- A IA só sugere. Não move card, não salva contato, não cria tarefa e não envia mensagem.
- Interruptor sem deploy: `configuracoes.ia_habilitada`.
- Se a IA cair, F1 usa regras e F2 mostra aviso; o fluxo manual segue igual.

Detalhes, cotas e contrato: `docs/SDD_Assistente_IA.md`.

## Escalabilidade

| Componente | Estratégia |
|------------|------------|
| API Railway | Horizontal scaling, health check `/health` |
| Supabase | Connection pooling (PgBouncer), índices nas migrations |
| Sync ODBC | Job isolado APScheduler, idempotente por `sisplan_id` |
| Frontend | CDN Cloudflare Pages, code splitting por rota |
| N8N | Workflows stateless, retry nativo |

## Tabelas operacionais (além do domínio)

- `sync_logs` — auditoria de sincronizações SISPLAN
- `atividades` — timeline de movimentações de cards
- `audit_logs` — ações sensíveis (admin, sync manual)

## Deploy

| Serviço | Plataforma | Trigger |
|---------|------------|---------|
| API | Railway | push `main` → apps/api |
| Web | Cloudflare Pages | push `main` → apps/web |
| DB | Supabase | migrations via CLI |
| N8N | Hostinger | import manual dos JSON em `n8n/workflows/` |
| Edge Function `ia` | Supabase | `npx supabase functions deploy ia` (CI em `.github/workflows/functions-ci.yml` roda `deno check` e `deno test`) |
