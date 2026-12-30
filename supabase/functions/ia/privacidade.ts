// Remove dados pessoais antes de enviar texto ao provedor de IA e os restaura na resposta.
// Função pura. Marcadores: [EMAIL_1], [DOC_1], [TEL_1], [NOME_1].
//
// Limite conhecido: nomes de terceiros escritos no relato e não cadastrados podem passar.

export type MapaMarcadores = Record<string, string>;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// CNPJ antes de CPF: o mais longo primeiro. Com ou sem máscara.
const CNPJ = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g;
const CPF = /(?<!\d)\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?!\d)/g;
// DDI e DDD opcionais, 9º dígito opcional, 4 + 4 dígitos.
const TELEFONE = /(?<![\d])(?:\+?55[\s.-]?)?(?:\(?\d{2}\)?[\s.-]?)?(?:9[\s.-]{0,3})?\d{4}[\s.-]{0,3}\d{4}(?!\d)/g;
const MARCADOR = /\[(EMAIL|DOC|TEL|NOME)_\d+\]/g;

class Marcadores {
  mapa: MapaMarcadores = {};
  private porOriginal = new Map<string, string>();
  private contagem: Record<string, number> = {};

  /** Mesmo texto original reaproveita o marcador, para a IA ver que é a mesma coisa. */
  criar(tipo: string, original: string): string {
    const chave = `${tipo}\u0000${original}`;
    const existente = this.porOriginal.get(chave);
    if (existente) return existente;
    this.contagem[tipo] = (this.contagem[tipo] ?? 0) + 1;
    const marcador = `[${tipo}_${this.contagem[tipo]}]`;
    this.mapa[marcador] = original;
    this.porOriginal.set(chave, marcador);
    return marcador;
  }
}

function substituir(texto: string, regex: RegExp, tipo: string, m: Marcadores, ignorar?: (antes: string) => boolean): string {
  return texto.replace(regex, (achado: string, ...resto: unknown[]) => {
    const posicao = resto[resto.length - 2] as number;
    if (ignorar && ignorar(texto.slice(0, posicao))) return achado;
    return m.criar(tipo, achado);
  });
}

/** Uma letra sem acento e em minúscula, sempre com o mesmo tamanho do texto original. */
function semAcento(c: string): string {
  const base = c.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  return base.length === 1 ? base : c.toLowerCase();
}

function normalizar(texto: string): string {
  return Array.from(texto, semAcento).join("");
}

function ehPalavra(c: string | undefined): boolean {
  return c !== undefined && /[\p{L}\p{N}_]/u.test(c);
}

function ocultarNome(texto: string, nome: string, m: Marcadores): string {
  const alvo = normalizar(nome.trim());
  if (alvo.length === 0) return texto;
  // Trabalha em pontos de código para manter o índice do texto normalizado igual ao do original.
  const original = Array.from(texto);
  const norm = original.map(semAcento).join("");
  const normCps = Array.from(norm);
  const alvoCps = Array.from(alvo);
  const trocas: { ini: number; fim: number }[] = [];
  for (let i = 0; i + alvoCps.length <= normCps.length; i++) {
    let bate = true;
    for (let j = 0; j < alvoCps.length; j++) {
      if (normCps[i + j] !== alvoCps[j]) {
        bate = false;
        break;
      }
    }
    if (!bate) continue;
    if (ehPalavra(normCps[i - 1]) || ehPalavra(normCps[i + alvoCps.length])) continue;
    trocas.push({ ini: i, fim: i + alvoCps.length });
    i += alvoCps.length - 1;
  }
  for (let k = trocas.length - 1; k >= 0; k--) {
    const { ini, fim } = trocas[k];
    const trecho = original.slice(ini, fim).join("");
    original.splice(ini, fim - ini, m.criar("NOME", trecho));
  }
  return original.join("");
}

function letras(nome: string): number {
  return (nome.match(/\p{L}/gu) ?? []).length;
}

/**
 * Troca e-mail, CNPJ/CPF, telefone e nomes conhecidos por marcadores numerados.
 * Ordem: e-mail, documento, telefone, nomes (assim um CNPJ não é confundido com telefone).
 * Não oculta valores em reais, datas ou horas.
 */
export function ocultar(texto: string, nomes: (string | null)[]): { texto: string; mapa: MapaMarcadores } {
  const m = new Marcadores();
  let t = texto;
  t = substituir(t, EMAIL, "EMAIL", m);
  t = substituir(t, CNPJ, "DOC", m);
  t = substituir(t, CPF, "DOC", m);
  // Número colado em "R$" é valor, não telefone.
  t = substituir(t, TELEFONE, "TEL", m, (antes) => /R\$\s*$/.test(antes));

  const unicos = new Map<string, string>();
  for (const n of nomes) {
    const limpo = n?.trim();
    if (!limpo || letras(limpo) < 3) continue;
    unicos.set(normalizar(limpo), limpo);
  }
  const ordenados = [...unicos.values()].sort((a, b) => b.length - a.length);
  for (const nome of ordenados) t = ocultarNome(t, nome, m);

  return { texto: t, mapa: m.mapa };
}

/** Devolve os textos originais no lugar dos marcadores conhecidos; desconhecidos ficam como estão. */
export function restaurar(texto: string, mapa: MapaMarcadores): string {
  return texto.replace(MARCADOR, (marcador) => mapa[marcador] ?? marcador);
}

/** True se o texto traz um marcador que não existe no mapa (a IA inventou): descartar o campo. */
export function temMarcadorDesconhecido(texto: string, mapa: MapaMarcadores): boolean {
  return (texto.match(MARCADOR) ?? []).some((marcador) => !(marcador in mapa));
}

/** Corta em `max` sem deixar um marcador pela metade ("[NOM") no fim, que não seria restaurado. */
export function cortar(texto: string, max: number): string {
  return texto.trim().slice(0, max).replace(/\[[A-Z]*(?:_\d*)?$/, "").trim();
}

// Palavras comuns em razão social: ocultá-las estragaria o texto sem proteger ninguém.
const GENERICAS_EMPRESA = new Set([
  "ltda", "eireli", "epp", "sociedade", "empresa", "comercio", "industria", "servicos", "distribuidora",
  "confeccoes", "grupo", "cia", "companhia", "brasil", "textil", "representacoes",
]);

/**
 * "Maria da Silva" -> ["Maria da Silva", "Maria", "Silva"]: a pessoa costuma ser citada só pelo primeiro nome.
 * Com `empresa`, as partes também vão (o vendedor escreve "Malharia" ou "Exemplo"), menos palavras genéricas.
 */
export function nomeEPartes(nome: string | null | undefined, empresa = false): string[] {
  const limpo = nome?.trim();
  if (!limpo) return [];
  const partes = limpo.split(/\s+/).filter((p) => letras(p) >= 3)
    .filter((p) => !empresa || !GENERICAS_EMPRESA.has(normalizar(p)));
  return [limpo, ...partes];
}
