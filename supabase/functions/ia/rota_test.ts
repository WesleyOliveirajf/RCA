import { assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { carregarConfig } from "./config.ts";
import type { Tentativa } from "./groq.ts";
import { type Opcoes, tratar } from "./rota.ts";
import type { Candidato } from "./sugestoes.ts";
import type { Funcao, Repositorio, SugestoesGravadas } from "./uso.ts";

const CARD = "11111111-2222-3333-4444-555555555555";
const AGORA = new Date("2026-12-29T15:00:00Z"); // terça-feira, 12h em São Paulo

const config = carregarConfig((n) => ({ GROQ_API_KEY: "gsk_segredo" } as Record<string, string>)[n]);

interface Espiao {
  repo: Repositorio;
  registrados: { funcao: Funcao; tentativas: Tentativa[] }[];
  salvos: { dia: string; s: Omit<SugestoesGravadas, "created_at">; geradoEm: Date }[];
  buscas: { limite: number; excluir: string[] }[];
  contagens: { funcao: Funcao; desde: Date; somenteSucesso: boolean | undefined }[];
}

function candidato(n: number, extra: Partial<Candidato> = {}): Candidato {
  return {
    card_id: `c0000000-0000-4000-8000-00000000000${n}`,
    cliente_id: `d0000000-0000-4000-8000-00000000000${n}`,
    etapa: "inativos",
    prioridade: "media",
    segmento: "varejo",
    razao_social: `Empresa Número ${n} Ltda`,
    nome_fantasia: `Fantasia${n}`,
    nome_contato: `Contato${n} Silva`,
    valor_historico: 10000 * n,
    qtd_compras: n,
    meses_sem_comprar: 6 + n,
    dias_sem_contato: 10 * n,
    ultimo_resultado: "sem_resposta",
    ultimo_resumo: `Falei com Contato${n} Silva da Fantasia${n}`,
    tarefa_titulo: null,
    dias_atraso_tarefa: null,
    dias_atraso_retorno: null,
    pontos: 100 - n,
    ...extra,
  };
}

const CANDIDATOS: Candidato[] = [candidato(1), candidato(2), candidato(3)];

function repoFalso(sobrescreve: Partial<Repositorio> = {}): Espiao {
  const registrados: Espiao["registrados"] = [];
  const salvos: Espiao["salvos"] = [];
  const buscas: Espiao["buscas"] = [];
  const contagens: Espiao["contagens"] = [];
  const repo: Repositorio = {
    usuarioAtivo: () => Promise.resolve(true),
    iaHabilitada: () => Promise.resolve(true),
    buscarCard: () =>
      Promise.resolve({
        id: CARD,
        cliente: { razao_social: "Malharia Exemplo Ltda", nome_fantasia: "Malharia Exemplo", nome_contato: "Maria Souza" },
      }),
    contarUsoUsuario: (funcao, desde, somenteSucesso) => {
      contagens.push({ funcao, desde, somenteSucesso });
      return Promise.resolve(0);
    },
    contarUsoModelo: () => Promise.resolve(0),
    registrarUso: (funcao, tentativas) => {
      registrados.push({ funcao, tentativas });
      return Promise.resolve();
    },
    lerSugestoesDoDia: () => Promise.resolve(null),
    salvarSugestoes: (dia, s, geradoEm) => {
      salvos.push({ dia, s, geradoEm });
      return Promise.resolve();
    },
    clientesSugeridosAOutros: () => Promise.resolve([]),
    buscarCandidatos: (limite, excluir) => {
      buscas.push({ limite, excluir });
      return Promise.resolve(CANDIDATOS);
    },
    clientesContatadosDesde: () => Promise.resolve(new Set<string>()),
    purgarAntigos: () => Promise.resolve(),
    ...sobrescreve,
  };
  return { repo, registrados, salvos, buscas, contagens };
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

// ---------------------------------------------------------------------------------------------
// F1: sugestões do dia
// ---------------------------------------------------------------------------------------------

const PEDIDO_F1 = { acao: "sugestoes" };
const INICIO_DO_DIA = "2026-12-29T03:00:00.000Z";

const itemIa = (ref: string, extra: Record<string, unknown> = {}) => ({
  ref,
  acao: "Retomar proposta",
  canal: "whatsapp",
  motivo: "Pediu retorno na semana passada.",
  ...extra,
});

function f1Ok(itens: unknown[]): Response {
  return groqOk({ itens });
}

function gravadas(origem: "ia" | "regras", criadoEm: string): SugestoesGravadas {
  return {
    origem,
    modelo: origem === "ia" ? "openai/gpt-oss-120b" : null,
    created_at: criadoEm,
    itens: [{
      card_id: CANDIDATOS[0].card_id,
      cliente_id: CANDIDATOS[0].cliente_id,
      acao: "Do cache",
      canal: "email",
      motivo: "Guardado hoje.",
    }],
  };
}

Deno.test("F1: corpo inválido, usuário inativo e IA desligada", async () => {
  const a = repoFalso();
  assertEquals((await tratar(pedido({ ...PEDIDO_F1, atualizar: "sim" }), a.repo, opcoes(semRede))).status, 400);
  const b = repoFalso({ usuarioAtivo: () => Promise.resolve(false) });
  assertEquals((await tratar(pedido(PEDIDO_F1), b.repo, opcoes(semRede))).status, 403);
  const c = repoFalso({ iaHabilitada: () => Promise.resolve(false) });
  const r = await tratar(pedido(PEDIDO_F1), c.repo, opcoes(semRede));
  assertEquals(r.status, 503);
  assertEquals(await codigo(r), "ia_desligada");
});

Deno.test("F1: com IA, ordena, grava o cache e não vaza nome, telefone, UUID nem cliente_id", async () => {
  const { repo, registrados, salvos, buscas } = repoFalso({
    clientesSugeridosAOutros: () => Promise.resolve(["d0000000-0000-4000-8000-000000000009"]),
  });
  let enviado = "";
  const f: typeof fetch = (_u, i) => {
    enviado = String(i?.body);
    return Promise.resolve(f1Ok([itemIa("C3"), itemIa("C1", { canal: "ligacao" })]));
  };
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(f));
  assertEquals(r.status, 200);
  const corpo = await r.json();

  assertEquals(corpo.origem, "ia");
  assertEquals(corpo.gerado_em, AGORA.toISOString());
  assertEquals(corpo.itens.map((i: { card_id: string }) => i.card_id), CANDIDATOS.map((c) => c.card_id).reverse().slice(0, 1).concat(
    [CANDIDATOS[0].card_id, CANDIDATOS[1].card_id],
  ));
  assertEquals(corpo.itens[0], {
    card_id: CANDIDATOS[2].card_id,
    acao: "Retomar proposta",
    canal: "whatsapp",
    motivo: "Pediu retorno na semana passada.",
    feito: false,
  });
  assertFalse(JSON.stringify(corpo).includes("cliente_id"));
  assertFalse(JSON.stringify(corpo).includes(CANDIDATOS[0].cliente_id));

  // O provedor não recebe nomes nem identificadores.
  for (const c of CANDIDATOS) {
    for (const proibido of [c.card_id, c.cliente_id, c.razao_social!, c.nome_fantasia!, "Contato", "Silva"]) {
      assertFalse(enviado.includes(proibido as string), `vazou: ${proibido}`);
    }
  }

  assertEquals(buscas, [{ limite: 15, excluir: ["d0000000-0000-4000-8000-000000000009"] }]);
  assertEquals(salvos.length, 1);
  assertEquals(salvos[0].dia, "2026-12-29");
  assertEquals(salvos[0].s.origem, "ia");
  assertEquals(salvos[0].s.modelo, "openai/gpt-oss-120b");
  assertEquals(salvos[0].s.itens.length, 3);
  assertEquals(salvos[0].s.itens[0].cliente_id, CANDIDATOS[2].cliente_id);
  assertEquals(registrados[0].funcao, "sugestoes");
  assertEquals(registrados[0].tentativas.map((t) => [t.modelo, t.status]), [["openai/gpt-oss-120b", "sucesso"]]);
});

Deno.test("F1: cotas contam sucessos e tentativas do dia, desde o início do dia em São Paulo", async () => {
  const { repo, contagens } = repoFalso();
  await tratar(pedido(PEDIDO_F1), repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C1")]))));
  assertEquals(contagens.length, 2);
  assertEquals(contagens.map((c) => [c.funcao, c.somenteSucesso]), [["sugestoes", true], ["sugestoes", undefined]]);
  for (const c of contagens) assertEquals(c.desde.toISOString(), INICIO_DO_DIA);
});

Deno.test("F1: com o provedor falhando, o teto de tentativas impede novas chamadas (cai nas regras)", async () => {
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(f1Ok([itemIa("C1")]));
  };
  // Nenhum sucesso hoje, mas 6 tentativas que falharam.
  const { repo, salvos } = repoFalso({
    contarUsoUsuario: (_f, _d, somenteSucesso) => Promise.resolve(somenteSucesso ? 0 : 6),
  });
  const r = await tratar(pedido({ acao: "sugestoes", atualizar: true }), repo, opcoes(f));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).origem, "regras");
  assertEquals(chamadas, 0);
  assertEquals(salvos[0].s.origem, "regras");
});

