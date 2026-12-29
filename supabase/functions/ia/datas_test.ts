import { assertEquals, assertFalse } from "@std/assert";
import {
  calendario,
  dataValida,
  diaDaSemana,
  hojeSP,
  inicioDoDiaSP,
  normalizarHora,
  resolverRetorno,
  somarDias,
} from "./datas.ts";

Deno.test("virada de ano", () => {
  assertEquals(somarDias("2026-12-31", 1), "2027-01-01");
  assertEquals(somarDias("2027-01-01", -1), "2026-12-31");
  assertEquals(somarDias("2026-12-29", 7), "2027-01-05");
});

Deno.test("29 de fevereiro", () => {
  assertEquals(dataValida("2028-02-29"), true);
  assertEquals(dataValida("2027-02-29"), false);
  assertEquals(somarDias("2028-02-28", 1), "2028-02-29");
  assertEquals(somarDias("2027-02-28", 1), "2027-03-01");
});

Deno.test("23h em São Paulo já é o dia seguinte em UTC", () => {
  const agora = new Date("2027-01-01T02:00:00Z"); // 23h de 31/12 em SP
  assertEquals(agora.toISOString().slice(0, 10), "2027-01-01");
  assertEquals(hojeSP(agora), "2026-12-31");
});

Deno.test("meio-dia em UTC é o mesmo dia em SP", () => {
  assertEquals(hojeSP(new Date("2027-01-05T15:00:00Z")), "2027-01-05");
});

Deno.test("dia da semana e calendário", () => {
  assertEquals(diaDaSemana("2027-01-05"), "terça-feira");
  const linhas = calendario("2027-01-05", 3).split("\n");
  assertEquals(linhas, [
    "2027-01-05 = terça-feira",
    "2027-01-06 = quarta-feira",
    "2027-01-07 = quinta-feira",
  ]);
  assertEquals(calendario("2027-01-05", 14).split("\n").length, 14);
});

Deno.test("retorno com data válida", () => {
  assertEquals(resolverRetorno({ retorno_data: "2027-01-05" }, "2026-12-29"), "2027-01-05");
  assertEquals(resolverRetorno({ retorno_data: "2026-12-29" }, "2026-12-29"), "2026-12-29");
});

Deno.test("data passada cai para retorno_em_dias, ou null", () => {
  assertEquals(resolverRetorno({ retorno_data: "2026-12-01", retorno_em_dias: 7 }, "2026-12-29"), "2027-01-05");
  assertEquals(resolverRetorno({ retorno_data: "2026-12-01" }, "2026-12-29"), null);
});

Deno.test("data inexistente", () => {
  assertEquals(resolverRetorno({ retorno_data: "2027-02-30" }, "2026-12-29"), null);
  assertEquals(resolverRetorno({ retorno_data: "05/01/2027" }, "2026-12-29"), null);
  assertEquals(resolverRetorno({ retorno_data: 20270105 }, "2026-12-29"), null);
});

Deno.test("acima de 400 dias é rejeitado", () => {
  const hoje = "2026-12-29";
  assertEquals(resolverRetorno({ retorno_data: somarDias(hoje, 400) }, hoje), somarDias(hoje, 400));
  assertEquals(resolverRetorno({ retorno_data: somarDias(hoje, 401) }, hoje), null);
  assertEquals(resolverRetorno({ retorno_em_dias: 400 }, hoje), somarDias(hoje, 400));
  assertEquals(resolverRetorno({ retorno_em_dias: 401 }, hoje), null);
});

Deno.test("retorno_em_dias inválido", () => {
  const hoje = "2026-12-29";
  assertEquals(resolverRetorno({ retorno_em_dias: -1 }, hoje), null);
  assertEquals(resolverRetorno({ retorno_em_dias: 1.5 }, hoje), null);
  assertEquals(resolverRetorno({ retorno_em_dias: "7" }, hoje), null);
  assertEquals(resolverRetorno({ retorno_em_dias: 0 }, hoje), hoje);
  assertEquals(resolverRetorno({}, hoje), null);
});

Deno.test("normalizarHora", () => {
  assertEquals(normalizarHora("14:00"), "14:00");
  assertEquals(normalizarHora("9:05"), "09:05");
  assertEquals(normalizarHora("24:00"), null);
  assertEquals(normalizarHora("14h"), null);
  assertEquals(normalizarHora(null), null);
  assertFalse(normalizarHora("12:60") !== null);
});

Deno.test("início do dia em São Paulo", () => {
  assertEquals(inicioDoDiaSP("2026-12-29").toISOString(), "2026-12-29T03:00:00.000Z");
  // 23h de SP em 31/12 ainda pertence ao dia 31 (que começou às 03:00Z do próprio dia 31).
  const agora = new Date("2027-01-01T02:00:00Z");
  assertEquals(inicioDoDiaSP(hojeSP(agora)).toISOString(), "2026-12-31T03:00:00.000Z");
});
