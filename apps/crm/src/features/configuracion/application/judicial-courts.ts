// Catálogo de juzgados del despacho: tipos y búsqueda. Funciones puras.

export type CourtOption = {
  id: string;
  codigo: string | null;
  nombre: string;
  nombreAnterior: string;
  territorio: string;
  partido: string;
  activo: boolean;
  origen: "justizia" | "manual";
};

export type CourtInput = {
  codigo: string;
  nombre: string;
  nombreAnterior: string;
  territorio: string;
  partido: string;
};

/** Territorios del snapshot oficial; las altas manuales pueden usar cualquier otro (p. ej. fuera de Euskadi). */
export const OFFICIAL_TERRITORIES = ["Álava", "Bizkaia", "Gipuzkoa"] as const;

/** Sin tildes, mayúsculas ni signos de ordinal («Nº» y «No» coinciden). */
export const normalizeSearch = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Busca por denominación vigente, denominación anterior o código exacto. No hay coincidencias
 * aproximadas silenciosas: cada palabra escrita debe aparecer entera en el nombre o el partido.
 */
export function searchCourts(
  courts: readonly CourtOption[],
  query: string,
  options: { territory?: string; keepIds?: readonly string[]; includeInactive?: boolean } = {},
): CourtOption[] {
  const terms = normalizeSearch(query).split(" ").filter(Boolean);
  const exactCode = query.trim();
  return courts.filter((court) => {
    if (!court.activo && !options.includeInactive && !options.keepIds?.includes(court.id))
      return false;
    if (options.territory && court.territorio !== options.territory) return false;
    if (!terms.length) return true;
    if (court.codigo !== null && court.codigo === exactCode) return true;
    const haystack = normalizeSearch(`${court.nombre} ${court.nombreAnterior} ${court.partido}`);
    return terms.every((term) => haystack.includes(term));
  });
}

/** Etiqueta de un órgano ya usado: conserva el nombre aunque esté dado de baja. */
export const courtLabel = (court: CourtOption | undefined) =>
  court ? `${court.nombre}${court.activo ? "" : " (de baja)"}` : "Órgano pendiente";

/** Valida un alta manual. El código oficial es opcional y, si se indica, solo lleva dígitos. */
export function validateCourtInput(input: CourtInput): string | null {
  if (!input.nombre.trim()) return "Indica la denominación del órgano.";
  if (input.codigo.trim() && !/^\d+$/.test(input.codigo.trim()))
    return "El código oficial solo puede llevar dígitos.";
  return null;
}
