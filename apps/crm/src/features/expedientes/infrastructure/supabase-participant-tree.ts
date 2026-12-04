import { useMutation, useQueryClient } from "@tanstack/react-query";

import type {
  GuardarCausanteInput,
  GuardarIntervinienteInput,
  QuitarIntervinienteInput,
} from "@/features/expedientes/application/case-types";
import { getSupabaseBrowserClient } from "@/shared/infrastructure/supabase";

import { expedienteFromRow } from "./supabase-expedientes";

// Escrituras del árbol de intervinientes: cada operación es un RPC atómico que bloquea el
// expediente y mezcla los metadatos en base de datos, sin sobrescribirlos con copias del navegador.

function useCaseRpc<TInput extends { expedienteId: string }, TResult>(
  firmId: string | undefined,
  run: (
    client: NonNullable<ReturnType<typeof getSupabaseBrowserClient>>,
    input: TInput,
  ) => Promise<TResult>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: TInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      return run(client, input);
    },
    onSettled: (_data, _error, input) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["expedientes", firmId, input.expedienteId] }),
        queryClient.invalidateQueries({ queryKey: ["expedientes", firmId] }),
      ]).then(() => undefined),
  });
}

export function useGuardarIntervinienteArbol(firmId: string | undefined) {
  return useCaseRpc(firmId, async (client, input: GuardarIntervinienteInput) => {
    const { data, error } = await client.rpc("crm_save_case_participant", {
      target_case_id: input.expedienteId,
      target_participant_id: input.participanteId,
      new_side: input.lado,
      new_role_key: input.claveTipo,
      new_role: input.rol,
      new_contact_id: input.contactoId,
      new_member_id: input.miembroId,
      new_name: input.nombre,
      new_ref: input.ref,
      new_description: input.descripcion,
      new_parent_id: input.padreId,
      attach_to_principal: input.colgarDelPrincipal,
      new_shared_with_id: input.remitidoAId,
      principal_name: input.nombrePrincipal,
    });
    if (error) throw error;
    return data;
  });
}

export function useMoverIntervinienteArbol(firmId: string | undefined) {
  return useCaseRpc(
    firmId,
    async (
      client,
      input: { expedienteId: string; participanteId: string; direccion: "up" | "down" },
    ) => {
      const { error } = await client.rpc("crm_move_case_participant", {
        target_participant_id: input.participanteId,
        direction: input.direccion,
      });
      if (error) throw error;
    },
  );
}

export function useQuitarIntervinienteArbol(firmId: string | undefined) {
  return useCaseRpc(firmId, async (client, input: QuitarIntervinienteInput) => {
    const { error } = await client.rpc("crm_remove_case_participant", {
      target_participant_id: input.participanteId,
      children_strategy: input.estrategiaHijos,
      destination_parent_id: input.destinoPadreId,
      retire_linked: input.retirarRemitidos,
    });
    if (error?.code === "23503")
      throw new Error("Esta intervención tiene vínculos remitidos. Confirma su retirada.");
    if (error) throw error;
  });
}

/** Crea (o reutiliza) el vínculo del contacto principal para colgarle contactos internos. */
export function useAsegurarPrincipalExpediente(firmId: string | undefined) {
  return useCaseRpc(
    firmId,
    async (client, input: { expedienteId: string; nombrePrincipal: string }) => {
      const { data, error } = await client.rpc("crm_ensure_case_principal", {
        target_case_id: input.expedienteId,
        principal_name: input.nombrePrincipal,
      });
      if (error) throw error;
      return data;
    },
  );
}

export function useGuardarCausante(firmId: string | undefined) {
  return useCaseRpc(firmId, async (client, input: GuardarCausanteInput) => {
    const { data, error } = await client.rpc("crm_set_case_deceased", {
      target_case_id: input.expedienteId,
      target_expected_version: input.versionEsperada,
      new_contact_id: input.contactoId,
      new_deceased_on: input.fecha,
      source_participant_id: input.origenParticipanteId,
    });
    if (error?.code === "40001")
      throw new Error("Otro usuario modificó el expediente. Recarga antes de guardar.");
    if (error?.code === "23514")
      throw new Error("El expediente ya tiene otro causante. Revísalo antes de trasladar.");
    if (error) throw error;
    return expedienteFromRow(data);
  });
}
