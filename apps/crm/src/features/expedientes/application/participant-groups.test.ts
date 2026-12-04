import { describe, expect, it } from "vitest";

import {
  PARTICIPANT_TYPES,
  participantRoleOptions,
  participantTypeFromRole,
  possibleDuplicates,
  reorderParticipants,
} from "./participant-groups";
import { ROLE_DEFINITIONS, roleOptionsFor, roleRequiresParty } from "./participant-sides";
import {
  buildParticipantTree,
  compareParticipants,
  findPrincipalRow,
  isLegacyDeceased,
  movability,
  partyOptions,
  removalImpact,
  sharedCandidates,
  type TreeInput,
} from "./participant-tree";

describe("participant types", () => {
  it("permite archivar tipos por defecto y añadir roles propios sin duplicados", () => {
    const roles = participantRoleOptions([
      { name: "Letrado", archived: true },
      { name: "Mediador", archived: false },
      { name: "cliente", archived: false },
    ]);
    expect(roles).not.toContain("Letrado");
    expect(roles).toContain("Mediador");
    expect(roles.filter((role) => role.toLowerCase() === "cliente")).toHaveLength(1);
  });
  it("offers exactly the Infolex intervention types", () => {
    expect(PARTICIPANT_TYPES).toEqual([
      "Cliente",
      "Contrario",
      "Letrado",
      "Procurador",
      "Responsable",
      "Tercero",
      "Colaborador",
      "Colitigante",
      "Notario",
      "Perito",
      "Profesional",
      "Proveedor",
      "Empleado",
      "Arrendatario",
    ]);
  });
  it("keeps legacy roles readable", () => {
    expect(participantTypeFromRole("Contrario · Demandado principal")).toEqual({
      tipo: "Contrario",
      detalle: "Demandado principal",
    });
    expect(participantTypeFromRole("Heredero").tipo).toBe("Cliente");
    expect(participantTypeFromRole("Abogado contrario").tipo).toBe("Letrado");
    expect(participantTypeFromRole("Perito").tipo).toBe("Perito");
    expect(participantTypeFromRole("Vecino").tipo).toBe("Tercero");
  });
});

describe("manual order", () => {
  const rows = [
    { id: "a", orden: 0, creadoEn: "2026-01-01" },
    { id: "b", orden: 0, creadoEn: "2026-01-02" },
    { id: "c", orden: 0, creadoEn: "2026-01-03" },
  ];
  it("moves a row up and renumbers", () => {
    expect(reorderParticipants(rows, "c", "up")).toEqual([
      { id: "a", orden: 10 },
      { id: "c", orden: 20 },
      { id: "b", orden: 30 },
    ]);
  });
  it("does nothing at the edges", () => {
    expect(reorderParticipants(rows, "a", "up")).toEqual([]);
    expect(reorderParticipants(rows, "c", "down")).toEqual([]);
  });
});

type TestRow = TreeInput & { contactoId: string | null; rol: string; claveTipo?: string | null };
const node = (id: string, over: Partial<TestRow> = {}): TestRow => ({
  id,
  orden: 0,
  creadoEn: `2026-01-0${id.length}`,
  contactoId: null,
  rol: "",
  ...over,
});

