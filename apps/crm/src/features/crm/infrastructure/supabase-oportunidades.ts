import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { z } from "zod";

import type {
  ActualizarOportunidadInput,
  ActualizarDetallesOportunidadInput,
  ArchivarOportunidadInput,
  ComunicacionOportunidad,
  EventoOportunidad,
  MiembroDespacho,
  OportunidadPersistida,
  OportunidadResumen,
  TransicionarOportunidadInput,
} from "@/features/crm/application";
import {
  esConflictoIdempotente,
  pasosHito,
  subestadoVisible,
  type HitoLead,
} from "@/features/crm/application/lead-milestones";
import {
  getSupabaseBrowserClient,
  type Json,
  type OpportunityEventRow,
  type OpportunityInsert,
  type OpportunityRow,
} from "@/shared/infrastructure/supabase";

const createInputSchema = z.object({
  contactId: z.string().uuid(),
  title: z.string().trim().min(1).max(300),
  area: z.string().trim().max(160).optional(),
  source: z.string().trim().max(160).optional(),
  description: z.string().trim().max(20_000).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  details: z.unknown(),
  followup: z
    .object({
      requestId: z.string().uuid(),
      date: z.iso.date(),
      acceptedDeadlineWarning: z.boolean(),
    })
    .optional(),
});

const updateInputSchema = z.object({
  id: z.string().uuid(),
  versionEsperada: z.number().int().positive(),
  titulo: z.string().trim().min(1).max(300),
  area: z.string().trim().max(160),
  prioridad: z.enum(["Alta", "Media", "Baja"]),
  estadoOperativo: z.string().trim().min(1).max(160),
  origen: z.string().trim().max(160),
  descripcion: z.string().max(20_000),
  asignadoId: z.string().uuid().nullable(),
  valorEstimado: z.number().nonnegative().nullable(),
});

const updateDetailsInputSchema = z.object({
  id: z.string().uuid(),
  versionEsperada: z.number().int().positive(),
  detalles: z.record(z.string(), z.unknown()),
  transicionContratacion: z
    .object({
      fase: z.enum([
        "entry",
        "qualification",
        "first_meeting",
        "quote",
        "validation",
        "engagement",
        "won",
        "lost",
      ]),
      subestado: z.string().trim().min(1).max(160),
      motivo: z.string().trim().max(2000).optional(),
    })
    .optional(),
});

export type CrearOportunidadInput = z.infer<typeof createInputSchema>;

const priorityFromDatabase = { low: "Baja", medium: "Media", high: "Alta" } as const;
const priorityToDatabase = { Baja: "low", Media: "medium", Alta: "high" } as const;

function resumenFromRow(row: OpportunityRow): OportunidadResumen {
  return {
    id: row.id,
    referencia: row.reference,
    contactoId: row.contact_id,
    titulo: row.title,
    area: row.area,
    fase: row.stage,
    subestado: row.substage,
    subestadoMostrado: subestadoVisible(row.stage, row.substage, row.details),
    prioridad: priorityFromDatabase[row.priority],
    estadoOperativo: row.operational_status,
    origen: row.source,
    creada: row.created_at,
    actualizada: row.updated_at,
    asignadoId: row.assigned_to,
  };
}

export function oportunidadFromRow(row: OpportunityRow): OportunidadPersistida {
  const detalle =
    row.details && typeof row.details === "object" && !Array.isArray(row.details)
      ? row.details
      : {};
  const fechaObjetivo = detalle["fechaObjetivo"];
  const probabilidad = detalle["probabilidad"];
  return {
    ...resumenFromRow(row),
    descripcion: row.description,
    valorEstimado: row.estimated_amount,
    probabilidad: typeof probabilidad === "number" ? probabilidad : 0,
    fechaObjetivo: typeof fechaObjetivo === "string" && fechaObjetivo ? fechaObjetivo : null,
    asignadoId: row.assigned_to,
    archivadoEn: row.archived_at,
    motivoArchivo: row.archive_reason,
    detalles: detalle,
    version: row.version,
  };
}

