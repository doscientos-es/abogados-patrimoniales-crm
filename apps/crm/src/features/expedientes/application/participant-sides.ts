import type { ParticipantSide } from "@/shared/infrastructure/supabase";

// Bandos del árbol de intervinientes y matriz de tipos clasificados.
// La clave (`key`) es estable y se guarda en `role_key`; la etiqueta solo se muestra.
// La matriz está pendiente del visto bueno de Igor: cambiarla aquí no toca las etiquetas guardadas.

export type { ParticipantSide };

export const PARTICIPANT_SIDES: readonly ParticipantSide[] = [
  "ours",
  "opposing",
  "interested",
  "general",
];

export const SIDE_LABELS: Record<ParticipantSide, string> = {
  ours: "Nuestra parte",
  opposing: "Parte contraria",
  interested: "Otros interesados",
  general: "Generales",
};

/** Ramas cuyos tipos cuelgan de una parte (el resto son listas planas). */
export const PARTY_SIDES: readonly ParticipantSide[] = ["ours", "opposing"];

export type RoleKind = "party" | "professional" | "plain";

export type RoleDefinition = {
  key: string;
  label: string;
  sides: readonly ParticipantSide[];
  kind: RoleKind;
};

const both = ["ours", "opposing"] as const;
const define = (
  kind: RoleKind,
  sides: readonly ParticipantSide[],
  entries: ReadonlyArray<readonly [string, string]>,
): RoleDefinition[] => entries.map(([key, label]) => ({ key, label, sides, kind }));

export const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  ...define(
    "party",
    ["ours"],
    [
      ["cliente", "Cliente"],
      ["colitigante", "Colitigante"],
      ["representante", "Representante"],
    ],
  ),
  ...define("party", ["opposing"], [["contrario", "Contrario"]]),
  ...define("professional", both, [
    ["letrado", "Letrado"],
    ["procurador", "Procurador"],
    ["perito_parte", "Perito de parte"],
    ["familiar", "Familiar"],
    ["persona_contacto", "Persona de contacto"],
  ]),
  ...define(
    "plain",
    ["interested"],
    [
      ["heredero", "Heredero"],
      ["legatario", "Legatario"],
      ["conyuge_viudo", "Cónyuge viudo"],
      ["usufructuario", "Usufructuario"],
      ["comunero", "Comunero"],
      ["acreedor", "Acreedor"],
      ["deudor", "Deudor"],
      ["arrendador", "Arrendador"],
      ["arrendatario", "Arrendatario"],
      ["propietario", "Propietario"],
      ["comprador", "Comprador"],
      ["vendedor", "Vendedor"],
      ["otro_rol", "Otro rol"],
    ],
  ),
  ...define(
    "plain",
    ["general"],
    [
      ["notario", "Notario"],
      ["contador_partidor", "Contador-partidor"],
      ["albacea", "Albacea"],
      ["comisario", "Comisario"],
      ["administrador", "Administrador"],
      ["perito_judicial", "Perito judicial"],
      ["proveedor", "Proveedor"],
      ["profesional", "Profesional"],
    ],
  ),
];

/** Tipo del despacho que se vincula a un miembro real; no está clasificado por clave. */
export const RESPONSABLE_LABEL = "Responsable";

export const roleByKey = (key: string | null | undefined) =>
  ROLE_DEFINITIONS.find((role) => role.key === key);

/** Tipos ofrecidos en altas nuevas según rama y si cuelgan de una parte. */
export function roleOptionsFor(side: ParticipantSide, hangsFromParty: boolean): RoleDefinition[] {
  return ROLE_DEFINITIONS.filter(
    (role) =>
      role.sides.includes(side) &&
      (!PARTY_SIDES.includes(side) || (role.kind === "professional") === hangsFromParty),
  );
}

export const roleRequiresParty = (key: string | null | undefined) =>
  roleByKey(key)?.kind === "professional";
