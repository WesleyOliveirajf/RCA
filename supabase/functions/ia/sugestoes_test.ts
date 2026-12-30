import { assert, assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import {
  type Candidato,
  consolidar,
  montarMensagemUsuario,
  SCHEMA_SUGESTOES,
  textoRegras,
  validarSugestoes,
  vencido,
} from "./sugestoes.ts";

let seq = 0;
function uuid(): string {
  seq++;
  return `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
}

function cand(extra: Partial<Candidato> = {}): Candidato {
  return {
    card_id: uuid(),
    cliente_id: uuid(),
    etapa: "inativos",
    prioridade: "media",
    segmento: "varejo",
    razao_social: "Malharia Exemplo Ltda",
    nome_fantasia: "Malharia Exemplo",
    nome_contato: "Maria Souza",
    valor_historico: 10000,
    qtd_compras: 3,
    meses_sem_comprar: 8,
    dias_sem_contato: 20,
    ultimo_resultado: "sem_resposta",
    ultimo_resumo: null,
    tarefa_titulo: null,
    dias_atraso_tarefa: null,
    dias_atraso_retorno: null,
    pontos: 10,
    ...extra,
  };
}

const lote = (n: number, f: (i: number) => Partial<Candidato> = () => ({})) =>
  Array.from({ length: n }, (_, i) => cand(f(i)));

const item = (ref: string, extra: Record<string, unknown> = {}) => ({
  ref,
  acao: "Retomar proposta",
  canal: "ligacao",
  motivo: "Pediu retorno.",
  ...extra,
});

// ---------------------------------------------------------------------------------------------
// Payload enviado ao provedor
// ---------------------------------------------------------------------------------------------

Deno.test("o payload não contém nome, telefone, e-mail, CNPJ nem UUID", () => {
  const candidatos = [
    cand({
      ultimo_resumo:
        "Falei com Maria Souza da Malharia Exemplo, ligar no (11) 99999-8888, maria@malharia.com, CNPJ 12.345.678/0001-95.",
      tarefa_titulo: "Ligar para Maria Souza",
    }),
    cand({ razao_social: "Tecidos Alfa SA", nome_fantasia: "Alfa", nome_contato: "João", ultimo_resumo: "João pediu tabela" }),
  ];
  const msg = montarMensagemUsuario(candidatos);

  for (const c of candidatos) {
    assertFalse(msg.includes(c.card_id), "card_id vazou");
    assertFalse(msg.includes(c.cliente_id), "cliente_id vazou");
  }
  for (const proibido of ["Maria", "Souza", "Malharia", "Tecidos", "Alfa", "João", "99999", "maria@", "12.345.678", "0001-95"]) {
    assertFalse(msg.toLowerCase().includes(proibido.toLowerCase()), `vazou: ${proibido}`);
  }
  assertFalse(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(msg), "há um UUID no payload");
  assertFalse(/"(cidade|razao_social|nome_fantasia|nome_contato|card_id|cliente_id)"/.test(msg));
});

Deno.test("o payload usa refs C1..Cn, omite nulos e limita o relato", () => {
  const candidatos = lote(3, (i) => ({
    ultimo_resumo: i === 0 ? "a".repeat(300) : null,
    tarefa_titulo: null,
    segmento: i === 1 ? null : "varejo",
    valor_historico: i === 2 ? "25000.50" : 10000,
  }));
  const lista = JSON.parse(montarMensagemUsuario(candidatos));
  assertEquals(lista.map((l: { ref: string }) => l.ref), ["C1", "C2", "C3"]);
  assertEquals(lista[0].ultimo_relato.length, 200);
  assertFalse("segmento" in lista[1]);
  assertFalse("tarefa" in lista[0]);
  assertEquals(lista[2].valor_historico, 25000.5);
  assertEquals(lista[0].compras, 3);
  assertEquals(lista[0].meses_sem_comprar, 8);
});

Deno.test("o corte do relato acontece depois de ocultar o nome", () => {
  // O nome começa antes do caractere 200; cortar primeiro deixaria um pedaço dele no payload.
  const relato = "x".repeat(190) + " Maria Souza pediu retorno";
  const lista = JSON.parse(montarMensagemUsuario([cand({ ultimo_resumo: relato })]));
  assertFalse(/mari/i.test(lista[0].ultimo_relato), lista[0].ultimo_relato);
});

Deno.test("schema estrito: tudo em required e canal restrito", () => {
  const item = SCHEMA_SUGESTOES.properties.itens.items;
  assertEquals([...item.required].sort(), Object.keys(item.properties).sort());
  assertEquals(item.additionalProperties, false);
  assertEquals([...item.properties.canal.enum], ["ligacao", "whatsapp", "email", "visita"]);
});

// ---------------------------------------------------------------------------------------------
// Validação da resposta
// ---------------------------------------------------------------------------------------------

Deno.test("ref inventada e ref repetida são descartadas", () => {
  const c = lote(3);
  const r = validarSugestoes({ itens: [item("C9"), item("C2"), item("C2", { acao: "outra" }), item("C1")] }, c);
  assertEquals(r?.map((i) => i.card_id), [c[1].card_id, c[0].card_id]);
  assertEquals(r?.[0].acao, "Retomar proposta");
});

Deno.test("sem nenhum item válido é inválido (null)", () => {
  const c = lote(2);
  assertEquals(validarSugestoes({ itens: [] }, c), null);
  assertEquals(validarSugestoes({ itens: [item("C7")] }, c), null);
  assertEquals(validarSugestoes({ itens: [item("C1", { acao: "  " })] }, c), null);
  assertEquals(validarSugestoes({ itens: [item("C1", { motivo: "" })] }, c), null);
  assertEquals(validarSugestoes({}, c), null);
  assertEquals(validarSugestoes(null, c), null);
  assertEquals(validarSugestoes({ itens: "x" }, c), null);
});

Deno.test("textos longos são cortados e canal inválido vira ligação", () => {
  const c = lote(1);
  const r = validarSugestoes({ itens: [item("C1", { acao: "a".repeat(100), motivo: "m".repeat(300), canal: "pombo" })] }, c);
  assertEquals(r?.[0].acao.length, 60);
  assertEquals(r?.[0].motivo.length, 160);
  assertEquals(r?.[0].canal, "ligacao");
});

Deno.test("itens de outro formato dentro da lista são ignorados", () => {
  const c = lote(2);
  const r = validarSugestoes({ itens: [null, "texto", 5, { ref: 1 }, item("C2", { acao: 3 }), item("C1")] }, c);
  assertEquals(r?.length, 1);
  assertEquals(r?.[0].card_id, c[0].card_id);
});

Deno.test("texto com marcador de dado pessoal cai no texto das regras", () => {
  const c = [cand({ tarefa_titulo: "Enviar tabela", dias_atraso_tarefa: 2 })];
  const r = validarSugestoes({ itens: [item("C1", { motivo: "Falar com [NOME_1] hoje" })] }, c);
  assertEquals(r?.[0].acao, "Enviar tabela");
  assertEquals(r?.[0].motivo, "Tarefa vencida há 2 dias.");
  assertFalse(/\[NOME_/.test(JSON.stringify(r)));
});

// ---------------------------------------------------------------------------------------------
// Consolidação
// ---------------------------------------------------------------------------------------------

Deno.test("vencido omitido pela IA volta ao topo", () => {
  const c = lote(4, (i) => (i === 3 ? { dias_atraso_tarefa: 1, tarefa_titulo: "Ligar" } : {}));
  const ia = validarSugestoes({ itens: [item("C1"), item("C2")] }, c)!;
  const r = consolidar(c, ia);
  assertEquals(r[0].card_id, c[3].card_id);
  assertEquals(r[0].acao, "Ligar");
  assertEquals(r[0].motivo, "Tarefa vencida há 1 dia.");
  assertEquals(r.slice(1, 3).map((i) => i.card_id), [c[0].card_id, c[1].card_id]);
});

Deno.test("vencidos mantêm a ordem da IA; os omitidos vêm depois deles", () => {
  const c = lote(5, (i) => (i >= 2 ? { dias_atraso_retorno: i } : {}));
  // IA pôs C5 antes de C3 e esqueceu C4.
  const ia = validarSugestoes({ itens: [item("C1"), item("C5"), item("C3")] }, c)!;
  const r = consolidar(c, ia);
  assertEquals(r.slice(0, 3).map((i) => i.card_id), [c[4].card_id, c[2].card_id, c[3].card_id]);
});

Deno.test("completa até 10 com os próximos por pontos, usando o texto das regras", () => {
  const c = lote(15, (i) => ({ pontos: 100 - i }));
  const ia = validarSugestoes({ itens: [item("C4"), item("C2")] }, c)!;
  const r = consolidar(c, ia);
  assertEquals(r.length, 10);
  assertEquals(r.slice(0, 2).map((i) => i.card_id), [c[3].card_id, c[1].card_id]);
  // Complemento na ordem dos candidatos, pulando os já usados.
  assertEquals(r.slice(2).map((i) => i.card_id), [0, 2, 4, 5, 6, 7, 8, 9].map((i) => c[i].card_id));
  assertEquals(r[2].acao, "Tentar reativação");
  assertEquals(new Set(r.map((i) => i.card_id)).size, 10);
});

Deno.test("sem IA, tudo vem das regras na ordem dos candidatos", () => {
  const c = lote(12);
  const r = consolidar(c, null);
  assertEquals(r.length, 10);
  assertEquals(r.map((i) => i.card_id), c.slice(0, 10).map((x) => x.card_id));
  assert(r.every((i) => i.canal === "ligacao"));
});

Deno.test("menos de 10 candidatos: devolve todos, sem repetir", () => {
  const c = lote(3);
  assertEquals(consolidar(c, validarSugestoes({ itens: [item("C2")] }, c)!).length, 3);
  assertEquals(consolidar([], null), []);
});

Deno.test("mais de 10 vencidos: corta em 10", () => {
  const c = lote(13, () => ({ dias_atraso_tarefa: 0, tarefa_titulo: "Ligar" }));
  const r = consolidar(c, null);
  assertEquals(r.length, 10);
  assert(r.every((i) => i.motivo === "Tarefa vence hoje."));
});

// ---------------------------------------------------------------------------------------------
// Texto das regras
// ---------------------------------------------------------------------------------------------

Deno.test("regras: tarefa vencida ou de hoje", () => {
  assertEquals(textoRegras(cand({ tarefa_titulo: "Enviar tabela", dias_atraso_tarefa: 0 })), {
    acao: "Enviar tabela",
    motivo: "Tarefa vence hoje.",
  });
  assertEquals(textoRegras(cand({ tarefa_titulo: "Enviar tabela", dias_atraso_tarefa: 3 })).motivo, "Tarefa vencida há 3 dias.");
  assertEquals(textoRegras(cand({ tarefa_titulo: "Enviar tabela", dias_atraso_tarefa: 1 })).motivo, "Tarefa vencida há 1 dia.");
  // Tarefa futura não conta.
  assertEquals(textoRegras(cand({ tarefa_titulo: "x", dias_atraso_tarefa: -2 })).acao, "Tentar reativação");
});

Deno.test("regras: retorno vencido ou de hoje", () => {
  assertEquals(textoRegras(cand({ dias_atraso_retorno: 0 })), {
    acao: "Fazer o retorno combinado",
    motivo: "Retorno marcado para hoje.",
  });
  assertEquals(textoRegras(cand({ dias_atraso_retorno: 2 })).motivo, "Retorno atrasado há 2 dias.");
});

Deno.test("regras: a tarefa vence o retorno", () => {
  const r = textoRegras(cand({ tarefa_titulo: "Ligar", dias_atraso_tarefa: 0, dias_atraso_retorno: 5 }));
  assertEquals(r.acao, "Ligar");
});

Deno.test("regras: interessado ou agendar retorno", () => {
  assertEquals(textoRegras(cand({ ultimo_resultado: "interessado", dias_sem_contato: 4 })), {
    acao: "Retomar conversa",
    motivo: "Demonstrou interesse no último contato, há 4 dias.",
  });
  assertEquals(textoRegras(cand({ ultimo_resultado: "agendar_retorno", dias_sem_contato: null })).motivo,
    "Demonstrou interesse no último contato.");
});

Deno.test("regras: valor histórico, omitindo a parte sem dado", () => {
  const completo = textoRegras(cand({ valor_historico: 12500, meses_sem_comprar: 8 }));
  assertEquals(completo.acao, "Tentar reativação");
  assertStringIncludes(completo.motivo, "R$ 12.500");
  assertStringIncludes(completo.motivo, "está há 8 meses sem comprar.");
  assertFalse(completo.motivo.includes("\u00a0"));

  assertEquals(textoRegras(cand({ valor_historico: 500, meses_sem_comprar: 1 })).motivo, "Já comprou R$ 500 e está há 1 mês sem comprar.");
  assertEquals(textoRegras(cand({ valor_historico: "9000.00", meses_sem_comprar: null })).motivo, "Já comprou R$ 9.000.");
});

Deno.test("regras: demais casos", () => {
  assertEquals(textoRegras(cand({ valor_historico: 0 })), { acao: "Fazer contato", motivo: "Sem contato recente." });
  assertEquals(textoRegras(cand({ valor_historico: null })).acao, "Fazer contato");
});

Deno.test("vencido: tarefa ou retorno de hoje em diante", () => {
  assertEquals(vencido(cand({ dias_atraso_tarefa: 0 })), true);
  assertEquals(vencido(cand({ dias_atraso_retorno: 4 })), true);
  assertEquals(vencido(cand({ dias_atraso_tarefa: -1, dias_atraso_retorno: -3 })), false);
  assertEquals(vencido(cand()), false);
});

Deno.test("mensagem ao provedor: segmento e tarefa passam pela máscara e têm tamanho limitado", () => {
  const msg = montarMensagemUsuario([
    cand({
      segmento: "Cliente do João, fone (11) 98888-7777",
      tarefa_titulo: "Ligar para maria@exemplo.com " + "x".repeat(500),
      nome_contato: "João Pereira",
    }),
  ]);
  assertFalse(msg.includes("João"));
  assertFalse(msg.includes("98888"));
  assertFalse(msg.includes("maria@"));
  const item = JSON.parse(msg)[0];
  assert(item.tarefa.length <= 120);
  assert(item.segmento.length <= 60);
});

Deno.test("mensagem ao provedor: partes da razão social (Malharia, Exemplo) também são ocultadas", () => {
  const msg = montarMensagemUsuario([
    cand({
      razao_social: "Malharia Exemplo Ltda",
      nome_fantasia: null,
      ultimo_resumo: "Falei com o pessoal da Malharia, o Exemplo vai responder. Ltda não importa.",
    }),
  ]);
  assertFalse(msg.includes("Malharia"));
  assertFalse(msg.includes("Exemplo"));
  // Palavra genérica fica no texto: ocultá-la só estraga a frase.
  assertStringIncludes(msg, "Ltda");
});
