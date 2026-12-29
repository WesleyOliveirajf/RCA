// Acesso a dados do assistente: cotas, registro de consumo, flag e leitura do card.
// Junto com index.ts, é o único módulo que conhece o Supabase.
//
// Regra de ouro: dado de negócio passa SEMPRE pelo cliente do usuário (RLS ativo).
// O cliente admin (service_role) só toca ia_sugestoes, ia_uso e configuracoes.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tentativa } from "./groq.ts";

export type Funcao = "sugestoes" | "organizar_relato";

export interface ClienteDoCard {
  razao_social: string | null;
  nome_fantasia: string | null;
  nome_contato: string | null;
}

export interface CardVisivel {
  id: string;
  cliente: ClienteDoCard;
}

/** Tudo o que a Edge Function precisa do banco, em uma interface fácil de trocar nos testes. */
export interface Repositorio {
  /** false se o usuário não existe em `usuarios` ou está inativo. */
  usuarioAtivo(): Promise<boolean>;
  iaHabilitada(): Promise<boolean>;
  /** null se o card não existe OU o RLS não deixa o usuário vê-lo (mesma resposta nos dois casos). */
  buscarCard(cardId: string): Promise<CardVisivel | null>;
  contarUsoUsuario(funcao: Funcao, desde: Date): Promise<number>;
  contarUsoModelo(modelo: string, desde: Date): Promise<number>;
  registrarUso(funcao: Funcao, tentativas: Tentativa[]): Promise<void>;
}

// deno-lint-ignore no-explicit-any
type Cliente = SupabaseClient<any, any, any>;

function falhou(contexto: string): never {
  // Só o contexto vai para o erro: a mensagem do banco pode trazer dados.
  throw new Error(`falha em ${contexto}`);
}

export function criarRepositorio(supabase: Cliente, admin: Cliente, usuarioId: string): Repositorio {
  return {
    async usuarioAtivo() {
      const { data, error } = await supabase.from("usuarios").select("ativo").eq("id", usuarioId).maybeSingle();
      if (error) falhou("usuarios");
      // Sem linha: não é usuário do sistema. ativo NULL vale como ativo (padrão da coluna).
      return data !== null && data.ativo !== false;
    },

    async iaHabilitada() {
      const { data, error } = await admin.from("configuracoes").select("valor").eq("chave", "ia_habilitada")
        .maybeSingle();
      if (error) falhou("configuracoes");
      // configuracoes.valor é JSONB: aceita o booleano true e, por tolerância, a string "true".
      return data !== null && (data.valor === true || data.valor === "true");
    },

    async buscarCard(cardId) {
      const { data, error } = await supabase
        .from("pipeline_cards")
        .select("id, clientes(razao_social, nome_fantasia, nome_contato)")
        .eq("id", cardId)
        .maybeSingle();
      if (error) falhou("pipeline_cards");
      if (data === null) return null;
      const bruto = Array.isArray(data.clientes) ? data.clientes[0] : data.clientes;
      // Cliente invisível ao usuário: sem os nomes não dá para ocultá-los, então tratamos como não encontrado.
      if (!bruto) return null;
      return {
        id: data.id,
        cliente: {
          razao_social: bruto.razao_social ?? null,
          nome_fantasia: bruto.nome_fantasia ?? null,
          nome_contato: bruto.nome_contato ?? null,
        },
      };
    },

    async contarUsoUsuario(funcao, desde) {
      const { count, error } = await admin.from("ia_uso").select("id", { count: "exact", head: true })
        .eq("usuario_id", usuarioId).eq("funcao", funcao).gte("created_at", desde.toISOString());
      if (error) falhou("ia_uso");
      return count ?? 0;
    },

    async contarUsoModelo(modelo, desde) {
      const { count, error } = await admin.from("ia_uso").select("id", { count: "exact", head: true })
        .eq("modelo", modelo).gte("created_at", desde.toISOString());
      if (error) falhou("ia_uso");
      return count ?? 0;
    },

    async registrarUso(funcao, tentativas) {
      if (tentativas.length === 0) return;
      // Nunca guardar prompt, relato ou resposta: só contadores.
      const linhas = tentativas.map((t) => ({
        usuario_id: usuarioId,
        funcao,
        modelo: t.modelo,
        status: t.status,
        tokens_entrada: t.tokensEntrada,
        tokens_saida: t.tokensSaida,
        latencia_ms: t.latenciaMs,
      }));
      const { error } = await admin.from("ia_uso").insert(linhas);
      if (error) falhou("ia_uso");
    },
  };
}
