// Instancias judiciales de un expediente y selección de juzgados. Funciones puras.

export type InstanciaJudicial = {
  id: string;
  expedienteId: string;
  juzgadoId: string | null;
  fase: string;
  referenciaProcedimiento: string;
  nig: string;
  vigente: boolean;
  creadaEn: string;
};

export type GuardarInstanciaInput = {
  expedienteId: string;
  instanciaId: string | null;
  juzgadoId: string | null;
  fase: string;
  referenciaProcedimiento: string;
  nig: string;
  hacerVigente: boolean;
};

/** Fases ofrecidas por el formulario (pendiente de confirmar con Igor); el campo admite texto libre. */
export const JUDICIAL_PHASES = [
  "Primera instancia",
  "Apelación",
  "Casación",
  "Ejecución",
  "Recurso extraordinario",
] as const;

/** Solo los expedientes judiciales muestran y editan instancias; las instancias nunca se borran al cambiar. */
export const showsJudicialBlock = (naturaleza: "Judicial" | "Extrajudicial") =>
  naturaleza === "Judicial";

/** La vigente primero y, después, de más reciente a más antigua. */
export const sortInstances = (list: readonly InstanciaJudicial[]) =>
  [...list].sort(
    (a, b) =>
      Number(b.vigente) - Number(a.vigente) ||
      b.creadaEn.localeCompare(a.creadaEn) ||
      a.id.localeCompare(b.id),
  );

export const currentInstance = (list: readonly InstanciaJudicial[]) =>
  list.find((instance) => instance.vigente);