Deno.test("F1: apaga dados antigos (sugestões de 7 dias, consumo de 90) e ignora falha da limpeza", async () => {
  const cortes: [string, string][] = [];
  const ok = repoFalso({
    purgarAntigos: (dia, uso) => {
      cortes.push([dia, uso.toISOString()]);
      return Promise.resolve();
    },
  });
  await tratar(pedido(PEDIDO_F1), ok.repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C1")]))));
  assertEquals(cortes, [["2026-12-22", "2026-09-30T15:00:00.000Z"]]);

  const falha = repoFalso({ purgarAntigos: () => Promise.reject(new Error("falha em ia_uso")) });
  const r = await tratar(pedido(PEDIDO_F1), falha.repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C1")]))));
  assertEquals(r.status, 200);
});

Deno.test("F1: cache de hoje da IA volta sem gastar cota, com `feito` calculado", async () => {
  const cache = gravadas("ia", "2026-12-29T11:00:00.000Z");
  const { repo, buscas, salvos } = repoFalso({
    lerSugestoesDoDia: () => Promise.resolve(cache),
    clientesContatadosDesde: (ids, desde) => {
      assertEquals(ids, [CANDIDATOS[0].cliente_id]);
      assertEquals(desde.toISOString(), INICIO_DO_DIA);
      return Promise.resolve(new Set([CANDIDATOS[0].cliente_id]));
    },
  });
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(semRede));
  const corpo = await r.json();
  assertEquals(corpo.origem, "ia");
  assertEquals(corpo.gerado_em, "2026-12-29T11:00:00.000Z");
  assertEquals(corpo.itens, [{ card_id: CANDIDATOS[0].card_id, acao: "Do cache", canal: "email", motivo: "Guardado hoje.", feito: true }]);
  assertEquals(buscas.length, 0);
  assertEquals(salvos.length, 0);
});

Deno.test("F1: cache de regras com menos de 1 hora é aproveitado; com mais, tenta a IA de novo", async () => {
  const recente = repoFalso({ lerSugestoesDoDia: () => Promise.resolve(gravadas("regras", "2026-12-29T14:30:00.000Z")) });
  const r1 = await tratar(pedido(PEDIDO_F1), recente.repo, opcoes(semRede));
  assertEquals((await r1.json()).origem, "regras");
  assertEquals(recente.buscas.length, 0);

  const velho = repoFalso({ lerSugestoesDoDia: () => Promise.resolve(gravadas("regras", "2026-12-29T13:30:00.000Z")) });
  const r2 = await tratar(pedido(PEDIDO_F1), velho.repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C2")]))));
  assertEquals((await r2.json()).origem, "ia");
  assertEquals(velho.salvos.length, 1);
});

Deno.test("F1: atualizar gera de novo; com a cota esgotada devolve o cache", async () => {
  const cache = gravadas("ia", "2026-12-29T11:00:00.000Z");
  const nova = repoFalso({ lerSugestoesDoDia: () => Promise.resolve(cache) });
  const r1 = await tratar(pedido({ ...PEDIDO_F1, atualizar: true }), nova.repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C2")]))));
  assertEquals((await r1.json()).gerado_em, AGORA.toISOString());
  assertEquals(nova.salvos.length, 1);

  // 1 geração + 2 atualizações = 3 sucessos no dia.
  const esgotada = repoFalso({
    lerSugestoesDoDia: () => Promise.resolve(cache),
    contarUsoUsuario: () => Promise.resolve(3),
  });
  const r2 = await tratar(pedido({ ...PEDIDO_F1, atualizar: true }), esgotada.repo, opcoes(semRede));
  assertEquals(r2.status, 200);
  const corpo = await r2.json();
  assertEquals(corpo.gerado_em, "2026-12-29T11:00:00.000Z");
  assertEquals(corpo.itens[0].acao, "Do cache");
  assertEquals(esgotada.salvos.length, 0);
});

Deno.test("F1: cota de geração esgotada e sem cache gera pelas regras, sem chamar a IA", async () => {
  const { repo, salvos } = repoFalso({ contarUsoUsuario: () => Promise.resolve(3) });
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(semRede));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).origem, "regras");
  assertEquals(salvos[0].s.origem, "regras");
  assertEquals(salvos[0].s.modelo, null);
});

