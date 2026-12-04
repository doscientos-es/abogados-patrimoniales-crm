import { Download, Pencil, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  OFFICIAL_TERRITORIES,
  searchCourts,
  type CourtOption,
} from "@/features/configuracion/application/judicial-courts";
import {
  JUSTIZIA_SOURCE,
  useCambiarEstadoJuzgado,
  useImportarJuzgadosOficiales,
  useJuzgados,
} from "@/features/configuracion/infrastructure/judicial-courts";

import { JudicialCourtDialog } from "./judicial-court-dialog";

const selectClass = "border-input bg-background h-9 rounded-md border px-3 text-sm";

/** Catálogo de juzgados del despacho: búsqueda, filtro territorial, alta, edición y baja lógica. */
export function JudicialCourtsCatalog({
  firmId,
  canManage,
}: {
  firmId: string;
  canManage: boolean;
}) {
  const courts = useJuzgados(firmId);
  const toggle = useCambiarEstadoJuzgado(firmId);
  const importer = useImportarJuzgadosOficiales(firmId);
  const [query, setQuery] = useState("");
  const [territory, setTerritory] = useState("");
  const [dialog, setDialog] = useState<{ editing: CourtOption | null } | null>(null);

  const all = courts.data ?? [];
  const territories = useMemo(
    () =>
      Array.from(new Set([...OFFICIAL_TERRITORIES, ...all.map((c) => c.territorio)])).filter(
        Boolean,
      ),
    [all],
  );
  const visible = useMemo(
    () => searchCourts(all, query, { includeInactive: true, ...(territory ? { territory } : {}) }),
    [all, query, territory],
  );

  const runImport = async () => {
    try {
      const result = await importer.mutateAsync();
      toast.success(
        `Catálogo oficial actualizado: ${result.cambiados} de ${result.total} órganos nuevos o modificados.`,
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo importar el catálogo.");
    }
  };

  return (
    <Card className="border-border/80 shadow-sm">
      <CardHeader>
        <CardTitle className="text-base">Juzgados</CardTitle>
        <CardDescription>
          Órganos que se pueden elegir en las instancias judiciales de los expedientes. Una baja
          deja de ofrecerse en altas nuevas, pero se conserva donde ya se usa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Buscar juzgado"
            className="max-w-sm"
            placeholder="Buscar por denominación, denominación anterior o código"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <select
            aria-label="Territorio"
            className={selectClass}
            value={territory}
            onChange={(event) => setTerritory(event.target.value)}
          >
            <option value="">Todos los territorios</option>
            {territories.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
          {canManage ? (
            <>
              <Button size="sm" onClick={() => setDialog({ editing: null })}>
                <Plus className="size-4" /> Añadir órgano
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={importer.isPending}
                onClick={() => void runImport()}
              >
                <Download className="size-4" /> Cargar catálogo oficial
              </Button>
            </>
          ) : null}
        </div>
        <p className="text-muted-foreground text-xs">
          Origen oficial:{" "}
          <a
            className="underline"
            href={JUSTIZIA_SOURCE.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            Justizia · nuevas denominaciones
          </a>
          , copia del {JUSTIZIA_SOURCE.fetchedOn} (Álava {JUSTIZIA_SOURCE.counts["Álava"]}, Bizkaia{" "}
          {JUSTIZIA_SOURCE.counts["Bizkaia"]}, Gipuzkoa {JUSTIZIA_SOURCE.counts["Gipuzkoa"]}). La
          fuente recoge equivalencias de denominación, no un directorio completo.
        </p>
        {courts.isPending ? (
          <p className="text-muted-foreground text-sm">Cargando juzgados…</p>
        ) : courts.isError ? (
          <p role="alert" className="text-destructive text-sm">
            No se pudo cargar el catálogo.
          </p>
        ) : visible.length ? (
          <ul className="max-h-[28rem] divide-y overflow-y-auto rounded-lg border">
            {visible.map((court) => (
              <li
                key={court.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
              >
                <div className="min-w-0">
                  <p className="font-medium break-words">{court.nombre}</p>
                  {court.nombreAnterior ? (
                    <p className="text-foreground/70 text-xs break-words">
                      Antes: {court.nombreAnterior}
                    </p>
                  ) : null}
                  <p className="text-muted-foreground text-xs">
                    {[court.codigo ? `Código ${court.codigo}` : "", court.territorio, court.partido]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">
                    {court.origen === "justizia" ? "Oficial" : "Manual"}
                  </Badge>
                  {!court.activo ? <Badge variant="secondary">De baja</Badge> : null}
                  {canManage ? (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Editar ${court.nombre}`}
                        onClick={() => setDialog({ editing: court })}
                      >
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate({ id: court.id, activo: !court.activo })}
                      >
                        {court.activo ? "Dar de baja" : "Reactivar"}
                      </Button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground rounded-lg border px-4 py-6 text-center text-sm">
            {all.length
              ? "Sin coincidencias."
              : "Aún no hay juzgados. Carga el catálogo oficial o añade uno."}
          </p>
        )}
        {!canManage ? (
          <p className="text-muted-foreground text-xs">
            Solo propietarios y administradores pueden modificar el catálogo.
          </p>
        ) : null}
      </CardContent>
      <JudicialCourtDialog
        firmId={firmId}
        open={dialog !== null}
        editing={dialog?.editing ?? null}
        territories={territories}
        onClose={() => setDialog(null)}
      />
    </Card>
  );
}
