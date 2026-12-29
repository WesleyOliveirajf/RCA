// Entrada da Edge Function "ia": autenticação e ligação com o Supabase.
// A lógica fica em rota.ts. Só este arquivo e uso.ts conhecem o Supabase.

import { withSupabase } from "@supabase/server";
import { carregarConfig } from "./config.ts";
import { erro, tratar } from "./rota.ts";
import { criarRepositorio } from "./uso.ts";

export default {
  fetch: withSupabase({ auth: "user" }, (req, ctx) => {
    // ctx.supabase: RLS do usuário, para todo dado de negócio.
    // ctx.supabaseAdmin: somente ia_sugestoes, ia_uso e configuracoes.
    // ctx.userClaims.id: identidade; nunca aceitar usuario_id do corpo.
    const usuarioId = ctx.userClaims?.id;
    if (!usuarioId) return Promise.resolve(erro("acesso_negado"));
    const repo = criarRepositorio(ctx.supabase, ctx.supabaseAdmin, usuarioId);
    return tratar(req, repo, { config: carregarConfig((n) => Deno.env.get(n)) });
  }),
};
