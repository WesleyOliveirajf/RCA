import { assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { carregarConfig } from "./config.ts";
import type { Tentativa } from "./groq.ts";
import { type Opcoes, tratar } from "./rota.ts";
import type { Funcao, Repositorio } from "./uso.ts";

const CARD = "11111111-2222-3333-4444-555555555555";
const AGORA = new Date("2026-12-29T15:00:00Z"); // terça-feira, 12h em São Paulo

const config = carregarConfig((n) => ({ GROQ_API_KEY: "gsk_segredo" } as Record<string, string>)[n]);

interface Espiao {
  repo: Repositorio;
  registrados: { funcao: Funcao; tentativas: Tentativa[] }[];
}

function repoFalso(sobrescreve: Partial<Repositorio> = {}): Espiao {
  const registrados: Espiao["registrados"] = [];
  const repo: Repositorio = {
    usuarioAtivo: () => Promise.resolve(true),
    iaHabilitada: () => Promise.resolve(true),
    buscarCard: () =>
      Promise.resolve({
        id: CARD,
        cliente: { razao_social: "Malharia Exemplo Ltda", nome_fantasia: "Malharia Exemplo", nome_contato: "Maria Souza" },
      }),
    contarUsoUsuario: () => Promise.resolve(0),
    contarUsoModelo: () => Promise.resolve(0),
    registrarUso: (funcao, tentativas) => {
      registrados.push({ funcao, tentativas });
      return Promise.resolve();
    },
    ...sobrescreve,
  };
  return { repo, registrados };
}

function pedido(corpo: unknown, metodo = "POST"): Request {
  return new Request("https://x/functions/v1/ia", {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: metodo === "POST" ? (typeof corpo === "string" ? corpo : JSON.stringify(corpo)) : undefined,
  });
}

const VALIDO = { acao: "organizar_relato", card_id: CARD, relato: "falei com a maria, pediu tabela, ligar terça 14h" };

function groqOk(conteudo: unknown): Response {
  return Response.json({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify(conteudo) } }],
    usage: { prompt_tokens: 300, completion_tokens: 80 },
  });
}

const PROPOSTA = {
  resumo: "Falou com [NOME_1] e ela pediu a tabela de preços.",
  tipo: "ligacao",
  resultado: "agendar_retorno",
  retorno_data: "2027-01-05",
  retorno_em_dias: null,
  retorno_hora: "14:00",
  tarefa_titulo: "Ligar para [NOME_1] sobre a tabela",
};

function opcoes(fetchFn: typeof fetch, extra: Partial<Opcoes> = {}): Opcoes {
  return { config, fetchFn, agora: AGORA, ...extra };
}

const semRede: typeof fetch = () => {
  throw new Error("não deveria chamar a rede");
};

async function codigo(r: Response): Promise<string> {
  return (await r.json()).codigo;
}

Deno.test("entrada inválida: método, JSON quebrado, ação desconhecida, relato curto", async () => {
  const { repo } = repoFalso();
  assertEquals((await tratar(pedido(null, "GET"), repo, opcoes(semRede))).status, 400);
  assertEquals((await tratar(pedido("{quebrado"), repo, opcoes(semRede))).status, 400);
  assertEquals((await tratar(pedido({ ...VALIDO, acao: "outra" }), repo, opcoes(semRede))).status, 400);
  const r = await tratar(pedido({ ...VALIDO, relato: "curto" }), repo, opcoes(semRede));
  assertEquals(r.status, 400);
  assertEquals(await codigo(r), "entrada_invalida");
});

