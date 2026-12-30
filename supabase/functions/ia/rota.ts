// Rotas da Edge Function "ia": validação, cotas e orquestração. Não conhece o Supabase (só a interface Repositorio),
// por isso é testável sem rede nem banco.
// A IA sugere, a pessoa decide: nunca move card, salva contato, cria tarefa ou envia mensagem.

import { type ConfigIA, LIMITES, ordemModelos } from "./config.ts";
import { hojeSP, inicioDoDiaSP, somarDias } from "./datas.ts";
import { chamarGroq } from "./groq.ts";
import { nomeEPartes, ocultar } from "./privacidade.ts";
import * as relato from "./relato.ts";
import * as sugestoes from "./sugestoes.ts";
import type { Repositorio, SugestoesGravadas } from "./uso.ts";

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
const MINUTO_MS = 60 * 1000;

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

    // Valida o corpo da rota antes de tocar no banco.
    let entradaRelato: relato.EntradaRelato | null = null;
    let atualizar = false;
    if (acao === "organizar_relato") {
      const v = relato.validarEntradaRelato(corpo);
      if (!v.ok) return erro("entrada_invalida");
      entradaRelato = v.entrada;
    } else if (acao === "sugestoes") {
      const a = (corpo as { atualizar?: unknown }).atualizar;
      if (a !== undefined && typeof a !== "boolean") return erro("entrada_invalida");
      atualizar = a === true;
    } else {
      return erro("entrada_invalida");
    }

    if (!(await repo.usuarioAtivo())) return erro("acesso_negado");
    if (!(await repo.iaHabilitada())) return erro("ia_desligada");

    return entradaRelato !== null
      ? await organizarRelato(entradaRelato, repo, opcoes)
      : await sugerir(atualizar, repo, opcoes);
  } catch (e) {
    // Nunca registrar corpo, relato ou resposta do provedor: só o nome do erro e a ação.
    console.error("ia: erro inesperado", acao, e instanceof Error ? e.name : "desconhecido");
    return erro("ia_indisponivel");
  }
}

// ---------------------------------------------------------------------------------------------
// F2: organizar relato
// ---------------------------------------------------------------------------------------------

async function organizarRelato(
  entrada: relato.EntradaRelato,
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

  const modelos = await modelosComCota("relato", config, repo, desde);
  if (modelos.length === 0) return erro("ia_indisponivel");

  const { razao_social, nome_fantasia, nome_contato } = card.cliente;
  const { texto, mapa } = ocultar(entrada.relato, [
    ...nomeEPartes(razao_social, true),
    ...nomeEPartes(nome_fantasia, true),
    ...nomeEPartes(nome_contato),
    ...nomeEPartes(entrada.nome_contato),
  ]);
  const hoje = hojeSP(agora);

  const resultado = await chamarGroq({
    baseUrl: config.baseUrl,
    apiKey: config.groqApiKey,
    modelos,
    mensagens: [
      { role: "system", content: relato.PROMPT_SISTEMA },
      { role: "user", content: relato.montarMensagemUsuario(hoje, texto) },
    ],
    schemaNome: "relato",
    schema: relato.SCHEMA_RELATO,
    maxTokens: LIMITES.maxTokensRelato,
    validar: (dados) => relato.validarRelato(dados, mapa, hoje),
    fetchFn,
  });

  await registrarUso(repo, "organizar_relato", resultado.tentativas);

  if (!resultado.ok) return erro("ia_indisponivel");
  return Response.json(resultado.dados);
}

// ---------------------------------------------------------------------------------------------
// F1: sugestões do dia
// ---------------------------------------------------------------------------------------------

/**
 * Cache do dia, cotas e IA com queda para regras. Falha ou cota esgotada da IA NÃO é erro:
 * responde 200 com origem "regras". Só falhas do banco viram ia_indisponivel (o front usa a RPC direto).
 */
