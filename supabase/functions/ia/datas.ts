// Datas em America/Sao_Paulo. Modelos erram conta de calendário, então o código decide a data.
// Datas viajam como texto ISO "AAAA-MM-DD".

const FUSO = "America/Sao_Paulo";
const DIAS_SEMANA = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
] as const;

export const RETORNO_MAX_DIAS = 400;

function paraUTC(iso: string): Date {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d));
}

function deUTC(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Data real do calendário (rejeita 2027-02-30 e formatos fora de AAAA-MM-DD). */
export function dataValida(iso: unknown): iso is string {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  return deUTC(paraUTC(iso)) === iso;
}

/** Hoje em São Paulo. Às 23h de SP já é o dia seguinte em UTC; aqui vale o dia de SP. */
export function hojeSP(agora: Date = new Date()): string {
  // "en-CA" formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: FUSO,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(agora);
}

export function somarDias(iso: string, n: number): string {
  const d = paraUTC(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return deUTC(d);
}

export function diaDaSemana(iso: string): string {
  return DIAS_SEMANA[paraUTC(iso).getUTCDay()];
}

/** Linhas como "2027-01-05 = terça-feira", começando em `iso`. */
export function calendario(iso: string, dias: number): string {
  const linhas: string[] = [];
  for (let i = 0; i < dias; i++) {
    const d = somarDias(iso, i);
    linhas.push(`${d} = ${diaDaSemana(d)}`);
  }
  return linhas.join("\n");
}

export interface RetornoBruto {
  retorno_data?: unknown;
  retorno_em_dias?: unknown;
}

/**
 * Usa `retorno_data` se for data real entre hoje e hoje + 400;
 * senão `retorno_em_dias` (inteiro de 0 a 400); senão null.
 */
export function resolverRetorno(r: RetornoBruto, hoje: string = hojeSP()): string | null {
  if (dataValida(r.retorno_data)) {
    const limite = somarDias(hoje, RETORNO_MAX_DIAS);
    // Comparação lexicográfica vale para AAAA-MM-DD.
    if (r.retorno_data >= hoje && r.retorno_data <= limite) return r.retorno_data;
  }
  const dias = r.retorno_em_dias;
  if (typeof dias === "number" && Number.isInteger(dias) && dias >= 0 && dias <= RETORNO_MAX_DIAS) {
    return somarDias(hoje, dias);
  }
  return null;
}

/** "HH:MM" válido (00:00 a 23:59) ou null. */
export function normalizarHora(h: unknown): string | null {
  if (typeof h !== "string") return null;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(h.trim());
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/**
 * Instante em que o dia `iso` começa em São Paulo. O Brasil não adota horário de verão desde 2019,
 * então o fuso é fixo em -03:00; se isso mudar, ajustar aqui.
 */
export function inicioDoDiaSP(iso: string): Date {
  return new Date(`${iso}T00:00:00-03:00`);
}
