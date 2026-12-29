// Configuração do assistente de IA: modelos, limites e prazos.
// Função pura: recebe um leitor de variáveis de ambiente para permitir testes sem Deno.env.

export const LIMITES = {
  /** F1: gerações por usuário por dia (a primeira é automática). */
  sugestoesGeracoesPorDia: 1,
  /** F1: atualizações manuais por usuário por dia. */
  sugestoesAtualizacoesPorDia: 2,
  /** F2: chamadas por usuário em 24 horas. */
  relatoPorUsuario24h: 15,
  /** Chamadas por modelo em 24 horas, todos os usuários somados. */
  porModelo24h: 90,
  /** Tentativas HTTP por pedido: modelo principal e alternativo. */
  tentativasMax: 2,
  /** Prazo de cada tentativa. */
  prazoMs: 20_000,
  maxTokensSugestoes: 2500,
  maxTokensRelato: 1200,
  /** Resultado "regras" no cache é regenerado depois deste tempo. */
  cacheRegrasMinutos: 60,
  relatoMinimo: 10,
  relatoMaximo: 2000,
  candidatos: 15,
  itensMaximos: 10,
} as const;

export interface ConfigIA {
  groqApiKey: string | null;
  baseUrl: string;
  modeloSugestoes: string;
  modeloRelato: string;
}

const PADRAO = {
  baseUrl: "https://api.groq.com/openai/v1",
  modeloSugestoes: "openai/gpt-oss-120b",
  modeloRelato: "openai/gpt-oss-20b",
} as const;

function valor(lerEnv: (nome: string) => string | undefined, nome: string): string | null {
  const v = lerEnv(nome)?.trim();
  return v ? v : null;
}

export function carregarConfig(lerEnv: (nome: string) => string | undefined): ConfigIA {
  return {
    groqApiKey: valor(lerEnv, "GROQ_API_KEY"),
    baseUrl: (valor(lerEnv, "IA_BASE_URL") ?? PADRAO.baseUrl).replace(/\/+$/, ""),
    modeloSugestoes: valor(lerEnv, "IA_MODELO_SUGESTOES") ?? PADRAO.modeloSugestoes,
    modeloRelato: valor(lerEnv, "IA_MODELO_RELATO") ?? PADRAO.modeloRelato,
  };
}

/**
 * Modelos na ordem de tentativa. Cada função usa o seu modelo e recorre ao outro só em falha,
 * para que uma não consuma a cota da outra.
 */
export function ordemModelos(cfg: ConfigIA, funcao: "sugestoes" | "relato"): string[] {
  const lista = funcao === "sugestoes"
    ? [cfg.modeloSugestoes, cfg.modeloRelato]
    : [cfg.modeloRelato, cfg.modeloSugestoes];
  return lista.filter((m, i) => lista.indexOf(m) === i);
}