describe("participant tree by side", () => {
  const principal = node("p", { esPrincipal: true, lado: "ours", rol: "Cliente" });
  const rivalA = node("ra", { lado: "opposing", orden: 10 });
  const rivalB = node("rb", { lado: "opposing", orden: 20 });
  const lawyer = node("l1", {
    lado: "opposing",
    claveTipo: "letrado",
    parteRepresentadaId: "ra",
    contactoId: "c-lawyer",
  });
  const shared = node("l2", {
    lado: "opposing",
    claveTipo: "letrado",
    parteRepresentadaId: "rb",
    remitidoAId: "l1",
    contactoId: "c-lawyer",
  });
  const rows = [shared, rivalB, lawyer, rivalA, principal];

  it("agrupa por rama con el principal primero y cuenta cada vínculo una vez", () => {
    const tree = buildParticipantTree(rows, "p");
    expect(tree.branches.map((b) => b.side)).toEqual(["ours", "opposing", "interested", "general"]);
    expect(tree.branches[0]?.roots.map((r) => r.row.id)).toEqual(["p"]);
    expect(tree.branches[1]?.roots.map((r) => r.row.id)).toEqual(["ra", "rb"]);
    expect(tree.branches[1]?.roots.map((r) => r.children.map((c) => c.row.id))).toEqual([
      ["l1"],
      ["l2"],
    ]);
    expect(tree.total).toBe(5);
    expect(tree.pending).toEqual([]);
  });

  it("ordena con desempate orden → creadoEn → id", () => {
    const a = node("b", { orden: 5, creadoEn: "2026-01-01" });
    const b = node("a", { orden: 5, creadoEn: "2026-01-01" });
    const c = node("z", { orden: 5, creadoEn: "2025-12-31" });
    expect([a, b, c].sort(compareParticipants).map((r) => r.id)).toEqual(["z", "a", "b"]);
  });

  it("deja los vínculos anteriores en «pendientes» y no los suma al contador", () => {
    const legacyPrincipal = node("lp", {
      contactoId: "client",
      rol: "Cliente · contacto principal",
    });
    const legacy = node("x", { rol: "Heredero" });
    const legacyContact = node("xc", { titularId: "x", rol: "Contacto interno" });
    const responsable = node("r", { miembroId: "m1", rol: "Responsable" });
    const all = [legacyPrincipal, legacy, legacyContact, responsable];
    const found = findPrincipalRow(all, "client");
    expect(found?.id).toBe("lp");
    const tree = buildParticipantTree(all, found?.id ?? null);
    expect(tree.branches[0]?.roots.map((r) => r.row.id)).toEqual(["lp"]);
    expect(tree.branches[3]?.roots.map((r) => r.row.id)).toEqual(["r"]);
    expect(tree.pending.map((r) => r.row.id)).toEqual(["x"]);
    expect(tree.pending[0]?.children[0]?.kind).toBe("contact");
    expect(tree.total).toBe(2);
    expect(tree.pendingTotal).toBe(2);
  });

  it("un padre desaparecido no oculta al hijo", () => {
    const tree = buildParticipantTree(
      [node("o", { lado: "ours", parteRepresentadaId: "gone" })],
      null,
    );
    expect(tree.branches[0]?.roots.map((r) => r.row.id)).toEqual(["o"]);
  });

  it("muestra flechas solo con un movimiento válido", () => {
    expect(movability(1, 0)).toEqual({ up: false, down: false });
    expect(movability(3, 0)).toEqual({ up: false, down: true });
    expect(movability(3, 1)).toEqual({ up: true, down: true });
    expect(movability(3, 2)).toEqual({ up: true, down: false });
  });

  it("ofrece como padre solo raíces de ramas con partes y no la propia fila", () => {
    const tree = buildParticipantTree(rows, "p");
    expect(partyOptions(tree, "opposing", "ra").map((r) => r.id)).toEqual(["rb"]);
    expect(partyOptions(tree, "general")).toEqual([]);
  });

  it("ofrece remisiones del mismo tipo bajo otra parte y no encadena remisiones", () => {
    const tree = buildParticipantTree(rows, "p");
    expect(sharedCandidates(tree, "letrado", "rb").map((r) => r.id)).toEqual(["l1"]);
    expect(sharedCandidates(tree, "letrado", "ra")).toEqual([]);
    expect(sharedCandidates(tree, "procurador", "rb")).toEqual([]);
  });

  it("calcula el impacto de retirar una parte con hijos y remisiones", () => {
    const third = node("rc", { lado: "opposing", orden: 30 });
    const all = [...rows, third];
    const tree = buildParticipantTree(all, "p");
    const impact = removalImpact(all, tree, rivalA);
    expect(impact.children.map((r) => r.id)).toEqual(["l1"]);
    expect(impact.linked.map((r) => r.id)).toEqual(["l2"]);
    // rb ya tiene una remisión al profesional que se movería: no es destino válido.
    expect(impact.destinations.map((r) => r.id)).toEqual(["rc"]);
    expect(removalImpact(all, tree, third).destinations.map((r) => r.id)).toEqual(["ra", "rb"]);
  });

  it("detecta el vínculo heredado «Causante»", () => {
    expect(isLegacyDeceased(node("d", { rol: "Causante" }))).toBe(true);
    expect(isLegacyDeceased(node("d", { rol: "Causante", lado: "general" }))).toBe(false);
    expect(isLegacyDeceased(node("d", { rol: "Heredero" }))).toBe(false);
  });
});

describe("participant type matrix", () => {
  it("separa partes y profesionales según cuelguen o no de una parte", () => {
    expect(roleOptionsFor("ours", false).map((r) => r.key)).toEqual([
      "cliente",
      "colitigante",
      "representante",
    ]);
    expect(roleOptionsFor("opposing", false).map((r) => r.key)).toEqual(["contrario"]);
    expect(roleOptionsFor("opposing", true).map((r) => r.key)).toEqual([
      "letrado",
      "procurador",
      "perito_parte",
      "familiar",
      "persona_contacto",
    ]);
    expect(roleOptionsFor("interested", false)).toHaveLength(13);
    expect(roleOptionsFor("general", false)).toHaveLength(8);
  });
  it("no ofrece «Letrado contrario» ni «Procurador contrario»", () => {
    const labels = ROLE_DEFINITIONS.map((r) => r.label);
    expect(labels).not.toContain("Letrado contrario");
    expect(labels).not.toContain("Procurador contrario");
    expect(roleRequiresParty("letrado")).toBe(true);
    expect(roleRequiresParty("heredero")).toBe(false);
  });
});

describe("duplicates", () => {
  const contacts = [{ id: "1", nif: "12345678-Z", email: "Ana@x.es" }];
  it("matches by normalised id or email", () => {
    expect(possibleDuplicates(contacts, "12345678z", "")).toHaveLength(1);
    expect(possibleDuplicates(contacts, "", " ana@x.es ")).toHaveLength(1);
    expect(possibleDuplicates(contacts, "", "")).toHaveLength(0);
  });
});
