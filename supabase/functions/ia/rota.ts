// Rotas da Edge Function "ia": validação, cotas e orquestração. Não conhece o Supabase (só a interface Repositorio),
// por isso é testável sem rede nem banco.
// A IA sugere, a pessoa decide: nunca move card, salva contato, cria tarefa ou envia mensagem.

import { type ConfigIA, LIMITES, ordemModelos } from "./config.ts";
import { hojeSP } from "./datas.ts";
import { chamarGroq } from "./groq.ts";
import { nomeEPartes, ocultar } from "./privacidade.ts";
import {
  montarMensagemUsuario,
  PROMPT_SISTEMA,
  SCHEMA_RELATO,
  validarEntradaRelato,
  validarRelato,
} from "./relato.ts";
import type { Repositorio } from "./uso.ts";

const MENSAGENS = {
  entrada_invalida: "Pedido inválido. Confira os dados enviados (o relato deve ter de 10 a 2000 caracteres).",
  acesso_negado: "Seu usuário não tem acesso ao assistente de IA.",
  card_nao_encontrado: "Card não encontrado.",
  limite_usuario: "Você atingiu o limite de uso da IA nas últimas 24 horas. Tente novamente mais tarde.",
  ia_desligada: "O assistente de IA está desligado.",
  ia_indisponivel: "A IA está indisponível no momento. Preencha o contato manualmente.",
} as const;

type Codigo = keyof typeof MENSAGENS;

const STATUS: Record<Codigo, number> = {
  entrada_invalida: 400,
  acesso_negado: 403,
  card_nao_encontrado: 404,
  limite_usuario: 429,
  ia_desligada: 503,
  ia_indisponivel: 503,
};

export function erro(codigo: Codigo): Response {
  return Response.json({ codigo, mensagem: MENSAGENS[codigo] }, { status: STATUS[codigo] });
}

export interface Opcoes {
  config: ConfigIA;
  fetchFn?: typeof fetch;
  agora?: Date;
}

const DIA_MS = 24 * 60 * 60 * 1000;

/** Trata um pedido já autenticado. */
export async function tratar(req: Request, repo: Repositorio, opcoes: Opcoes): Promise<Response> {
  let acao = "desconhecida";
  try {
    if (req.method !== "POST") return erro("entrada_invalida");

    let corpo: unknown;
    try {
      corpo = await req.json();
    } catch {
      return erro("entrada_invalida");
    }
    acao = typeof (corpo as { acao?: unknown })?.acao === "string" ? (corpo as { acao: string }).acao : "desconhecida";
    if (acao !== "organizar_relato") return erro("entrada_invalida");

    const entrada = validarEntradaRelato(corpo);
    if (!entrada.ok) return erro("entrada_invalida");

    if (!(await repo.usuarioAtivo())) return erro("acesso_negado");
    if (!(await repo.iaHabilitada())) return erro("ia_desligada");

    return await organizarRelato(entrada.entrada, repo, opcoes);
  } catch (e) {
    // Nunca registrar corpo, relato ou resposta do provedor: só o nome do erro e a ação.
    console.error("ia: erro inesperado", acao, e instanceof Error ? e.name : "desconhecido");
    return erro("ia_indisponivel");
  }
}

async function organizarRelato(
  entrada: { card_id: string; relato: string; nome_contato: string | null },
  repo: Repositorio,
  { config, fetchFn, agora = new Date() }: Opcoes,
): Promise<Response> {
  const card = await repo.buscarCard(entrada.card_id);
  if (card === null) return erro("card_nao_encontrado");

  const desde = new Date(agora.getTime() - DIA_MS);
  if ((await repo.contarUsoUsuario("organizar_relato", desde)) >= LIMITES.relatoPorUsuario24h) {
    return erro("limite_usuario");
  }
  if (config.groqApiKey === null) return erro("ia_indisponivel");

  // Pula o modelo cuja cota diária (todos os usuários somados) acabou.
  const candidatos = ordemModelos(config, "relato");
  const usos = await Promise.all(candidatos.map((m) => repo.contarUsoModelo(m, desde)));
  const modelos = candidatos.filter((_, i) => usos[i] < LIMITES.porModelo24h);
  if (modelos.length === 0) return erro("ia_indisponivel");

  const { razao_social, nome_fantasia, nome_contato } = card.cliente;
  const { texto, mapa } = ocultar(entrada.relato, [
    razao_social,
    nome_fantasia,
    ...nomeEPartes(nome_contato),
    ...nomeEPartes(entrada.nome_contato),
  ]);
  const hoje = hojeSP(agora);

  const resultado = await chamarGroq({
    baseUrl: config.baseUrl,
    apiKey: config.groqApiKey,
    modelos,
    mensagens: [
      { role: "system", content: PROMPT_SISTEMA },
      { role: "user", content: montarMensagemUsuario(hoje, texto) },
    ],
    schemaNome: "relato",
    schema: SCHEMA_RELATO,
    maxTokens: LIMITES.maxTokensRelato,
    validar: (dados) => validarRelato(dados, mapa, hoje),
    fetchFn,
  });

  try {
    await repo.registrarUso("organizar_relato", resultado.tentativas);
  } catch (e) {
    // Falha ao registrar consumo não pode derrubar uma resposta que já existe.
    console.error("ia: falha ao registrar uso", e instanceof Error ? e.name : "desconhecido");
  }

  if (!resultado.ok) return erro("ia_indisponivel");
  return Response.json(resultado.dados);
}