Deno.test("usuário inativo: 403", async () => {
  const { repo } = repoFalso({ usuarioAtivo: () => Promise.resolve(false) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 403);
  assertEquals(await codigo(r), "acesso_negado");
});

Deno.test("IA desligada: 503 ia_desligada, sem chamar a rede", async () => {
  const { repo } = repoFalso({ iaHabilitada: () => Promise.resolve(false) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 503);
  assertEquals(await codigo(r), "ia_desligada");
});

Deno.test("card inexistente ou bloqueado pelo RLS: 404", async () => {
  const { repo } = repoFalso({ buscarCard: () => Promise.resolve(null) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 404);
  assertEquals(await codigo(r), "card_nao_encontrado");
});

Deno.test("cota pessoal esgotada: 429", async () => {
  const { repo } = repoFalso({ contarUsoUsuario: () => Promise.resolve(15) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 429);
  assertEquals(await codigo(r), "limite_usuario");
});

Deno.test("sem GROQ_API_KEY: 503 ia_indisponivel", async () => {
  const { repo } = repoFalso();
  const semChave = carregarConfig(() => undefined);
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede, { config: semChave }));
  assertEquals(r.status, 503);
  assertEquals(await codigo(r), "ia_indisponivel");
});

Deno.test("sucesso: nada pessoal sai e os nomes voltam na resposta", async () => {
  const { repo, registrados } = repoFalso();
  let enviado = "";
  const f: typeof fetch = (_u, i) => {
    enviado = String(i?.body);
    // O provedor só enxerga marcadores; usa o que foi enviado no lugar da pessoa.
    const pessoa = /falei com a (\[NOME_\d+\])/.exec(enviado)?.[1] ?? "[NOME_99]";
    return Promise.resolve(groqOk({
      ...PROPOSTA,
      resumo: `Falou com ${pessoa} e ela pediu a tabela de preços.`,
      tarefa_titulo: `Ligar para ${pessoa} sobre a tabela`,
    }));
  };
  const relato =
    "falei com a Maria Souza da Malharia Exemplo (maria@malharia.com, 11 99999-8888, CNPJ 12.345.678/0001-95), pediu tabela, ligar terça 14h";
  const r = await tratar(pedido({ ...VALIDO, relato, nome_contato: "Maria" }), repo, opcoes(f));
  assertEquals(r.status, 200);

  for (const proibido of ["maria", "Souza", "Malharia", "malharia.com", "99999", "12.345.678", "0001-95"]) {
    assertFalse(enviado.toLowerCase().includes(proibido.toLowerCase()), `vazou: ${proibido}`);
  }
  assertFalse(enviado.includes(CARD), "card_id não deve ir ao provedor");
  assertStringIncludes(enviado, "<relato>");
  assertStringIncludes(enviado, "Hoje: 2026-12-29 (terça-feira)");

  const corpo = await r.json();
  assertEquals(corpo.resumo, "Falou com Maria Souza e ela pediu a tabela de preços.");
  assertEquals(corpo.proximo_contato, "2027-01-05");
  assertEquals(corpo.tarefa_agendada_para, "2027-01-05T14:00");
  assertEquals(corpo.tarefa_titulo, "Ligar para Maria Souza sobre a tabela");
  assertEquals(corpo.resultado, "agendar_retorno");

  assertEquals(registrados.length, 1);
  assertEquals(registrados[0].funcao, "organizar_relato");
  assertEquals(registrados[0].tentativas.map((t) => [t.modelo, t.status]), [["openai/gpt-oss-20b", "sucesso"]]);
});

Deno.test("429 do primeiro modelo: usa o segundo e registra as duas tentativas", async () => {
  const { repo, registrados } = repoFalso();
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return Promise.resolve(n === 1 ? new Response("{}", { status: 429 }) : groqOk(PROPOSTA));
  };
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 200);
  assertEquals(registrados[0].tentativas.map((t) => [t.modelo, t.status]), [
    ["openai/gpt-oss-20b", "limite"],
    ["openai/gpt-oss-120b", "sucesso"],
  ]);
});

Deno.test("modelo com cota diária esgotada é pulado", async () => {
  const { repo } = repoFalso({ contarUsoModelo: (m) => Promise.resolve(m === "openai/gpt-oss-20b" ? 90 : 0) });
  const usados: string[] = [];
  const f: typeof fetch = (_u, i) => {
    usados.push(JSON.parse(String(i?.body)).model);
    return Promise.resolve(groqOk(PROPOSTA));
  };
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 200);
  assertEquals(usados, ["openai/gpt-oss-120b"]);
});

Deno.test("os dois modelos sem cota: 503 sem chamar a rede", async () => {
  const { repo } = repoFalso({ contarUsoModelo: () => Promise.resolve(90) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 503);
  assertEquals(await codigo(r), "ia_indisponivel");
});

Deno.test("falha nos dois modelos: 503, sem repassar o erro do provedor", async () => {
  const { repo, registrados } = repoFalso();
  const f: typeof fetch = () => Promise.resolve(new Response('{"error":{"message":"segredo do provedor gsk_x"}}', { status: 500 }));
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 503);
  const texto = JSON.stringify(await r.json());
  assertFalse(texto.includes("segredo do provedor"));
  assertFalse(texto.includes("gsk_"));
  assertEquals(registrados[0].tentativas.length, 2);
});

Deno.test("chave inválida (401): uma tentativa só", async () => {
  const { repo, registrados } = repoFalso();
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(new Response("{}", { status: 401 }));
  };
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 503);
  assertEquals(chamadas, 1);
  assertEquals(registrados[0].tentativas.length, 1);
});

Deno.test("resposta com marcador inventado no resumo troca de modelo", async () => {
  const { repo } = repoFalso();
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return Promise.resolve(groqOk(n === 1 ? { ...PROPOSTA, resumo: "Falou com [NOME_9]." } : PROPOSTA));
  };
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 200);
  assertEquals(n, 2);
});

Deno.test("falha ao registrar uso não derruba a resposta", async () => {
  const { repo } = repoFalso({ registrarUso: () => Promise.reject(new Error("banco fora")) });
  const f: typeof fetch = () => Promise.resolve(groqOk(PROPOSTA));
  const r = await tratar(pedido(VALIDO), repo, opcoes(f));
  assertEquals(r.status, 200);
});

Deno.test("erro inesperado do banco vira ia_indisponivel", async () => {
  const { repo } = repoFalso({ buscarCard: () => Promise.reject(new Error("boom")) });
  const r = await tratar(pedido(VALIDO), repo, opcoes(semRede));
  assertEquals(r.status, 503);
  assertEquals(await codigo(r), "ia_indisponivel");
});
