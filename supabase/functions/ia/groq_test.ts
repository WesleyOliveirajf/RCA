import { assert, assertEquals, assertFalse } from "@std/assert";
import { chamarGroq, type PedidoGroq } from "./groq.ts";

type Dados = { itens: string[] };

const validar = (d: unknown): Dados | null => {
  const itens = (d as { itens?: unknown })?.itens;
  return Array.isArray(itens) && itens.length > 0 ? (d as Dados) : null;
};

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });
}

function ok(conteudo: unknown, finish = "stop") {
  return {
    choices: [{ finish_reason: finish, message: { content: typeof conteudo === "string" ? conteudo : JSON.stringify(conteudo) } }],
    usage: { prompt_tokens: 100, completion_tokens: 20 },
  };
}

function pedido(fetchFn: typeof fetch, extra: Partial<PedidoGroq<Dados>> = {}): PedidoGroq<Dados> {
  return {
    baseUrl: "https://api.exemplo/v1",
    apiKey: "gsk_segredo",
    modelos: ["modelo-a", "modelo-b"],
    mensagens: [{ role: "system", content: "s" }, { role: "user", content: "u" }],
    schemaNome: "teste",
    schema: { type: "object" },
    maxTokens: 100,
    validar,
    fetchFn,
    prazoMs: 200,
    ...extra,
  };
}

Deno.test("sucesso na primeira tentativa, com corpo correto", async () => {
  let url = "";
  let init: RequestInit | undefined;
  const f: typeof fetch = (u, i) => {
    url = String(u);
    init = i;
    return Promise.resolve(resposta(ok({ itens: ["x"] })));
  };
  const r = await chamarGroq(pedido(f));
  assert(r.ok);
  assertEquals(r.modelo, "modelo-a");
  assertEquals(r.dados, { itens: ["x"] });
  assertEquals(r.tentativas.length, 1);
  assertEquals(r.tentativas[0].status, "sucesso");
  assertEquals(r.tentativas[0].tokensEntrada, 100);
  assertEquals(r.tentativas[0].tokensSaida, 20);

  assertEquals(url, "https://api.exemplo/v1/chat/completions");
  assertEquals((init?.headers as Record<string, string>).Authorization, "Bearer gsk_segredo");
  const corpo = JSON.parse(String(init?.body));
  assertEquals(corpo.model, "modelo-a");
  assertEquals(corpo.temperature, 0.2);
  assertEquals(corpo.reasoning_effort, "low");
  assertEquals(corpo.include_reasoning, false);
  assertEquals(corpo.max_completion_tokens, 100);
  assertEquals(corpo.response_format.type, "json_schema");
  assertEquals(corpo.response_format.json_schema.strict, true);
  assertEquals(corpo.stream, undefined);
  assertEquals(corpo.tools, undefined);
});

Deno.test("429 troca de modelo", async () => {
  const usados: string[] = [];
  const f: typeof fetch = (_u, i) => {
    const m = JSON.parse(String(i?.body)).model;
    usados.push(m);
    return Promise.resolve(m === "modelo-a" ? resposta({}, 429) : resposta(ok({ itens: ["y"] })));
  };
  const r = await chamarGroq(pedido(f));
  assert(r.ok);
  assertEquals(r.modelo, "modelo-b");
  assertEquals(usados, ["modelo-a", "modelo-b"]);
  assertEquals(r.tentativas.map((t) => t.status), ["limite", "sucesso"]);
});

Deno.test("401 não tenta o segundo modelo", async () => {
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(resposta({ error: "chave invalida gsk_segredo" }, 401));
  };
  const r = await chamarGroq(pedido(f));
  assertFalse(r.ok);
  if (!r.ok) assertEquals(r.motivo, "nao_autorizado");
  assertEquals(chamadas, 1);
  assertEquals(r.tentativas.length, 1);
  assertEquals(r.tentativas[0].status, "erro");
});

Deno.test("prazo estourado vira timeout e troca de modelo", async () => {
  const f: typeof fetch = (_u, i) => {
    const m = JSON.parse(String(i?.body)).model;
    if (m === "modelo-b") return Promise.resolve(resposta(ok({ itens: ["z"] })));
    const sinal = i?.signal as AbortSignal;
    return new Promise((_res, rej) => sinal.addEventListener("abort", () => rej(sinal.reason)));
  };
  const r = await chamarGroq(pedido(f, { prazoMs: 20 }));
  assert(r.ok);
  assertEquals(r.tentativas.map((t) => t.status), ["timeout", "sucesso"]);
});

Deno.test("erro de rede e HTTP 500 contam como erro", async () => {
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return n === 1 ? Promise.reject(new TypeError("rede")) : Promise.resolve(resposta({}, 500));
  };
  const r = await chamarGroq(pedido(f));
  assertFalse(r.ok);
  assertEquals(r.tentativas.map((t) => t.status), ["erro", "erro"]);
});

Deno.test("finish_reason length é inválido e troca de modelo", async () => {
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return Promise.resolve(resposta(n === 1 ? ok('{"itens":["cort', "length") : ok({ itens: ["ok"] })));
  };
  const r = await chamarGroq(pedido(f));
  assert(r.ok);
  assertEquals(r.tentativas.map((t) => t.status), ["invalido", "sucesso"]);
});

Deno.test("JSON inválido e validação reprovada trocam de modelo", async () => {
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return Promise.resolve(resposta(n === 1 ? ok("isto não é json") : ok({ itens: [] })));
  };
  const r = await chamarGroq(pedido(f));
  assertFalse(r.ok);
  assertEquals(r.tentativas.map((t) => t.status), ["invalido", "invalido"]);
});

Deno.test("as duas tentativas falham: no máximo duas chamadas", async () => {
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(resposta({}, 429));
  };
  const r = await chamarGroq(pedido(f, { modelos: ["a", "b", "c"] }));
  assertFalse(r.ok);
  if (!r.ok) assertEquals(r.motivo, "falhou");
  assertEquals(chamadas, 2);
});

Deno.test("sem modelos disponíveis não chama a rede", async () => {
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(resposta({}));
  };
  const r = await chamarGroq(pedido(f, { modelos: [] }));
  assertFalse(r.ok);
  if (!r.ok) assertEquals(r.motivo, "sem_modelo");
  assertEquals(chamadas, 0);
});

Deno.test("resposta sem corpo JSON é inválida", async () => {
  const f: typeof fetch = () => Promise.resolve(new Response("<html>", { status: 200 }));
  const r = await chamarGroq(pedido(f, { modelos: ["a"] }));
  assertFalse(r.ok);
  assertEquals(r.tentativas[0].status, "invalido");
});
