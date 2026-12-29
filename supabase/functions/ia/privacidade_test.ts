import { assert, assertEquals, assertFalse, assertStringIncludes } from "@std/assert";
import { cortar, nomeEPartes, ocultar, restaurar, temMarcadorDesconhecido } from "./privacidade.ts";

Deno.test("CNPJ com e sem máscara", () => {
  const r = ocultar("CNPJ 12.345.678/0001-95 e 12345678000195", []);
  assertFalse(/\d{8}/.test(r.texto));
  assertStringIncludes(r.texto, "[DOC_1]");
  assertStringIncludes(r.texto, "[DOC_2]");
});

Deno.test("CPF com e sem máscara", () => {
  const r = ocultar("CPF 123.456.789-09 ou 12345678909", []);
  assertFalse(/\d{6}/.test(r.texto));
  assertEquals(Object.keys(r.mapa).length, 2);
});

Deno.test("CNPJ não é confundido com telefone", () => {
  const r = ocultar("12.345.678/0001-95", []);
  assertEquals(r.texto, "[DOC_1]");
});

Deno.test("telefone com e sem DDD, fixo e celular", () => {
  const entradas = [
    "(11) 99999-8888",
    "11 99999-8888",
    "+55 11 99999-8888",
    "99999-8888",
    "3333-4444",
    "(11) 3333-4444",
    "11999998888",
  ];
  for (const e of entradas) {
    const r = ocultar(`ligar para ${e} amanhã`, []);
    assertFalse(/\d{4}/.test(r.texto), `não ocultou: ${e} -> ${r.texto}`);
    assertEquals(restaurar(r.texto, r.mapa), `ligar para ${e} amanhã`);
  }
});

Deno.test("e-mail", () => {
  const r = ocultar("escreva para joao.silva+vendas@empresa.com.br hoje", []);
  assertEquals(r.texto, "escreva para [EMAIL_1] hoje");
});

Deno.test("nome com acento, sem diferenciar caixa nem acento", () => {
  const r = ocultar("Falei com JOSÉ da Conceição e com jose.", ["José da Conceição", "Jose"]);
  assertFalse(/jos[eé]/i.test(r.texto), r.texto);
  assertFalse(/concei/i.test(r.texto), r.texto);
});

Deno.test("nome mais longo é trocado antes do mais curto", () => {
  const r = ocultar("Malharia Exemplo Ltda pediu tabela. Malharia Exemplo ligou.", [
    "Malharia Exemplo",
    "Malharia Exemplo Ltda",
  ]);
  assertFalse(/malharia/i.test(r.texto), r.texto);
});

Deno.test("nome só casa palavra inteira", () => {
  const r = ocultar("Ana conversou sobre banana e Mariana", ["Ana"]);
  assertStringIncludes(r.texto, "banana");
  assertStringIncludes(r.texto, "Mariana");
  assertEquals(r.texto.startsWith("[NOME_1]"), true);
});

Deno.test("ignora nomes com menos de 3 letras e nulos", () => {
  const r = ocultar("Di falou com Zé", ["Di", "Zé", null, "  "]);
  assertEquals(r.texto, "Di falou com Zé");
  assertEquals(r.mapa, {});
});

Deno.test("nome parecido com o tipo de marcador não corrompe marcadores", () => {
  const r = ocultar("mande para a@b.com ou ligue 3333-4444", ["EMAIL", "TEL"]);
  assertStringIncludes(r.texto, "[EMAIL_1]");
  assertStringIncludes(r.texto, "[TEL_1]");
});

Deno.test("preserva valores em reais, datas e horas", () => {
  const texto = "Pediu R$ 12.500,00 até 05/01/2027 às 14h e 14:30; R$ 12345678";
  const r = ocultar(texto, []);
  assertEquals(r.texto, texto);
  assertEquals(r.mapa, {});
});

Deno.test("restaurar(ocultar(x)) devolve x", () => {
  const x =
    "Maria Souza (maria@loja.com, 11 98888-7777, CNPJ 12.345.678/0001-95) pediu tabela para 05/01/2027 por R$ 1.000,00. maria ligou depois.";
  const r = ocultar(x, ["Maria Souza", "Maria"]);
  assertFalse(r.texto.includes("maria@loja.com"));
  assertFalse(r.texto.includes("98888"));
  assertEquals(restaurar(r.texto, r.mapa), x);
});

Deno.test("mesmo texto reaproveita o marcador", () => {
  const r = ocultar("a@b.com e a@b.com", []);
  assertEquals(r.texto, "[EMAIL_1] e [EMAIL_1]");
});

Deno.test("marcador desconhecido é detectado e não é restaurado", () => {
  const r = ocultar("ligar para a@b.com", []);
  assert(!temMarcadorDesconhecido("responder [EMAIL_1]", r.mapa));
  assert(temMarcadorDesconhecido("responder [EMAIL_9]", r.mapa));
  assert(temMarcadorDesconhecido("falar com [NOME_1]", r.mapa));
  assertEquals(restaurar("[EMAIL_9]", r.mapa), "[EMAIL_9]");
});

Deno.test("nomeEPartes separa primeiro nome e sobrenome", () => {
  assertEquals(nomeEPartes("Maria da Silva"), ["Maria da Silva", "Maria", "Silva"]);
  assertEquals(nomeEPartes(null), []);
  assertEquals(nomeEPartes("  "), []);
});

Deno.test("cortar não deixa um marcador pela metade no fim", () => {
  assertEquals(cortar("Falei com [NOME_1]", 14), "Falei com");
  assertEquals(cortar("Falei com [NOME_1]", 18), "Falei com [NOME_1]");
  assertEquals(cortar("  Oi  ", 10), "Oi");
});

Deno.test("nomeEPartes de empresa dispensa palavras genéricas", () => {
  assertEquals(nomeEPartes("Malharia Exemplo Ltda", true), ["Malharia Exemplo Ltda", "Malharia", "Exemplo"]);
  assertEquals(nomeEPartes("Maria da Silva"), ["Maria da Silva", "Maria", "Silva"]);
});

Deno.test("telefone com espaços em volta do hífen", () => {
  const r = ocultar("Ligue 3333 - 4444 ou (11) 98888 - 7777", []);
  assertFalse(/\d{4}/.test(r.texto));
});