async function sugerir(
  atualizar: boolean,
  repo: Repositorio,
  { config, fetchFn, agora = new Date() }: Opcoes,
): Promise<Response> {
  const dia = hojeSP(agora);
  const inicioDia = inicioDoDiaSP(dia);

  const cache = await repo.lerSugestoesDoDia(dia);
  // Resultado de regras não fica para sempre: depois de 1 hora tenta a IA de novo.
  const cacheValido = cache !== null &&
    (cache.origem === "ia" || agora.getTime() - new Date(cache.created_at).getTime() < LIMITES.cacheRegrasMinutos * MINUTO_MS);
  if (cache !== null && cacheValido && !atualizar) return await responderDoCache(cache, repo, inicioDia);

  // Gerações bem-sucedidas limitam as atualizações; o teto de tentativas (com falhas) impede que um usuário
  // gaste a cota compartilhada do modelo clicando em "Atualizar" enquanto o provedor falha.
  const geracoes = await repo.contarUsoUsuario("sugestoes", inicioDia, true);
  const tentativasHoje = await repo.contarUsoUsuario("sugestoes", inicioDia);
  const podeUsarIA = geracoes < LIMITES.sugestoesGeracoesPorDia + LIMITES.sugestoesAtualizacoesPorDia &&
    tentativasHoje < LIMITES.sugestoesTentativasPorDia;
  if (cache !== null && atualizar && !podeUsarIA) return await responderDoCache(cache, repo, inicioDia);

  const excluir = await repo.clientesSugeridosAOutros(dia);
  const candidatos = await repo.buscarCandidatos(LIMITES.candidatos, excluir);
  if (candidatos.length === 0) return Response.json({ origem: "regras", gerado_em: agora.toISOString(), itens: [] });

  let origem: "ia" | "regras" = "regras";
  let modelo: string | null = null;
  let doIa: sugestoes.ItemSugestao[] | null = null;

  if (podeUsarIA && config.groqApiKey !== null) {
    const modelos = await modelosComCota("sugestoes", config, repo, new Date(agora.getTime() - DIA_MS));
    if (modelos.length > 0) {
      const resultado = await chamarGroq({
        baseUrl: config.baseUrl,
        apiKey: config.groqApiKey,
        modelos,
        mensagens: [
          { role: "system", content: sugestoes.PROMPT_SISTEMA },
          { role: "user", content: sugestoes.montarMensagemUsuario(candidatos) },
        ],
        schemaNome: "sugestoes",
        schema: sugestoes.SCHEMA_SUGESTOES,
        maxTokens: LIMITES.maxTokensSugestoes,
        validar: (dados) => sugestoes.validarSugestoes(dados, candidatos),
        fetchFn,
      });
      await registrarUso(repo, "sugestoes", resultado.tentativas);
      if (resultado.ok) {
        origem = "ia";
        modelo = resultado.modelo;
        doIa = resultado.dados;
      }
    }
  }

  const itens = sugestoes.consolidar(candidatos, doIa);
  try {
    await repo.salvarSugestoes(dia, { origem, modelo, itens }, agora);
  } catch (e) {
    // Sem cache a resposta continua valida; só a próxima abertura recalcula.
    console.error("ia: falha ao gravar sugestoes", e instanceof Error ? e.name : "desconhecido");
  }
  try {
    await repo.purgarAntigos(
      somarDias(dia, -LIMITES.retencaoSugestoesDias),
      new Date(agora.getTime() - LIMITES.retencaoUsoDias * DIA_MS),
    );
  } catch (e) {
    // Limpeza é oportunista: falhar não afeta a resposta.
    console.error("ia: falha ao purgar dados antigos", e instanceof Error ? e.name : "desconhecido");
  }
  // Candidatos já excluem quem foi contatado hoje, então nada aqui está "feito".
  return Response.json(montarResposta(origem, agora.toISOString(), itens, new Set()));
}

async function responderDoCache(cache: SugestoesGravadas, repo: Repositorio, inicioDia: Date): Promise<Response> {
  // `feito` é calculado a cada leitura, a partir dos contatos de hoje.
  const contatados = await repo.clientesContatadosDesde(cache.itens.map((i) => i.cliente_id), inicioDia);
  return Response.json(montarResposta(cache.origem, cache.created_at, cache.itens, contatados));
}

/** A resposta nunca leva nome nem telefone, nem cliente_id: a tela já tem os cards carregados. */
function montarResposta(
  origem: "ia" | "regras",
  geradoEm: string,
  itens: sugestoes.ItemSugestao[],
  contatados: Set<string>,
) {
  return {
    origem,
    gerado_em: geradoEm,
    itens: itens.map((i) => ({
      card_id: i.card_id,
      acao: i.acao,
      canal: i.canal,
      motivo: i.motivo,
      feito: contatados.has(i.cliente_id),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------------------------

/** Modelos na ordem da função, sem os que já esgotaram a cota diária (todos os usuários somados). */
async function modelosComCota(
  funcao: "sugestoes" | "relato",
  config: ConfigIA,
  repo: Repositorio,
  desde: Date,
): Promise<string[]> {
  const candidatos = ordemModelos(config, funcao);
  const usos = await Promise.all(candidatos.map((m) => repo.contarUsoModelo(m, desde)));
  return candidatos.filter((_, i) => usos[i] < LIMITES.porModelo24h);
}

async function registrarUso(
  repo: Repositorio,
  funcao: "sugestoes" | "organizar_relato",
  tentativas: Parameters<Repositorio["registrarUso"]>[1],
): Promise<void> {
  try {
    await repo.registrarUso(funcao, tentativas);
  } catch (e) {
    // Falha ao registrar consumo não pode derrubar uma resposta que já existe.
    console.error("ia: falha ao registrar uso", e instanceof Error ? e.name : "desconhecido");
  }
}