function eventFromRow(row: OpportunityEventRow): EventoOportunidad {
  return {
    id: row.id,
    tipo: row.event_type,
    datos: row.payload,
    autorId: row.actor_id,
    creadoEn: row.created_at,
  };
}

function communicationFromRow(
  row: OpportunityEventRow,
  lead: Pick<OpportunityRow, "reference" | "title"> | undefined,
): ComunicacionOportunidad | null {
  if (row.event_type !== "communication_logged") return null;
  const payload = row.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const type = payload["type"];
  const summary = payload["summary"];
  if (
    (type !== "email_draft" && type !== "phone_call" && type !== "meeting") ||
    typeof summary !== "string"
  )
    return null;

  return {
    id: row.id,
    leadId: row.opportunity_id,
    leadReferencia: lead?.reference ?? "Lead archivado",
    leadTitulo: lead?.title ?? "Lead no disponible",
    tipo: type,
    resumen: summary,
    creadoEn: row.created_at,
  };
}

function asJson(value: unknown): Json {
  return JSON.parse(JSON.stringify(value)) as Json;
}

function toInsert(firmId: string, input: CrearOportunidadInput): OpportunityInsert {
  return {
    firm_id: firmId,
    contact_id: input.contactId,
    title: input.title,
    area: input.area ?? "",
    stage: "entry",
    substage: "Sin revisar",
    priority: "medium",
    operational_status: "Debemos trabajo",
    source: input.source ?? "",
    description: input.description ?? "",
    assigned_to: input.assignedTo ?? null,
    details: asJson(input.details),
  };
}

export function useOportunidades(firmId: string | undefined) {
  return useQuery({
    queryKey: ["crm", "oportunidades", firmId],
    enabled: Boolean(firmId),
    queryFn: async (): Promise<OportunidadResumen[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const { data, error } = await client
        .from("crm_opportunities")
        .select("*")
        .eq("firm_id", firmId)
        .is("archived_at", null)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data.map(resumenFromRow);
    },
  });
}

export function useOportunidadesCompletas(firmId: string | undefined) {
  return useQuery({
    queryKey: ["crm", "oportunidades-completas", firmId],
    enabled: Boolean(firmId),
    queryFn: async (): Promise<OportunidadPersistida[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const { data, error } = await client
        .from("crm_opportunities")
        .select("*")
        .eq("firm_id", firmId)
        .is("archived_at", null)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return data.map(oportunidadFromRow);
    },
  });
}

export function useOportunidad(firmId: string | undefined, id: string) {
  return useQuery({
    queryKey: ["crm", "oportunidades", firmId, id],
    enabled: Boolean(firmId && id),
    queryFn: async () => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data, error } = await client
        .from("crm_opportunities")
        .select("*")
        .eq("id", id)
        .eq("firm_id", firmId)
        .maybeSingle();
      if (error) throw error;
      return data ? oportunidadFromRow(data) : null;
    },
  });
}

export function useEventosOportunidad(firmId: string | undefined, opportunityId: string) {
  return useQuery({
    queryKey: ["crm", "opportunity-events", firmId, opportunityId],
    enabled: Boolean(firmId && opportunityId),
    queryFn: async (): Promise<EventoOportunidad[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const { data, error } = await client
        .from("crm_opportunity_events")
        .select("*")
        .eq("firm_id", firmId)
        .eq("opportunity_id", opportunityId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map(eventFromRow);
    },
  });
}

export function useComunicacionesOportunidad(firmId: string | undefined) {
  return useQuery({
    queryKey: ["crm", "opportunity-communications", firmId],
    enabled: Boolean(firmId),
    queryFn: async (): Promise<ComunicacionOportunidad[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const [eventsResult, leadsResult] = await Promise.all([
        client
          .from("crm_opportunity_events")
          .select("*")
          .eq("firm_id", firmId)
          .eq("event_type", "communication_logged")
          .order("created_at", { ascending: false })
          .limit(20),
        client.from("crm_opportunities").select("id, reference, title").eq("firm_id", firmId),
      ]);
      if (eventsResult.error) throw eventsResult.error;
      if (leadsResult.error) throw leadsResult.error;

      const leadsById = new Map((leadsResult.data ?? []).map((lead) => [lead.id, lead]));
      return (eventsResult.data ?? [])
        .map((event) => communicationFromRow(event, leadsById.get(event.opportunity_id)))
        .filter(
          (communication): communication is ComunicacionOportunidad => communication !== null,
        );
    },
  });
}

export function useMiembrosDespacho(firmId: string | undefined) {
  return useQuery({
    queryKey: ["crm", "firm-members", firmId],
    enabled: Boolean(firmId),
    queryFn: async (): Promise<MiembroDespacho[]> => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) return [];
      const membersResult = await client
        .from("crm_firm_members")
        .select("user_id, role")
        .eq("firm_id", firmId)
        .eq("status", "active")
        .order("created_at");
      if (membersResult.error) throw membersResult.error;
      const members = membersResult.data ?? [];
      if (!members.length) return [];
      const profilesResult = await client
        .from("crm_profiles")
        .select("id, display_name")
        .in(
          "id",
          members.map((member) => member.user_id),
        );
      if (profilesResult.error) throw profilesResult.error;
      const names = new Map(
        (profilesResult.data ?? []).map((profile) => [profile.id, profile.display_name]),
      );
      return members.map((member) => ({
        id: member.user_id,
        nombre: names.get(member.user_id) || "Usuario sin nombre visible",
        rol: member.role,
      }));
    },
  });
}

