import { describe, expect, it } from "vitest";

import { JUSTIZIA_SNAPSHOT } from "../infrastructure/justizia-courts-snapshot";
import { courtLabel, searchCourts, validateCourtInput, type CourtOption } from "./judicial-courts";

const court = (over: Partial<CourtOption> & { id: string }): CourtOption => ({
  codigo: null,
  nombre: "",
  nombreAnterior: "",
  territorio: "Bizkaia",
  partido: "Bilbao",
  activo: true,
  origen: "justizia",
  ...over,
});

const civil1 = court({
  id: "c1",
  codigo: "4802042001",
  nombre: "Sección Civil del Tribunal de Instancia de Bilbao. Plaza nº 1",
  nombreAnterior: "Juzgado de Primera Instancia Nº 1 de Bilbao",
});
const civil2 = court({
  id: "c2",
  codigo: "4802042002",
  nombre: "Sección Civil del Tribunal de Instancia de Bilbao. Plaza nº 2",
  nombreAnterior: "Juzgado de Primera Instancia Nº 2 de Bilbao",
});
const closed = court({ id: "c3", nombre: "Órgano antiguo", activo: false, origen: "manual" });
const catalog = [civil1, civil2, closed];

describe("searchCourts", () => {
  it("encuentra la plaza por la denominación anterior, sin tildes ni mayúsculas", () => {
    expect(searchCourts(catalog, "juzgado primera instancia nº 2 bilbao").map((c) => c.id)).toEqual(
      ["c2"],
    );
    expect(searchCourts(catalog, "SECCION CIVIL").map((c) => c.id)).toEqual(["c1", "c2"]);
  });
  it("busca por código exacto y no por fragmentos del código", () => {
    expect(searchCourts(catalog, "4802042001").map((c) => c.id)).toEqual(["c1"]);
    expect(searchCourts(catalog, "480204200")).toEqual([]);
  });
  it("no ofrece bajas salvo que el expediente ya las use", () => {
    expect(searchCourts(catalog, "antiguo")).toEqual([]);
    expect(searchCourts(catalog, "antiguo", { keepIds: ["c3"] }).map((c) => c.id)).toEqual(["c3"]);
    expect(searchCourts(catalog, "antiguo", { includeInactive: true })).toHaveLength(1);
  });
  it("filtra por territorio", () => {
    expect(searchCourts(catalog, "", { territory: "Álava" })).toEqual([]);
  });
  it("conserva la etiqueta de un órgano dado de baja", () => {
    expect(courtLabel(closed)).toBe("Órgano antiguo (de baja)");
    expect(courtLabel(undefined)).toBe("Órgano pendiente");
  });
});

describe("validateCourtInput", () => {
  const valid = {
    codigo: "",
    nombre: "Audiencia Provincial de Madrid",
    nombreAnterior: "",
    territorio: "Madrid",
    partido: "",
  };
  it("admite altas manuales sin código oficial", () => {
    expect(validateCourtInput(valid)).toBeNull();
  });
  it("exige denominación y código solo numérico", () => {
    expect(validateCourtInput({ ...valid, nombre: " " })).toMatch(/denominación/);
    expect(validateCourtInput({ ...valid, codigo: "48A" })).toMatch(/dígitos/);
  });
});

describe("snapshot de Justizia", () => {
  const { courts, counts } = JUSTIZIA_SNAPSHOT;
  it("guarda los códigos como texto, sin recortar y sin repetidos", () => {
    expect(courts.every((c) => /^\d+$/.test(c.code))).toBe(true);
    expect(new Set(courts.map((c) => c.code)).size).toBe(courts.length);
    expect(courts.some((c) => c.code === "105942001")).toBe(true);
    expect(courts.some((c) => c.code === "4802050001" && c.code.length === 10)).toBe(true);
  });
  it("recoge los tres territorios con su recuento", () => {
    expect(courts.length).toBe(counts["Álava"] + counts["Bizkaia"] + counts["Gipuzkoa"]);
    expect(counts["Álava"]).toBeGreaterThan(0);
    expect(courts.every((c) => c.name && c.previousName && c.district)).toBe(true);
  });
  it("incluye tanto cambios de nombre como de código y nombre", () => {
    expect(new Set(courts.map((c) => c.change))).toEqual(new Set(["name", "code_and_name"]));
  });
});
