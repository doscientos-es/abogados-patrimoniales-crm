import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  validateCourtInput,
  type CourtInput,
  type CourtOption,
} from "@/features/configuracion/application/judicial-courts";
import { getSupabaseBrowserClient, type JudicialCourtRow } from "@/shared/infrastructure/supabase";

import { JUSTIZIA_SNAPSHOT } from "./justizia-courts-snapshot";

const courtFromRow = (row: JudicialCourtRow): CourtOption => ({
  id: row.id,
  codigo: row.official_code,
  nombre: row.name,
  nombreAnterior: row.previous_name,
  territorio: row.territory,
  partido: row.judicial_district,
  activo: row.active,
  origen: row.source,
});

const queryKey = (firmId: string | undefined) => ["crm", "judicial-courts", firmId];

/** Catálogo completo del despacho (activos y de baja); los selectores filtran después. */
export function useJuzgados(firmId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: queryKey(firmId),
    enabled: Boolean(firmId) && enabled,
    queryFn: async (): Promise<CourtOption[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const { data, error } = await client
        .from("crm_judicial_courts")
        .select("*")
        .eq("firm_id", firmId)
        .order("territory")
        .order("judicial_district")
        .order("name");
      if (error) throw error;
      return data.map(courtFromRow);
    },
  });
}

const duplicateCode = "Ya existe un órgano con ese código oficial en este despacho.";

export function useGuardarJuzgado(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string | null; valores: CourtInput }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const problem = validateCourtInput(input.valores);
      if (problem) throw new Error(problem);
      const values = {
        official_code: input.valores.codigo.trim() || null,
        name: input.valores.nombre.trim(),
        previous_name: input.valores.nombreAnterior.trim(),
        territory: input.valores.territorio.trim(),
        judicial_district: input.valores.partido.trim(),
      };
      const { error } = input.id
        ? await client
            .from("crm_judicial_courts")
            .update(values)
            .eq("id", input.id)
            .eq("firm_id", firmId)
        : await client
            .from("crm_judicial_courts")
            .insert({ ...values, firm_id: firmId, source: "manual" });
      if (error?.code === "23505") throw new Error(duplicateCode);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(firmId) }),
  });
}

/** Baja lógica: deja de ofrecerse en altas nuevas pero se conserva en los expedientes que ya lo usan. */
export function useCambiarEstadoJuzgado(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; activo: boolean }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { error } = await client
        .from("crm_judicial_courts")
        .update({ active: input.activo })
        .eq("id", input.id)
        .eq("firm_id", firmId);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(firmId) }),
  });
}

/** Carga el snapshot versionado de Justizia. Es idempotente y no reactiva bajas ni pisa ediciones. */
export function useImportarJuzgadosOficiales(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data, error } = await client.rpc("crm_import_judicial_courts", {
        target_firm_id: firmId,
        courts: JUSTIZIA_SNAPSHOT.courts.map(
          ({ code, name, previousName, territory, district }) => ({
            code,
            name,
            previousName,
            territory,
            district,
          }),
        ),
      });
      if (error) throw error;
      return { cambiados: data, total: JUSTIZIA_SNAPSHOT.courts.length };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKey(firmId) }),
  });
}

export const JUSTIZIA_SOURCE = {
  url: JUSTIZIA_SNAPSHOT.sourceUrl,
  fetchedOn: JUSTIZIA_SNAPSHOT.fetchedOn,
  counts: JUSTIZIA_SNAPSHOT.counts,
};
