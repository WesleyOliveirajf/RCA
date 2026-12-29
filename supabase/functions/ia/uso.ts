// Acesso a dados do assistente: cotas, registro de consumo, flag e leitura do card.
// Junto com index.ts, é o único módulo que conhece o Supabase.
//
// Regra de ouro: dado de negócio passa SEMPRE pelo cliente do usuário (RLS ativo).
// O cliente admin (service_role) só toca ia_sugestoes, ia_uso e configuracoes.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tentativa } from "./groq.ts";
import type { Candidato, ItemSugestao } from "./sugestoes.ts";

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

/** Linha de ia_sugestoes: o que foi sugerido a este usuário num dia. */
export interface SugestoesGravadas {
  origem: "ia" | "regras";
  modelo: string | null;
  itens: ItemSugestao[];
  created_at: string;
}

/** Tudo o que a Edge Function precisa do banco, em uma interface fácil de trocar nos testes. */
export interface Repositorio {
  /** false se o usuário não existe em `usuarios` ou está inativo. */
  usuarioAtivo(): Promise<boolean>;
  iaHabilitada(): Promise<boolean>;
  /** null se o card não existe OU o RLS não deixa o usuário vê-lo (mesma resposta nos dois casos). */
  buscarCard(cardId: string): Promise<CardVisivel | null>;
  /** `somenteSucesso`: conta só as chamadas bem-sucedidas (F1 limita atualizações, não pune falhas). */
  contarUsoUsuario(funcao: Funcao, desde: Date, somenteSucesso?: boolean): Promise<number>;
  contarUsoModelo(modelo: string, desde: Date): Promise<number>;
  registrarUso(funcao: Funcao, tentativas: Tentativa[]): Promise<void>;

  // --- F1: sugestões do dia ---
  lerSugestoesDoDia(dia: string): Promise<SugestoesGravadas | null>;
  salvarSugestoes(dia: string, s: Omit<SugestoesGravadas, "created_at">, geradoEm: Date): Promise<void>;
  /** cliente_id já sugeridos hoje a OUTROS usuários, para dois vendedores não ligarem para o mesmo cliente. */
  clientesSugeridosAOutros(dia: string): Promise<string[]>;
  /** fn_ia_candidatos com o JWT do usuário: o RLS decide o que ele pode ver. */
  buscarCandidatos(limite: number, excluir: string[]): Promise<Candidato[]>;
  /** Clientes (entre os informados) que já tiveram contato registrado desde `desde`. */
  clientesContatadosDesde(clienteIds: string[], desde: Date): Promise<Set<string>>;
  /** Retenção: apaga sugestões anteriores a `diaCorte` (AAAA-MM-DD) e consumo anterior a `usoCorte`. */
  purgarAntigos(diaCorte: string, usoCorte: Date): Promise<void>;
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

    async contarUsoUsuario(funcao, desde, somenteSucesso = false) {
      let consulta = admin.from("ia_uso").select("id", { count: "exact", head: true })
        .eq("usuario_id", usuarioId).eq("funcao", funcao).gte("created_at", desde.toISOString());
      if (somenteSucesso) consulta = consulta.eq("status", "sucesso");
      const { count, error } = await consulta;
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

    async lerSugestoesDoDia(dia) {
      const { data, error } = await admin.from("ia_sugestoes").select("origem, modelo, itens, created_at")
        .eq("usuario_id", usuarioId).eq("dia", dia).maybeSingle();
      if (error) falhou("ia_sugestoes");
      if (data === null || !Array.isArray(data.itens)) return null;
      return { origem: data.origem, modelo: data.modelo ?? null, itens: data.itens, created_at: data.created_at };
    },

    async salvarSugestoes(dia, s, geradoEm) {
      // Só ids e textos curtos das sugestões; nunca prompt nem resposta bruta do provedor.
      const { error } = await admin.from("ia_sugestoes").upsert(
        {
          usuario_id: usuarioId,
          dia,
          origem: s.origem,
          modelo: s.modelo,
          itens: s.itens,
          created_at: geradoEm.toISOString(),
        },
        { onConflict: "usuario_id,dia" },
      );
      if (error) falhou("ia_sugestoes");
    },

    async clientesSugeridosAOutros(dia) {
      const { data, error } = await admin.from("ia_sugestoes").select("itens")
        .eq("dia", dia).neq("usuario_id", usuarioId);
      if (error) falhou("ia_sugestoes");
      const ids = new Set<string>();
      for (const linha of data ?? []) {
        for (const item of Array.isArray(linha.itens) ? linha.itens : []) {
          if (typeof item?.cliente_id === "string") ids.add(item.cliente_id);
        }
      }
      return [...ids];
    },

    async buscarCandidatos(limite, excluir) {
      const { data, error } = await supabase.rpc("fn_ia_candidatos", { p_limite: limite, p_excluir: excluir });
      if (error) falhou("fn_ia_candidatos");
      return (data ?? []) as Candidato[];
    },

    async purgarAntigos(diaCorte, usoCorte) {
      const a = await admin.from("ia_sugestoes").delete().lt("dia", diaCorte);
      if (a.error) falhou("ia_sugestoes");
      const b = await admin.from("ia_uso").delete().lt("created_at", usoCorte.toISOString());
      if (b.error) falhou("ia_uso");
    },

    async clientesContatadosDesde(clienteIds, desde) {
      if (clienteIds.length === 0) return new Set();
      const { data, error } = await supabase.from("contatos").select("cliente_id")
        .in("cliente_id", clienteIds).neq("tipo", "sistema").gte("data_contato", desde.toISOString());
      if (error) falhou("contatos");
      return new Set((data ?? []).map((l: { cliente_id: string }) => l.cliente_id));
    },
  };
}
