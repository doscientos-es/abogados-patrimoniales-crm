import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@doscientos/ui";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CalendarDays,
  ChevronDown,
  FolderPlus,
  LoaderCircle,
  Plus,
  UserRound,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ContactoPersistido } from "@/features/contactos";
import type { MiembroDespacho } from "@/features/crm";
import {
  contactosParaAutocompletado,
  nombreCompletoContacto as contactName,
} from "@/features/crm/application/contact-autocomplete";
import type { CrearExpedienteInput } from "@/features/expedientes/application/case-types";

export function CaseCreateDialog({
  contactos,
  miembros,
  pending,
  onCreate,
  onCreated,
  trigger,
  practiceAreas,
}: {
  contactos: (Pick<ContactoPersistido, "id" | "nombre"> &
    Partial<Pick<ContactoPersistido, "apellidos" | "razonSocial" | "nif" | "referencia">>)[];
  miembros: MiembroDespacho[];
  pending: boolean;
  onCreate: (input: CrearExpedienteInput) => Promise<{ id: string }>;
  onCreated?: (id: string) => void | Promise<void>;
  trigger?: ReactNode;
  practiceAreas?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [contactoId, setContactoId] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const data = new FormData(event.currentTarget);
    if (!contactoId) {
      setFormError("Selecciona un cliente de la lista.");
      return;
    }
    let expediente: { id: string };
    try {
      expediente = await onCreate({
        contactoPrincipalId: formText(data, "contacto"),
        titulo: formText(data, "titulo"),
        area: formText(data, "area"),
        tipoAsunto: formText(data, "tipo"),
        naturaleza: formText(data, "naturaleza") as CrearExpedienteInput["naturaleza"],
        prioridad: formText(data, "prioridad") as CrearExpedienteInput["prioridad"],
        asignadoId: formText(data, "asignado") || null,
        fechaApertura: formText(data, "apertura"),
        proximaAccion: formText(data, "proximaAccion"),
        dondeEstamos: formText(data, "dondeEstamos"),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo crear el expediente.";
      setFormError(message);
      toast.error(message);
      return;
    }
    toast.success("Expediente creado.");
    setOpen(false);
    setContactoId("");
    setContactSearch("");
    void Promise.resolve()
      .then(() => onCreated?.(expediente.id))
      .catch(() => undefined);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus className="h-4 w-4" /> Nuevo expediente
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto p-0 sm:max-h-[calc(100svh-4rem)] sm:max-w-[min(50vw,72rem)]">
        <DialogHeader>
          <div className="bg-muted/45 border-b px-6 py-5">
            <div className="bg-primary/10 text-primary mb-3 flex h-10 w-10 items-center justify-center rounded-lg">
              <FolderPlus className="h-5 w-5" aria-hidden="true" />
            </div>
            <DialogTitle>Abrir expediente</DialogTitle>
            <DialogDescription className="mt-1.5 max-w-2xl">
              Registra el asunto y su cliente. Podrás completar el detalle operativo después, desde
              su ficha.
            </DialogDescription>
          </div>
        </DialogHeader>
        {!contactos.length ? (
          <div className="space-y-4 px-6 py-8">
            <div className="border-warning/35 bg-warning/10 flex gap-3 rounded-lg border p-4">
              <UserRound
                className="text-warning-foreground mt-0.5 h-5 w-5 shrink-0"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">Primero necesitas un contacto</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  Todo expediente requiere una persona o entidad principal para mantener la
                  trazabilidad.
                </p>
              </div>
            </div>
            <Link to="/contactos/nuevo" onClick={() => setOpen(false)} className={buttonVariants()}>
              Crear contacto
            </Link>
          </div>
        ) : (
          <form
            className="space-y-6 px-6 py-6"
            aria-busy={pending}
            onSubmit={(event) => void submit(event)}
          >
            {formError ? (
              <div
                role="alert"
                className="border-destructive/30 bg-destructive/10 text-destructive flex gap-3 rounded-lg border p-3 text-sm"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <p>{formError}</p>
              </div>
            ) : null}
            <fieldset className="space-y-4">
              <legend className="text-sm font-semibold">Información esencial</legend>
              <p className="text-muted-foreground -mt-2 text-xs">
                Los campos marcados con * son obligatorios.
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="case-create-contacto">Cliente *</Label>
                  <Combobox
                    aria-label="Cliente *"
                    inputValue={contactSearch}
                    items={contactosParaAutocompletado(contactos, contactSearch)}
                    selectedKey={contactoId || null}
                    onInputChange={(value) => {
                      setContactSearch(value);
                      if (value !== contactName(contactos.find((item) => item.id === contactoId)))
                        setContactoId("");
                    }}
                    onSelectionChange={(key) => {
                      const id = key ? String(key) : "";
                      setContactoId(id);
                      setContactSearch(contactName(contactos.find((item) => item.id === id)));
                    }}
                  >
                    <ComboboxInput
                      id="case-create-contacto"
                      placeholder="Busca por nombre, NIF o referencia"
                      aria-describedby="case-create-contacto-help"
                    />
                    <ComboboxContent>
                      <ComboboxList<(typeof contactos)[number]> emptyState="No hay coincidencias.">
                        {(contacto) => (
                          <ComboboxItem
                            id={contacto.id}
                            textValue={[contactName(contacto), contacto.nif, contacto.referencia]
                              .filter(Boolean)
                              .join(" · ")}
                          >
                            {[contactName(contacto), contacto.nif, contacto.referencia]
                              .filter(Boolean)
                              .join(" · ")}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  <input type="hidden" name="contacto" value={contactoId} />
                  <p id="case-create-contacto-help" className="text-muted-foreground text-xs">
                    Será la referencia principal del expediente.
                  </p>
                </div>
                <Field
                  label="Nombre del expediente *"
                  name="titulo"
                  placeholder="Ej. Reparto de herencia de la familia García"
                  helper="Nombre con el que el equipo localizará este expediente."
                  maxLength={300}
                  required
                  className="sm:col-span-2"
                />
                <SelectField
                  label="Naturaleza *"
                  name="naturaleza"
                  options={[
                    ["Extrajudicial", "Extrajudicial"],
                    ["Judicial", "Judicial"],
                  ]}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="case-create-area">Área de práctica</Label>
                  <select
                    id="case-create-area"
                    name="area"
                    className={selectClassName}
                    aria-describedby="case-create-area-help"
                    defaultValue=""
                  >
                    <option value="">Selecciona una materia…</option>
                    {(practiceAreas ?? []).map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                  <p id="case-create-area-help" className="text-muted-foreground text-xs">
                    Materia jurídica principal del asunto.
                  </p>
                </div>
                <Field
                  label="Tipo de asunto"
                  name="tipo"
                  placeholder="Ej. Herencia"
                  helper="Subtipo que ayuda a filtrar y encontrar el expediente."
                />
              </div>
            </fieldset>
            <details className="group bg-muted/25 rounded-lg border">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium">
                Creación avanzada{" "}
                <ChevronDown
                  className="h-4 w-4 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="grid gap-4 border-t px-4 py-4 sm:grid-cols-2">
                <SelectField
                  label="Prioridad"
                  name="prioridad"
                  options={[
                    ["Media", "Media — seguimiento normal"],
                    ["Alta", "Alta — requiere atención prioritaria"],
                    ["Baja", "Baja — sin urgencia"],
                  ]}
                />
                <Field
                  label="Fecha de apertura *"
                  name="apertura"
                  type="date"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  helper="Se completa automáticamente con la fecha de hoy."
                  required
                  icon={<CalendarDays className="h-4 w-4" aria-hidden="true" />}
                />
                <SelectField
                  label="Responsable"
                  name="asignado"
                  options={[
                    ["", "Sin asignar"],
                    ...miembros.map((miembro) => [miembro.id, miembro.nombre]),
                  ]}
                />
                <Field
                  label="Próxima acción"
                  name="proximaAccion"
                  placeholder="Ej. Solicitar documentación"
                  helper="Déjala para concretar el siguiente paso desde el primer momento."
                />
                <Field
                  label="Situación actual"
                  name="dondeEstamos"
                  placeholder="Ej. Pendiente de primera reunión"
                  helper="Añade el contexto que el equipo necesita para retomar el asunto."
                  className="sm:col-span-2"
                />
              </div>
            </details>
            <DialogFooter className="gap-2 border-t pt-5 sm:justify-between">
              <p className="text-muted-foreground text-xs">
                La referencia se asignará automáticamente al guardarlo.
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setOpen(false)}
                  disabled={pending}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? (
                    <>
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" /> Creando
                      expediente…
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" aria-hidden="true" /> Crear expediente
                    </>
                  )}
                </Button>
              </div>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function formText(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
}

const selectClassName =
  "border-input bg-background h-10 w-full rounded-md border px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function Field({
  label,
  name,
  className,
  icon,
  helper,
  ...inputProps
}: {
  label: string;
  name: string;
  className?: string;
  icon?: ReactNode;
  type?: string;
  required?: boolean;
  defaultValue?: string;
  placeholder?: string;
  maxLength?: number;
  autoFocus?: boolean;
  helper?: string;
}) {
  const helpId = `case-create-${name}-help`;
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label htmlFor={`case-create-${name}`}>{label}</Label>
      <div className="relative">
        <Input
          id={`case-create-${name}`}
          name={name}
          aria-describedby={helper ? helpId : undefined}
          {...(icon ? { className: "pr-10" } : {})}
          {...inputProps}
        />
        {icon ? (
          <span className="text-muted-foreground pointer-events-none absolute inset-y-0 right-3 flex items-center">
            {icon}
          </span>
        ) : null}
      </div>
      {helper ? (
        <p id={helpId} className="text-muted-foreground text-xs">
          {helper}
        </p>
      ) : null}
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
}: {
  label: string;
  name: string;
  options: string[][];
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={`case-create-${name}`}>{label}</Label>
      <select id={`case-create-${name}`} name={name} className={selectClassName}>
        {options.map(([value, text]) => (
          <option key={`${name}-${value}`} value={value}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}