export function useActualizarOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rawInput: ActualizarOportunidadInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const input = updateInputSchema.parse(rawInput);
      const { data, error } = await client.rpc("crm_update_opportunity", {
        target_opportunity_id: input.id,
        target_expected_version: input.versionEsperada,
        new_title: input.titulo,
        new_area: input.area,
        new_priority: priorityToDatabase[input.prioridad],
        new_operational_status: input.estadoOperativo,
        new_source: input.origen,
        new_description: input.descripcion,
        new_assigned_to: input.asignadoId,
        new_estimated_amount: input.valorEstimado,
      });
      if (error?.code === "40001") {
        throw new Error("Otro usuario ha modificado este Lead. Recarga la ficha antes de guardar.");
      }
      if (error) throw error;
      return oportunidadFromRow(data);
    },
    onSuccess: (oportunidad) => {
      queryClient.setQueryData(["crm", "oportunidades", firmId, oportunidad.id], oportunidad);
      queryClient.setQueryData<OportunidadResumen[]>(["crm", "oportunidades", firmId], (actuales) =>
        actuales?.map((actual) => (actual.id === oportunidad.id ? oportunidad : actual)),
      );
      void queryClient.invalidateQueries({
        queryKey: ["crm", "oportunidades", firmId],
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] });
    },
  });
}

export function useActualizarDetallesOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rawInput: ActualizarDetallesOportunidadInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const input = updateDetailsInputSchema.parse(rawInput);
      const { data, error } = await client.rpc("crm_save_opportunity_details", {
        target_opportunity_id: input.id,
        target_expected_version: input.versionEsperada,
        new_details: asJson(input.detalles),
        transition_stage: input.transicionContratacion?.fase ?? null,
        transition_substage: input.transicionContratacion?.subestado ?? null,
        transition_reason: input.transicionContratacion?.motivo ?? null,
      });
      if (error?.code === "40001")
        throw new Error("Otro usuario ha modificado este Lead. Recarga la ficha antes de guardar.");
      if (error) throw error;
      const saved = oportunidadFromRow(data);
      return saved;
    },
    onSuccess: (oportunidad) => {
      queryClient.setQueryData(["crm", "oportunidades", firmId, oportunidad.id], oportunidad);
      void queryClient.invalidateQueries({
        queryKey: ["crm", "oportunidades", firmId],
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] });
      void queryClient.invalidateQueries({
        queryKey: ["crm", "opportunity-events", firmId, oportunidad.id],
      });
    },
  });
}

