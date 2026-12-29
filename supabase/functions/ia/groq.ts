// Única camada que usa rede. Chama a API compatível com OpenAI (Groq) e troca de modelo em falha.
// Recebe `fetch` por parâmetro para permitir testes sem rede.
// Nunca repassa nem registra o corpo de erro do provedor.

import { LIMITES } from "./config.ts";

export type StatusTentativa = "sucesso" | "limite" | "timeout" | "erro" | "invalido";

/** Uma tentativa HTTP. Vira uma linha em ia_uso, inclusive as que falham. */
export interface Tentativa {
  modelo: string;
  status: StatusTentativa;
  tokensEntrada: number | null;
  tokensSaida: number | null;
  latenciaMs: number;
}

export interface Mensagem {
  role: "system" | "user";
  content: string;
}

export interface PedidoGroq<T> {
  baseUrl: string;
  apiKey: string;
  /** Modelos na ordem de tentativa; só os dois primeiros são usados. */
  modelos: string[];
  mensagens: Mensagem[];
  schemaNome: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  /** Converte o JSON recebido no tipo final, ou devolve null se for inaceitável (conta como "invalido"). */
  validar: (dados: unknown) => T | null;
  fetchFn?: typeof fetch;
  prazoMs?: number;
}

export type ResultadoGroq<T> =
  | { ok: true; modelo: string; dados: T; tentativas: Tentativa[] }
  | {
    ok: false;
    /** nao_autorizado: chave errada (401), sem segunda tentativa. */
    motivo: "nao_autorizado" | "falhou" | "sem_modelo";
    tentativas: Tentativa[];
  };

interface RespostaChat {
  choices?: { finish_reason?: string; message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

function corpo(p: PedidoGroq<unknown>, modelo: string): string {
  return JSON.stringify({
    model: modelo,
    messages: p.mensagens,
    temperature: 0.2,
    reasoning_effort: "low",
    include_reasoning: false,
    max_completion_tokens: p.maxTokens,
    response_format: {
      type: "json_schema",
      json_schema: { name: p.schemaNome, strict: true, schema: p.schema },
    },
  });
}

async function tentar<T>(
  p: PedidoGroq<T>,
  modelo: string,
): Promise<{ tentativa: Tentativa; dados?: T; naoAutorizado?: boolean }> {
  const fetchFn = p.fetchFn ?? fetch;
  const inicio = Date.now();
  const nova = (
    status: StatusTentativa,
    uso?: RespostaChat["usage"],
  ): Tentativa => ({
    modelo,
    status,
    tokensEntrada: uso?.prompt_tokens ?? null,
    tokensSaida: uso?.completion_tokens ?? null,
    latenciaMs: Date.now() - inicio,
  });

  let resposta: Response;
  try {
    resposta = await fetchFn(`${p.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${p.apiKey}` },
      body: corpo(p, modelo),
      signal: AbortSignal.timeout(p.prazoMs ?? LIMITES.prazoMs),
    });
  } catch (e) {
    const nome = e instanceof Error ? e.name : "";
    return { tentativa: nova(nome === "TimeoutError" || nome === "AbortError" ? "timeout" : "erro") };
  }

  if (resposta.status === 429) return { tentativa: nova("limite") };
  if (resposta.status === 401) return { tentativa: nova("erro"), naoAutorizado: true };
  if (!resposta.ok) return { tentativa: nova("erro") };

  let json: RespostaChat;
  try {
    json = await resposta.json();
  } catch {
    return { tentativa: nova("invalido") };
  }

  const escolha = json.choices?.[0];
  const conteudo = escolha?.message?.content;
  if (escolha?.finish_reason !== "stop" || typeof conteudo !== "string") {
    return { tentativa: nova("invalido", json.usage) };
  }
  let bruto: unknown;
  try {
    bruto = JSON.parse(conteudo);
  } catch {
    return { tentativa: nova("invalido", json.usage) };
  }
  const dados = p.validar(bruto);
  if (dados === null) return { tentativa: nova("invalido", json.usage) };
  return { tentativa: nova("sucesso", json.usage), dados };
}

/** No máximo duas tentativas (principal e alternativo), sem espera e sem laço de repetição. */
export async function chamarGroq<T>(p: PedidoGroq<T>): Promise<ResultadoGroq<T>> {
  const modelos = p.modelos.slice(0, LIMITES.tentativasMax);
  if (modelos.length === 0) return { ok: false, motivo: "sem_modelo", tentativas: [] };

  const tentativas: Tentativa[] = [];
  for (const modelo of modelos) {
    const r = await tentar(p, modelo);
    tentativas.push(r.tentativa);
    if (r.dados !== undefined) return { ok: true, modelo, dados: r.dados, tentativas };
    // 401: a chave está errada, o segundo modelo falharia do mesmo jeito.
    if (r.naoAutorizado) return { ok: false, motivo: "nao_autorizado", tentativas };
  }
  return { ok: false, motivo: "falhou", tentativas };
}
