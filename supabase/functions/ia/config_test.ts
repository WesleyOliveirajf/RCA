import { assertEquals } from "@std/assert";
import { carregarConfig, ordemModelos } from "./config.ts";

const env = (m: Record<string, string>) => (n: string) => m[n];

Deno.test("padrões sem variáveis", () => {
  const c = carregarConfig(env({}));
  assertEquals(c.groqApiKey, null);
  assertEquals(c.baseUrl, "https://api.groq.com/openai/v1");
  assertEquals(c.modeloSugestoes, "openai/gpt-oss-120b");
  assertEquals(c.modeloRelato, "openai/gpt-oss-20b");
});

Deno.test("variáveis sobrescrevem; espaços e barra final são tirados; vazio vira padrão", () => {
  const c = carregarConfig(env({
    GROQ_API_KEY: "  gsk_x  ",
    IA_BASE_URL: "https://outro.exemplo/v1///",
    IA_MODELO_SUGESTOES: "   ",
    IA_MODELO_RELATO: "modelo-b",
  }));
  assertEquals(c.groqApiKey, "gsk_x");
  assertEquals(c.baseUrl, "https://outro.exemplo/v1");
  assertEquals(c.modeloSugestoes, "openai/gpt-oss-120b");
  assertEquals(c.modeloRelato, "modelo-b");
});

Deno.test("cada função começa pelo seu modelo e recorre ao outro", () => {
  const c = carregarConfig(env({}));
  assertEquals(ordemModelos(c, "sugestoes"), ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]);
  assertEquals(ordemModelos(c, "relato"), ["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);
});

Deno.test("modelos iguais não geram segunda tentativa duplicada", () => {
  const c = carregarConfig(env({ IA_MODELO_SUGESTOES: "m", IA_MODELO_RELATO: "m" }));
  assertEquals(ordemModelos(c, "sugestoes"), ["m"]);
});