Deno.test("F1: falha nos dois modelos não é erro: 200 com origem regras", async () => {
  const { repo, registrados, salvos } = repoFalso();
  const f: typeof fetch = () => Promise.resolve(new Response("{}", { status: 500 }));
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(f));
  assertEquals(r.status, 200);
  const corpo = await r.json();
  assertEquals(corpo.origem, "regras");
  assertEquals(corpo.itens.length, 3);
  assertEquals(corpo.itens[0].acao, "Tentar reativação");
  assertEquals(registrados[0].tentativas.length, 2);
  assertEquals(salvos[0].s.origem, "regras");
});

Deno.test("F1: chave inválida (401) também cai nas regras, com uma tentativa só", async () => {
  const { repo, registrados } = repoFalso();
  let chamadas = 0;
  const f: typeof fetch = () => {
    chamadas++;
    return Promise.resolve(new Response("{}", { status: 401 }));
  };
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(f));
  assertEquals((await r.json()).origem, "regras");
  assertEquals(chamadas, 1);
  assertEquals(registrados[0].tentativas.length, 1);
});

Deno.test("F1: sem GROQ_API_KEY usa regras sem rede", async () => {
  const { repo } = repoFalso();
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(semRede, { config: carregarConfig(() => undefined) }));
  assertEquals((await r.json()).origem, "regras");
});