export function useRegistrarProformaEnviada(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      opportunityId: string;
      opportunityVersion: number;
      onboardingId: string;
      onboardingVersion: number;
      proforma: Json;
    }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data, error } = await client.rpc(
        "crm_save_sent_proforma" as never,
        {
          target_opportunity_id: input.opportunityId,
          target_opportunity_version: input.opportunityVersion,
          target_onboarding_id: input.onboardingId,
          target_onboarding_version: input.onboardingVersion,
          new_proforma: input.proforma,
        } as never,
      );
      if (error?.code === "40001")
        throw new Error("El Lead o el onboarding ha cambiado. Recarga antes de guardar.");
      if (error) throw error;
      return oportunidadFromRow(data as unknown as OpportunityRow);
    },
    onSuccess: (saved) => {
      queryClient.setQueryData(["crm", "oportunidades", firmId, saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades", firmId] });
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] });
      void queryClient.invalidateQueries({
        queryKey: ["crm", "opportunity-events", firmId, saved.id],
      });
      void queryClient.invalidateQueries({ queryKey: ["onboardings", firmId] });
      void queryClient.invalidateQueries({ queryKey: ["onboarding-events", firmId] });
    },
  });
}

export function useRegistrarComunicacionOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      opportunityId: string;
      tipo: "email_draft" | "phone_call" | "meeting";
      resumen: string;
    }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      if (!input.resumen.trim()) throw new Error("Indica el resumen de la comunicación.");
      const { error } = await client.rpc("crm_log_opportunity_communication", {
        target_opportunity_id: input.opportunityId,
        communication_type: input.tipo,
        subject_or_summary: input.resumen.trim(),
      });
      if (error) throw error;
    },
    onSuccess: (_, input) =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["crm", "opportunity-events", firmId, input.opportunityId],
        }),
        queryClient.invalidateQueries({ queryKey: ["crm", "opportunity-communications", firmId] }),
      ]).then(() => undefined),
  });
}

export function useCrearOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (rawInput: CrearOportunidadInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const input = createInputSchema.parse(rawInput);
      if (input.followup) {
        if (!input.assignedTo) throw new Error("Indica el responsable del Lead.");
        const { data, error } = await client.rpc("crm_create_viable_lead", {
          p_request_id: input.followup.requestId,
          p_firm: firmId,
          p_contact: input.contactId,
          p_title: input.title,
          p_area: input.area ?? "",
          p_source: input.source ?? "",
          p_description: input.description ?? "",
          p_owner: input.assignedTo,
          p_due: input.followup.date,
          p_details: asJson(input.details),
          p_accept_deadline_warning: input.followup.acceptedDeadlineWarning,
        });
        if (error) throw new Error(error.message);
        return resumenFromRow(data);
      }
      const { data, error } = await client
        .from("crm_opportunities")
        .insert(toInsert(firmId, input))
        .select()
        .single();
      if (error) throw error;
      return resumenFromRow(data);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades", firmId] }),
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] }),
        queryClient.invalidateQueries({ queryKey: ["tareas", firmId] }),
      ]).then(() => undefined),
  });
}

export function useAccionViabilidad(firmId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      version: number;
      action: "review" | "confirm_notice" | "confirm_conflict_check";
      result?: "apto" | "pendiente" | "no_apto";
      date?: string;
      reason?: string;
      channel?: "email" | "whatsapp";
      acceptedDeadlineWarning?: boolean;
    }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data, error } = await client.rpc("crm_act_on_lead_viability", {
        p_lead: input.id,
        p_version: input.version,
        p_action: input.action,
        ...(input.result ? { p_result: input.result } : {}),
        ...(input.date ? { p_due: input.date } : {}),
        ...(input.reason ? { p_reason: input.reason } : {}),
        ...(input.channel ? { p_channel: input.channel } : {}),
        ...(input.acceptedDeadlineWarning ? { p_accept_deadline_warning: true } : {}),
      });
      if (error) throw new Error(error.message);
      return oportunidadFromRow(data);
    },
    onSuccess: (opportunity) => {
      queryClient.setQueryData(["crm", "oportunidades", firmId, opportunity.id], opportunity);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades", firmId] }),
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] }),
        queryClient.invalidateQueries({
          queryKey: ["crm", "opportunity-events", firmId, opportunity.id],
        }),
        queryClient.invalidateQueries({ queryKey: ["tareas", firmId] }),
      ]);
    },
  });
}

