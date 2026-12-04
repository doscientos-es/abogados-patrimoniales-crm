import type { ReactNode } from "react";

import { Badge } from "@/components/ui/badge";
import type { ParticipantSide } from "@/features/expedientes/application/participant-sides";
import type {
  TreeBranch,
  TreeChild,
  TreeRoot,
} from "@/features/expedientes/application/participant-tree";

import type { Row } from "./case-participants-groups";

/** Cada rama tiene color propio, siempre acompañado de su nombre en texto. */
export const SIDE_STYLES: Record<ParticipantSide, string> = {
  ours: "border-sky-300 bg-sky-50 text-sky-950",
  opposing: "border-rose-300 bg-rose-50 text-rose-950",
  interested: "border-amber-300 bg-amber-50 text-amber-950",
  general: "border-slate-300 bg-slate-100 text-slate-900",
};

export type RowContext = {
  kind: "root" | "professional" | "contact";
  /** Hermanos entre los que se puede mover; el principal queda fuera. */
  count: number;
  index: number;
  principal: boolean;
};

type RenderProps = {
  nameOf: (row: Row) => string;
  isPrincipal: (row: Row) => boolean;
  actions: (row: Row, context: RowContext) => ReactNode;
  /** Información extra bajo la fila, p. ej. «Misma persona que en…». */
  note?: (row: Row) => string | null;
};

/** «Tipo · Nombre · Ref.» (sin separador si la referencia está vacía). */
export function ParticipantLine({
  row,
  nameOf,
  principal,
  note,
}: {
  row: Row;
  principal: boolean;
  nameOf: RenderProps["nameOf"];
  note?: string | null;
}) {
  return (
    <div className="min-w-0">
      <p className="truncate text-sm">
        <span className="text-muted-foreground">{row.tipoResuelto}</span>
        <span className="text-muted-foreground"> · </span>
        <span className="font-medium">{nameOf(row)}</span>
        {row.ref ? <span className="text-muted-foreground"> · Ref. {row.ref}</span> : null}
        {principal ? (
          <Badge variant="secondary" className="ml-2 align-middle text-[10px]">
            Contacto principal
          </Badge>
        ) : null}
      </p>
      {row.descripcion ? (
        <p className="text-muted-foreground truncate text-xs">{row.descripcion}</p>
      ) : null}
      {note ? <p className="text-muted-foreground truncate text-xs">{note}</p> : null}
    </div>
  );
}

function RowBox({ children }: { children: ReactNode }) {
  return (
    <div className="hover:bg-muted/50 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-md px-2 py-1.5">
      {children}
    </div>
  );
}

const Branchline = () => (
  <span className="border-border absolute top-4 left-0 w-3 border-t border-dotted" />
);

function ChildRows({ nodes, render }: { nodes: TreeChild<Row>[]; render: RenderProps }) {
  const professionals = nodes.filter((node) => node.kind === "professional");
  return (
    <ul className="border-border ml-3 border-l border-dotted">
      {nodes.map((node) => {
        const siblings =
          node.kind === "professional" ? professionals : nodes.filter((n) => n.kind === "contact");
        return (
          <li key={node.row.id} className="relative pl-4">
            <Branchline />
            <RowBox>
              <ParticipantLine
                row={node.row}
                nameOf={render.nameOf}
                principal={false}
                note={render.note?.(node.row) ?? null}
              />
              {render.actions(node.row, {
                kind: node.kind,
                count: siblings.length,
                index: siblings.indexOf(node),
                principal: false,
              })}
            </RowBox>
            {node.contacts.length ? (
              <ChildRows
                nodes={node.contacts.map((row) => ({ row, kind: "contact", contacts: [] }))}
                render={render}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function RootList({ roots, render }: { roots: TreeRoot<Row>[]; render: RenderProps }) {
  const movable = roots.filter((root) => !render.isPrincipal(root.row));
  return (
    <ul className="border-border ml-1 border-l border-dotted">
      {roots.map((root) => {
        const principal = render.isPrincipal(root.row);
        return (
          <li key={root.row.id} className="relative pl-4">
            <Branchline />
            <RowBox>
              <ParticipantLine row={root.row} nameOf={render.nameOf} principal={principal} />
              {render.actions(root.row, {
                kind: "root",
                count: principal ? 0 : movable.length,
                index: movable.indexOf(root),
                principal,
              })}
            </RowBox>
            {root.children.length ? <ChildRows nodes={root.children} render={render} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

export function BranchSection({
  branch,
  count,
  render,
}: {
  branch: TreeBranch<Row>;
  count: number;
  render: RenderProps;
}) {
  return (
    <section aria-label={branch.label} className="px-3 py-2">
      <h3
        className={`mb-1 inline-flex items-center gap-2 rounded-md border px-2 py-0.5 text-sm font-semibold ${SIDE_STYLES[branch.side]}`}
      >
        {branch.label}
        <span className="text-xs font-normal">{count}</span>
      </h3>
      <RootList roots={branch.roots} render={render} />
    </section>
  );
}