Deno.test("F1: resposta sem nenhum item válido troca de modelo e depois cai nas regras", async () => {
  const { repo } = repoFalso();
  let n = 0;
  const f: typeof fetch = () => {
    n++;
    return Promise.resolve(f1Ok([itemIa("C9")]));
  };
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(f));
  assertEquals(n, 2);
  assertEquals((await r.json()).origem, "regras");
});

Deno.test("F1: sem candidatos devolve lista vazia, sem IA e sem gravar", async () => {
  const { repo, salvos, registrados } = repoFalso({ buscarCandidatos: () => Promise.resolve([]) });
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(semRede));
  assertEquals(r.status, 200);
  assertEquals((await r.json()).itens, []);
  assertEquals(salvos.length, 0);
  assertEquals(registrados.length, 0);
});

Deno.test("F1: compromisso vencido que a IA omitiu volta ao topo", async () => {
  const vencida = [CANDIDATOS[0], CANDIDATOS[1], candidato(3, { tarefa_titulo: "Enviar contrato", dias_atraso_tarefa: 2 })];
  const { repo } = repoFalso({ buscarCandidatos: () => Promise.resolve(vencida) });
  const r = await tratar(pedido(PEDIDO_F1), repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C1"), itemIa("C2")]))));
  const corpo = await r.json();
  assertEquals(corpo.origem, "ia");
  assertEquals(corpo.itens[0].card_id, vencida[2].card_id);
  assertEquals(corpo.itens[0].acao, "Enviar contrato");
  assertEquals(corpo.itens[0].motivo, "Tarefa vencida há 2 dias.");
});

Deno.test("F1: modelo com cota diária esgotada é pulado; sem nenhum, usa regras", async () => {
  const usados: string[] = [];
  const f: typeof fetch = (_u, i) => {
    usados.push(JSON.parse(String(i?.body)).model);
    return Promise.resolve(f1Ok([itemIa("C1")]));
  };
  const um = repoFalso({ contarUsoModelo: (m) => Promise.resolve(m === "openai/gpt-oss-120b" ? 90 : 0) });
  const r1 = await tratar(pedido(PEDIDO_F1), um.repo, opcoes(f));
  assertEquals(usados, ["openai/gpt-oss-20b"]);
  assertEquals((await r1.json()).origem, "ia");

  const nenhum = repoFalso({ contarUsoModelo: () => Promise.resolve(90) });
  const r2 = await tratar(pedido(PEDIDO_F1), nenhum.repo, opcoes(semRede));
  assertEquals((await r2.json()).origem, "regras");
});

Deno.test("F1: falha do banco vira ia_indisponivel; falha ao gravar cache ou uso não derruba", async () => {
  const quebrado = repoFalso({ buscarCandidatos: () => Promise.reject(new Error("rpc fora")) });
  const r1 = await tratar(pedido(PEDIDO_F1), quebrado.repo, opcoes(semRede));
  assertEquals(r1.status, 503);
  assertEquals(await codigo(r1), "ia_indisponivel");

  const naoGrava = repoFalso({
    salvarSugestoes: () => Promise.reject(new Error("banco fora")),
    registrarUso: () => Promise.reject(new Error("banco fora")),
  });
  const r2 = await tratar(pedido(PEDIDO_F1), naoGrava.repo, opcoes(() => Promise.resolve(f1Ok([itemIa("C1")]))));
  assertEquals(r2.status, 200);
  assertEquals((await r2.json()).origem, "ia");
});