export function useTransicionarOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, fase, subestado, motivo }: TransicionarOportunidadInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data, error } = await client.rpc("crm_transition_opportunity", {
        target_opportunity_id: id,
        target_stage: fase,
        target_substage: subestado,
        transition_reason: motivo?.trim() || null,
      });
      if (error) throw error;
      return oportunidadFromRow(data);
    },
    onSuccess: (oportunidad) => {
      queryClient.setQueryData(["crm", "oportunidades", firmId, oportunidad.id], oportunidad);
      queryClient.setQueryData<OportunidadResumen[]>(["crm", "oportunidades", firmId], (actuales) =>
        actuales?.map((actual) => (actual.id === oportunidad.id ? oportunidad : actual)),
      );
      void queryClient.invalidateQueries({
        queryKey: ["crm", "oportunidades", firmId],
        exact: true,
      });
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] });
    },
  });
}

export function useArchivarOportunidad(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, versionEsperada, motivo }: ArchivarOportunidadInput) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const reason = motivo.trim();
      if (!reason) throw new Error("Indica el motivo del archivo.");
      if (reason.length > 1000) throw new Error("El motivo no puede superar 1.000 caracteres.");
      const { error } = await client.rpc("crm_archive_opportunity", {
        target_opportunity_id: id,
        target_expected_version: versionEsperada,
        archive_reason: reason,
      });
      if (error?.code === "40001") {
        throw new Error(
          "Otro usuario ha modificado este Lead. Recarga la ficha antes de archivarlo.",
        );
      }
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] });
      queryClient.setQueryData<OportunidadResumen[]>(["crm", "oportunidades", firmId], (actuales) =>
        actuales?.filter((actual) => actual.id !== id),
      );
      queryClient.removeQueries({ queryKey: ["crm", "oportunidades", firmId, id], exact: true });
    },
  });
}

/** Advances a Lead from its current server-side stage, one audited transition at a time. */
export function useAvanzarLeadPorHito(firmId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, hito }: { id: string; hito: HitoLead }) => {
      const client = getSupabaseBrowserClient();
      if (!client || !firmId) throw new Error("No hay un despacho activo.");
      const { data: current, error: readError } = await client
        .from("crm_opportunities")
        .select("stage")
        .eq("id", id)
        .eq("firm_id", firmId)
        .single();
      if (readError) throw readError;
      const steps = pasosHito(current.stage, hito);
      for (const step of steps) {
        const { error } = await client.rpc("crm_transition_opportunity", {
          target_opportunity_id: id,
          target_stage: step.fase,
          target_substage: step.subestado,
          transition_reason: step.motivo,
        });
        if (error && !esConflictoIdempotente(error.message)) throw error;
      }
      const { data: latest, error: latestError } = await client
        .from("crm_opportunities")
        .select("stage, version")
        .eq("id", id)
        .eq("firm_id", firmId)
        .single();
      if (latestError) throw latestError;
      return { pasos: steps.length, fase: latest.stage, version: latest.version };
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades", firmId] }),
        queryClient.invalidateQueries({ queryKey: ["crm", "oportunidades-completas", firmId] }),
      ]).then(() => undefined),
  });
}

/** Subscribes to firm-scoped database changes and refreshes board caches; writes remain RPC/RLS guarded. */
export function useRefrescoTablerosEnVivo(firmId: string | undefined) {
  const queryClient = useQueryClient();
  useEffect(() => {
    const client = getSupabaseBrowserClient();
    if (!client || !firmId) return;
    const invalidate = (keys: readonly (readonly unknown[])[]) => () => {
      for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
    };
    const filter = `firm_id=eq.${firmId}`;
    const channel = client
      .channel(`tableros:${firmId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "crm_opportunities", filter },
        invalidate([
          ["crm", "oportunidades", firmId],
          ["crm", "oportunidades-completas", firmId],
        ]),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "crm_onboardings", filter },
        invalidate([
          ["onboardings", firmId],
          ["onboarding-events", firmId],
        ]),
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "crm_cases", filter },
        invalidate([["expedientes", firmId]]),
      )
      .subscribe();
    return () => {
      void client.removeChannel(channel);
    };
  }, [firmId, queryClient]);
}
