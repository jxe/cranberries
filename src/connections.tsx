import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Data, Entity } from "./model";

export type ConnectionStrength = "Primary" | "Supporting" | "Unmapped";
export type ConnectionViewOptions = {
  label?: string;
  groupCollection: string;
  goalCollection?: string;
  children?: {
    collection: string;
    parentField: string;
    memberField: string;
    linkEntries?: boolean;
    label?: string;
    detailFields?: string[];
  };
  memberField: string;
  detailFields?: string[];
  entryShortNameField?: string;
  entryDescriptionField?: string;
  unassignedField?: string;
  unassignedLabel?: string;
  groupDetailFields?: string[];
  entryOrder?: { field: string; values: string[] };
  foldedEntryStatus?: string;
  goals: {
    id: string;
    label: string;
    title: string;
    projects?: Record<string, ConnectionStrength>;
    projectField?: string;
  }[];
};
export function connectionGoals(options: ConnectionViewOptions, data: Data) {
  if (!options.goalCollection) return options.goals;
  return options.goals.map((goal) => {
    const row = data[options.goalCollection!]?.find(
      (row) => row.id === goal.id,
    );
    return row
      ? {
          ...goal,
          label: String(row.name),
          title: String(row.description ?? goal.title),
        }
      : goal;
  });
}
export const childConnectionId = (id: string) => `child:${id}`;
export function connectionHierarchy(
  options: ConnectionViewOptions,
  data: Data,
  main: string,
) {
  const parents = data[options.groupCollection] ?? [];
  const children = options.children
    ? (data[options.children.collection] ?? [])
    : [];
  const childRecords = new Map(
    children.map((row) => [childConnectionId(row.id), row]),
  );
  const nodes: Entity[] = [
    ...parents,
    ...children.map((row): Entity => ({
      ...row,
      id: childConnectionId(row.id),
    })),
  ];
  const entries: Entity[] = (data[main] ?? []).map((row): Entity => {
    if (!options.children || options.children.linkEntries === false) return row;
    const linkedChildren = members(row, options.children.memberField).flatMap(
      (id) => {
        const child = childRecords.get(childConnectionId(id));
        return child
          ? [
              childConnectionId(id),
              ...members(child, options.children!.parentField),
            ]
          : [];
      },
    );
    return {
      ...row,
      [options.memberField]: [
        ...new Set([...members(row, options.memberField), ...linkedChildren]),
      ],
    };
  });
  return { parents, children, childRecords, nodes, entries };
}
export function connectionStrength(
  goal: ConnectionViewOptions["goals"][number],
  project: Entity,
): ConnectionStrength {
  const value = goal.projectField
    ? project[goal.projectField]
    : goal.projects?.[project.id];
  return value === "Primary" || value === "Supporting" ? value : "Unmapped";
}
export type WireEnd = {
  type: "goal" | "project" | "entry";
  id: string;
  side?: "goals" | "entries";
};
export function connectionEnds(a: WireEnd, b: WireEnd) {
  if (a.type === b.type) return null;
  const project = a.type === "project" ? a : b.type === "project" ? b : null;
  if (!project) return null;
  const other = a === project ? b : a;
  if (other.type === "goal" && project.side !== "entries")
    return { kind: "goal" as const, goalId: other.id, projectId: project.id };
  if (other.type === "entry" && project.side !== "goals")
    return { kind: "entry" as const, entryId: other.id, projectId: project.id };
  return null;
}
type Wire = {
  source: WireEnd;
  startX: number;
  startY: number;
  x: number;
  y: number;
};
type TubeMenu = {
  goalId?: string;
  entryId?: string;
  projectId: string;
  x: number;
  y: number;
};
type BandPath = {
  d: string;
  strength: string;
  active: boolean;
  goalId?: string;
  projectId?: string;
  entryId?: string;
};
type Selection = { type: "goal" | "project" | "entry"; id: string } | null;
type Props = {
  options: ConnectionViewOptions;
  data: Data;
  main: string;
  entryLabel: string;
  groupLabel: string;
  readOnly: boolean;
  entryFixed: boolean;
  groupFixed: boolean;
  fields: string[];
  renderName(type: string, row: Entity, field?: string): ReactNode;
  renderField(row: Entity, name: string): ReactNode;
  renderActions(type: string, row: Entity): ReactNode;
  canEdit(type: string, row: Entity): boolean;
  onSetConnection(row: Entity, field: string, value: ConnectionStrength): void;
  onSetMembership(entry: Entity, projectId: string, connected: boolean): void;
  onSetChildMembership?(
    entry: Entity,
    childId: string,
    connected: boolean,
  ): void;
  renderChildParents?(child: Entity): ReactNode;
  onCreate(type: string, name: string, project?: string): string;
};
const members = (row: Entity, field: string): string[] =>
  Array.isArray(row[field]) ? (row[field] as string[]) : [];

export function sortConnectionProjects(
  projects: Entity[],
  goal?: ConnectionViewOptions["goals"][number],
) {
  if (!goal) return projects;
  const rank = { Primary: 0, Supporting: 1, Unmapped: 2 };
  return [...projects].sort(
    (a, b) =>
      rank[connectionStrength(goal, a)] - rank[connectionStrength(goal, b)],
  );
}
export function primaryGoalEntryIds(
  entries: Entity[],
  projects: Entity[],
  memberField: string,
  goal: ConnectionViewOptions["goals"][number],
) {
  const primaryProjects = new Set(
    projects
      .filter((p) => connectionStrength(goal, p) === "Primary")
      .map((p) => p.id),
  );
  return new Set(
    entries
      .filter((e) =>
        members(e, memberField).some((id) => primaryProjects.has(id)),
      )
      .map((e) => e.id),
  );
}
export function sortConnectionEntries(
  entries: Entity[],
  projects: Entity[],
  options: ConnectionViewOptions,
  selection: Selection,
  orderByStatus = false,
) {
  const goal =
    selection?.type === "goal"
      ? options.goals.find((g) => g.id === selection.id)
      : undefined;
  const byProject = new Map(projects.map((p) => [p.id, p]));
  const strengthRank = { Primary: 0, Supporting: 2, Unmapped: 2 };
  const relevance = (entry: Entity) => {
    const ids = members(entry, options.memberField);
    if (selection?.type === "project")
      return ids.includes(selection.id) ? 0 : 2;
    if (selection?.type === "goal")
      return Math.min(
        2,
        ...ids.map((id) => {
          const p = byProject.get(id);
          return goal && p ? strengthRank[connectionStrength(goal, p)] : 2;
        }),
      );
    if (selection?.type === "entry") return entry.id === selection.id ? 0 : 2;
    return 0;
  };
  const status = (entry: Entity) => {
    const order = options.entryOrder;
    if (!order) return 0;
    const index = order.values.indexOf(String(entry[order.field]));
    return index < 0 ? order.values.length : index;
  };
  const useStatus =
    orderByStatus ||
    selection?.type === "goal" ||
    selection?.type === "project";
  return [...entries].sort(
    (a, b) =>
      relevance(a) - relevance(b) ||
      (useStatus && (orderByStatus || relevance(a) < 2)
        ? status(a) - status(b)
        : 0) ||
      String(
        (options.entryShortNameField && a[options.entryShortNameField]) ||
          a.name,
      ).localeCompare(
        String(
          (options.entryShortNameField && b[options.entryShortNameField]) ||
            b.name,
        ),
      ),
  );
}
function AddRecord({
  label,
  onAdd,
}: {
  label: string;
  onAdd(name: string): void;
}) {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);
  if (!adding)
    return (
      <button
        className="dv-band-add-toggle"
        aria-label={`Add ${label}`}
        title={`Add ${label}`}
        onClick={() => setAdding(true)}
      >
        +
      </button>
    );
  return (
    <form
      className="dv-band-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onAdd(name.trim());
        setName("");
        setAdding(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setName("");
          setAdding(false);
        }
      }}
      onBlur={(e) => {
        if (!name.trim() && !e.currentTarget.contains(e.relatedTarget))
          setAdding(false);
      }}
    >
      <input
        autoFocus
        aria-label={`New ${label} name`}
        placeholder={`New ${label}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <button type="submit" disabled={!name.trim()}>
        Add
      </button>
    </form>
  );
}

export function ConnectionEditor({
  options: inputOptions,
  data,
  main,
  entryLabel,
  groupLabel,
  readOnly,
  entryFixed,
  groupFixed,
  fields,
  renderName,
  renderField,
  renderActions,
  canEdit,
  onSetConnection,
  onSetMembership: setGroupMembership,
  onSetChildMembership,
  renderChildParents,
  onCreate,
}: Props) {
  const options = useMemo(
    () => ({ ...inputOptions, goals: connectionGoals(inputOptions, data) }),
    [inputOptions, data],
  );
  const hierarchy = useMemo(
    () => connectionHierarchy(options, data, main),
    [options, data, main],
  );
  const {
    nodes: projects,
    entries,
    parents,
    children,
    childRecords,
  } = hierarchy;
  const childParents = (id: string) =>
    options.children && childRecords.has(id)
      ? members(childRecords.get(id)!, options.children.parentField)
      : [];
  const onSetMembership = (
    entry: Entity,
    nodeId: string,
    connected: boolean,
  ) => {
    const child = childRecords.get(nodeId);
    if (child) onSetChildMembership?.(entry, child.id, connected);
    else setGroupMembership(entry, nodeId, connected);
  };
  const directMember = (entry: Entity, nodeId: string) => {
    const source = data[main].find((row) => row.id === entry.id)!;
    const child = childRecords.get(nodeId);
    return child && options.children
      ? options.children.linkEntries !== false &&
          members(source, options.children.memberField).includes(child.id)
      : members(source, options.memberField).includes(nodeId);
  };
  const [selection, setSelection] = useState<Selection>(() =>
    projects[0] ? { type: "project", id: projects[0].id } : null,
  );
  const [onlyUnassigned, setOnlyUnassigned] = useState(false);
  const [entryStatus, setEntryStatus] = useState("");
  const [showFoldedEntries, setShowFoldedEntries] = useState(false);
  const [expandedParents, setExpandedParents] = useState<Set<string>>(
    () => new Set(),
  );
  const unassignedEntries = options.unassignedField
    ? entries.filter((e) => members(e, options.unassignedField!).length === 0)
    : [];
  const statusFilter = options.entryOrder;
  const eligibleEntries = onlyUnassigned ? unassignedEntries : entries;
  const statusEntries =
    entryStatus && statusFilter
      ? eligibleEntries.filter(
          (entry) => entry[statusFilter.field] === entryStatus,
        )
      : eligibleEntries;
  const foldedStatus =
    !entryStatus && statusFilter ? options.foldedEntryStatus : undefined;
  const isFoldedStatus = (entry: Entity) =>
    statusFilter &&
    foldedStatus !== undefined &&
    entry[statusFilter.field] === foldedStatus;
  const foldableCount = statusEntries.filter(isFoldedStatus).length;
  const hasFoldedEntries = foldableCount > 0 && !showFoldedEntries;
  const visibleEntries = hasFoldedEntries
    ? statusEntries.filter((entry) => !isFoldedStatus(entry))
    : statusEntries;
  const [paths, setPaths] = useState<BandPath[]>([]);
  const [tubeMenu, setTubeMenu] = useState<TubeMenu | null>(null);
  const [wire, setWire] = useState<Wire | null>(null);
  const wireRef = useRef<Wire | null>(null);
  const wirePointer = useRef<{
    id: number;
    moved: boolean;
    x: number;
    y: number;
  } | null>(null);
  const tubeMenuRef = useRef<HTMLDivElement>(null);
  const putWire = (next: Wire | null) => {
    wireRef.current = next;
    setWire(next);
  };
  const portEnd = (el: Element | null): WireEnd | null => {
    const node = el?.closest<HTMLElement>("[data-band-node]");
    const key = node?.dataset.bandNode;
    if (key?.startsWith("goal:")) return { type: "goal", id: key.slice(5) };
    if (key?.startsWith("project:"))
      return {
        type: "project",
        id: key.slice(8),
        side: el?.closest<HTMLElement>("[data-port-side]")?.dataset
          .portSide as WireEnd["side"],
      };
    if (key?.startsWith("entry:")) return { type: "entry", id: key.slice(6) };
    return null;
  };
  const editablePair = (a: WireEnd, b: WireEnd) => {
    const ends = connectionEnds(a, b);
    if (!ends) return null;
    const project = projects.find((p) => p.id === ends.projectId);
    if (!project) return null;
    if (ends.kind === "entry") {
      if (
        options.children?.linkEntries === false &&
        childRecords.has(project.id)
      )
        return null;
      const entry = entries.find((e) => e.id === ends.entryId);
      return entry && canEdit(main, entry)
        ? { kind: "entry" as const, entry, project }
        : null;
    }
    if (childRecords.has(project.id)) return null;
    const goal = options.goals.find((g) => g.id === ends.goalId);
    return goal?.projectField && canEdit(options.groupCollection, project)
      ? { kind: "goal" as const, goal, project }
      : null;
  };
  const finishWire = (target: WireEnd | null, x: number, y: number) => {
    const source = wireRef.current?.source;
    putWire(null);
    const pair = source && target ? editablePair(source, target) : null;
    if (!pair) return;
    if (pair.kind === "entry") {
      onSetMembership(pair.entry, pair.project.id, true);
      setSelection({ type: "entry", id: pair.entry.id });
      return;
    }
    if (connectionStrength(pair.goal, pair.project) === "Unmapped")
      onSetConnection(pair.project, pair.goal.projectField!, "Supporting");
    setSelection({ type: "project", id: pair.project.id });
    setTubeMenu({ goalId: pair.goal.id, projectId: pair.project.id, x, y });
  };
  const startWire = (source: WireEnd, el: HTMLElement) => {
    const port = el.getBoundingClientRect(),
      box = stage.current!.getBoundingClientRect();
    putWire({
      source,
      startX: port.left + port.width / 2 - box.left,
      startY: port.top + port.height / 2 - box.top,
      x: port.left + port.width / 2 - box.left,
      y: port.top + port.height / 2 - box.top,
    });
    setTubeMenu(null);
  };
  const port = (end: WireEnd, label: string, disabled: boolean) =>
    !readOnly && (
      <button
        className={`dv-band-port dv-band-port-${end.type}${end.side === "entries" ? " dv-band-port-output" : ""}`}
        data-port-side={end.side}
        aria-label={label}
        title={label}
        disabled={disabled}
        aria-pressed={
          wire?.source.type === end.type &&
          wire.source.id === end.id &&
          wire.source.side === end.side
        }
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          if (wireRef.current) return;
          startWire(end, e.currentTarget);
          wirePointer.current = {
            id: e.pointerId,
            moved: false,
            x: e.clientX,
            y: e.clientY,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onClick={(e) => {
          if (suppress.current) return;
          const source = wireRef.current?.source;
          if (
            source &&
            (source.type !== end.type ||
              source.id !== end.id ||
              source.side !== end.side)
          )
            finishWire(end, e.clientX, e.clientY);
          else if (!source) startWire(end, e.currentTarget);
        }}
      >
        <span aria-hidden="true">○</span>
      </button>
    );
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (!(e.target instanceof Element)) return;
      if (!e.target.closest("[data-tube-menu],.dv-band-hit")) setTubeMenu(null);
      if (wireRef.current && !e.target.closest(".dv-band-port")) putWire(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTubeMenu(null);
        putWire(null);
        wirePointer.current = null;
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  useEffect(() => {
    if (tubeMenu)
      tubeMenuRef.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus({ preventScroll: true });
  }, [tubeMenu]);
  const stage = useRef<HTMLDivElement>(null);
  const suppress = useRef(false);
  const activeProjects = new Set<string>(),
    activeGoals = new Set<string>(),
    activeEntries = new Set<string>();
  if (!selection) {
    projects.forEach((p) => activeProjects.add(p.id));
    options.goals.forEach((g) => activeGoals.add(g.id));
    entries.forEach((e) => activeEntries.add(e.id));
  } else {
    if (selection.type === "project") {
      activeProjects.add(selection.id);
      if (childRecords.has(selection.id))
        childParents(selection.id).forEach((id) => activeProjects.add(id));
      else
        childRecords.forEach((child, id) => {
          if (childParents(id).includes(selection.id)) activeProjects.add(id);
        });
    }
    if (selection.type === "goal") {
      const goal = options.goals.find((g) => g.id === selection.id);
      projects.forEach((p) => {
        const strength = goal ? connectionStrength(goal, p) : "Unmapped";
        if (strength && strength !== "Unmapped") activeProjects.add(p.id);
      });
    }
    if (selection.type === "entry")
      entries.find((e) => e.id === selection.id) &&
        members(
          entries.find((e) => e.id === selection.id)!,
          options.memberField,
        ).forEach((id) => activeProjects.add(id));
    if (selection.type === "goal")
      childRecords.forEach((child, id) => {
        if (childParents(id).some((parent) => activeProjects.has(parent)))
          activeProjects.add(id);
      });
    options.goals.forEach((g) => {
      if (
        projects.some(
          (p) =>
            activeProjects.has(p.id) && connectionStrength(g, p) !== "Unmapped",
        )
      )
        activeGoals.add(g.id);
    });
    entries.forEach((e) => {
      if (
        selection.type === "project" && childRecords.has(selection.id)
          ? members(e, options.memberField).includes(selection.id)
          : members(e, options.memberField).some((id) => activeProjects.has(id))
      )
        activeEntries.add(e.id);
    });
    if (selection.type === "goal") {
      activeGoals.clear();
      activeGoals.add(selection.id);
      activeEntries.clear();
      const goal = options.goals.find((g) => g.id === selection.id);
      if (goal)
        primaryGoalEntryIds(
          entries,
          projects,
          options.memberField,
          goal,
        ).forEach((id) => activeEntries.add(id));
    }
    if (selection.type === "entry") {
      activeEntries.clear();
      activeEntries.add(selection.id);
    }
  }
  const selectedProject =
    selection?.type === "project"
      ? projects.find((p) => p.id === selection.id)
      : undefined;
  const sortedParents = sortConnectionProjects(
    parents,
    selection?.type === "goal"
      ? options.goals.find((g) => g.id === selection.id)
      : undefined,
  );
  const parentForChild = (id: string) =>
    sortedParents.find((p) => childParents(id).includes(p.id))?.id;
  const sortedProjects = options.children
    ? [
        ...sortedParents.flatMap((parent) => [
          parent,
          ...(expandedParents.has(parent.id)
            ? projects.filter(
                (node) =>
                  childRecords.has(node.id) &&
                  parentForChild(node.id) === parent.id,
              )
            : []),
        ]),
        ...projects.filter(
          (node) => childRecords.has(node.id) && !parentForChild(node.id),
        ),
      ]
    : sortedParents;
  const selectBox = (
    type: NonNullable<Selection>["type"],
    id: string,
    e: { target: EventTarget },
  ) => {
    if (
      !(e.target instanceof Element) ||
      e.target.closest(
        'button,input,select,textarea,a,label,[role="textbox"],[data-menu],[data-band-text]',
      )
    )
      return;
    choose(type, id);
  };
  const sortedEntries = sortConnectionEntries(
    visibleEntries,
    projects,
    options,
    selection,
    onlyUnassigned,
  );
  const entryList = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (entryList.current) entryList.current.scrollTop = 0;
  }, [
    selection?.type,
    selection?.id,
    onlyUnassigned,
    entryStatus,
    hasFoldedEntries,
  ]);
  const choose = (type: NonNullable<Selection>["type"], id: string) => {
    if (!suppress.current) {
      putWire(null);
      setTubeMenu(null);
      setSelection((current) =>
        current?.type === type && current.id === id ? null : { type, id },
      );
    }
  };
  const className = (
    type: NonNullable<Selection>["type"],
    id: string,
    related: boolean,
  ) =>
    `dv-band-node dv-band-${type}${selection?.type === type && selection.id === id ? " selected" : related ? " related" : " dim"}`;
  useEffect(() => {
    if (
      selection &&
      ((selection.type === "project" &&
        !projects.some((p) => p.id === selection.id)) ||
        (selection.type === "entry" &&
          !visibleEntries.some((e) => e.id === selection.id)))
    )
      setSelection(null);
  }, [
    data,
    selection,
    projects,
    entries,
    onlyUnassigned,
    entryStatus,
    hasFoldedEntries,
  ]);

  useLayoutEffect(() => {
    const root = stage.current!;
    let raf = 0;
    const draw = () => {
      const box = root.getBoundingClientRect();
      const nodes = new Map<
        string,
        { x: number; right: number; y: number; visible: boolean }
      >();
      root.querySelectorAll<HTMLElement>("[data-band-node]").forEach((el) => {
        const rect = el.getBoundingClientRect(),
          list = el.closest(".dv-band-list")!.getBoundingClientRect();
        nodes.set(el.dataset.bandNode!, {
          x: rect.left - box.left,
          right: rect.right - box.left,
          y: rect.top + rect.height / 2 - box.top,
          visible:
            rect.top + rect.height / 2 >= list.top &&
            rect.top + rect.height / 2 <= list.bottom,
        });
      });
      const next: typeof paths = [];
      const connect = (
        from: string,
        to: string,
        strength: string,
        active: boolean,
        goalId?: string,
        projectId?: string,
        entryId?: string,
      ) => {
        const a = nodes.get(from),
          b = nodes.get(to);
        if (!a?.visible || !b?.visible) return;
        const control = Math.max(35, (b.x - a.right) * 0.55);
        next.push({
          d: `M ${a.right - 8} ${a.y} C ${a.right + control} ${a.y}, ${b.x - control} ${b.y}, ${b.x + 8} ${b.y}`,
          strength,
          active,
          goalId,
          projectId,
          entryId,
        });
      };
      projects.forEach((p) => {
        options.goals.forEach((g) => {
          const strength = connectionStrength(g, p);
          if (strength && strength !== "Unmapped")
            connect(
              `goal:${g.id}`,
              `project:${p.id}`,
              strength,
              activeProjects.has(p.id) && activeGoals.has(g.id),
              g.id,
              p.id,
            );
        });
        entries.forEach((e) => {
          if (directMember(e, p.id))
            connect(
              `project:${p.id}`,
              `entry:${e.id}`,
              "Supporting",
              activeProjects.has(p.id) &&
                activeEntries.has(e.id) &&
                (selection?.type !== "goal" ||
                  connectionStrength(
                    options.goals.find((g) => g.id === selection.id)!,
                    p,
                  ) === "Primary" ||
                  (childRecords.has(p.id) &&
                    childParents(p.id).some((id) => {
                      const parent = parents.find((parent) => parent.id === id);
                      return (
                        parent &&
                        connectionStrength(
                          options.goals.find((g) => g.id === selection.id)!,
                          parent,
                        ) === "Primary"
                      );
                    }))),
              undefined,
              p.id,
              e.id,
            );
        });
      });
      setPaths(next);
    };
    const schedule = () => {
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          draw();
        });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(root);
    root
      .querySelectorAll("[data-band-node]")
      .forEach((el) => observer.observe(el));
    root.addEventListener("scroll", schedule, true);
    draw();
    return () => {
      observer.disconnect();
      root.removeEventListener("scroll", schedule, true);
      cancelAnimationFrame(raf);
    };
  }, [
    data,
    options,
    selection,
    onlyUnassigned,
    entryStatus,
    hasFoldedEntries,
    expandedParents,
  ]);

  return (
    <div className="dv-band-view">
      <div className="dv-band-scroll">
        <div
          className="dv-band-stage"
          ref={stage}
          onPointerMove={(e) => {
            if (wireRef.current) {
              const box = stage.current!.getBoundingClientRect();
              const pointer = wirePointer.current;
              if (
                pointer &&
                Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) > 4
              )
                pointer.moved = true;
              putWire({
                ...wireRef.current,
                x: e.clientX - box.left,
                y: e.clientY - box.top,
              });
              return;
            }
          }}
          onPointerUp={(e) => {
            const pointer = wirePointer.current;
            wirePointer.current = null;
            if (pointer?.moved) {
              suppress.current = true;
              finishWire(
                portEnd(document.elementFromPoint(e.clientX, e.clientY)),
                e.clientX,
                e.clientY,
              );
              setTimeout(() => {
                suppress.current = false;
              }, 80);
            }
          }}
          onPointerCancel={() => {
            wirePointer.current = null;
            putWire(null);
          }}
        >
          <svg
            className="dv-band-lines"
            role="group"
            aria-label="Connection tubes"
          >
            {paths.map((p, i) => {
              const goal = options.goals.find((g) => g.id === p.goalId);
              const project = projects.find((row) => row.id === p.projectId);
              const entry = entries.find((row) => row.id === p.entryId);
              const editable =
                !!project &&
                (entry
                  ? canEdit(main, entry)
                  : !!goal?.projectField &&
                    canEdit(options.groupCollection, project));
              const openTube = (x: number, y: number) => {
                if (!editable || !project) return;
                putWire(null);
                setTubeMenu({
                  goalId: goal?.id,
                  entryId: entry?.id,
                  projectId: project.id,
                  x,
                  y,
                });
              };
              return (
                <g key={p.goalId ? `${p.goalId}:${p.projectId}` : `entry-${i}`}>
                  <path
                    aria-hidden="true"
                    d={p.d}
                    fill="none"
                    stroke={p.strength === "Primary" ? "#333" : "#999"}
                    strokeWidth={p.strength === "Primary" ? 4 : 2.5}
                    opacity={p.active ? 0.65 : 0.08}
                  />
                  {editable && (
                    <path
                      className="dv-band-hit"
                      d={p.d}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={18}
                      role="button"
                      tabIndex={0}
                      aria-label={
                        entry
                          ? `${project!.name} → ${entry.name}`
                          : `${goal!.label} → ${project!.name}: ${p.strength}`
                      }
                      onClick={(e) => openTube(e.clientX, e.clientY)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          const r = e.currentTarget.getBoundingClientRect();
                          openTube(r.x + r.width / 2, r.y + r.height / 2);
                        }
                      }}
                    />
                  )}
                </g>
              );
            })}
            {wire && (
              <path
                className="dv-band-wire"
                d={`M ${wire.startX} ${wire.startY} C ${wire.startX + (wire.x - wire.startX) * 0.5} ${wire.startY}, ${wire.x - (wire.x - wire.startX) * 0.5} ${wire.y}, ${wire.x} ${wire.y}`}
                fill="none"
                stroke="#777"
                strokeWidth={3}
              />
            )}
          </svg>
          <div className="dv-band-column">
            <h2>Goals</h2>
            <div className="dv-band-list">
              {options.goals.map((g) => {
                const row =
                  options.goalCollection &&
                  data[options.goalCollection]?.find((row) => row.id === g.id);
                const editable =
                  !!row &&
                  !!options.goalCollection &&
                  !readOnly &&
                  canEdit(options.goalCollection, row);
                return (
                  <div
                    key={g.id}
                    data-band-node={`goal:${g.id}`}
                    className={className("goal", g.id, activeGoals.has(g.id))}
                    onClick={(e) => selectBox("goal", g.id, e)}
                  >
                    {g.projectField &&
                      port(
                        { type: "goal", id: g.id },
                        `Connect ${g.label} to a ${groupLabel}`,
                        false,
                      )}
                    <button
                      type="button"
                      className="dv-band-box-select"
                      aria-label={`Select ${g.label}`}
                      aria-pressed={
                        selection?.type === "goal" && selection.id === g.id
                      }
                      onClick={() => choose("goal", g.id)}
                    />
                    <strong className="dv-band-goal-title" data-band-text>
                      {editable
                        ? renderName(options.goalCollection!, row!, "name")
                        : g.label}
                    </strong>
                    <small className="dv-band-goal-description" data-band-text>
                      {editable
                        ? renderName(
                            options.goalCollection!,
                            row!,
                            "description",
                          )
                        : g.title}
                    </small>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="dv-band-column">
            <h2>
              {options.children
                ? "Categories & initiatives"
                : `${groupLabel[0].toUpperCase() + groupLabel.slice(1)}s`}
            </h2>
            <div
              className={`dv-band-list${options.children ? " dv-band-hierarchy" : ""}`}
            >
              {sortedProjects.map((p) => {
                const child = childRecords.get(p.id);
                const type =
                  child && options.children
                    ? options.children.collection
                    : options.groupCollection;
                const source = child || p;
                const hasChildren =
                  !child &&
                  children.some(
                    (row) => parentForChild(childConnectionId(row.id)) === p.id,
                  );
                const expanded = expandedParents.has(p.id);
                const firstUnassigned =
                  child &&
                  !parentForChild(p.id) &&
                  sortedProjects.find(
                    (node) =>
                      childRecords.has(node.id) && !parentForChild(node.id),
                  )?.id === p.id;
                return (
                  <Fragment key={p.id}>
                    {firstUnassigned && (
                      <div className="dv-band-unassigned-label">
                        Unassigned initiatives
                      </div>
                    )}
                    <div
                      key={p.id}
                      data-band-node={`project:${p.id}`}
                      className={`${className("project", p.id, activeProjects.has(p.id))}${options.children ? (child ? " dv-band-child" : " dv-band-parent") : ""}`}
                      onClick={(e) => selectBox("project", p.id, e)}
                    >
                      {!child &&
                        options.goals.some((g) => g.projectField) &&
                        port(
                          { type: "project", id: p.id, side: "goals" },
                          `Connect ${p.name} to a goal`,
                          !canEdit(options.groupCollection, p),
                        )}
                      <button
                        type="button"
                        className="dv-band-box-select"
                        aria-label={`Select ${p.name}`}
                        aria-pressed={
                          selection?.type === "project" && selection.id === p.id
                        }
                        onClick={() => choose("project", p.id)}
                      />
                      {hasChildren && (
                        <button
                          type="button"
                          className="dv-band-disclosure"
                          aria-label={`${expanded ? "Collapse" : "Expand"} ${p.name}`}
                          aria-expanded={expanded}
                          onClick={() => {
                            putWire(null);
                            setTubeMenu(null);
                            if (
                              expanded &&
                              selectedProject &&
                              parentForChild(selectedProject.id) === p.id
                            )
                              setSelection({ type: "project", id: p.id });
                            setExpandedParents((current) => {
                              const next = new Set(current);
                              if (next.has(p.id)) next.delete(p.id);
                              else next.add(p.id);
                              return next;
                            });
                          }}
                        >
                          <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                        </button>
                      )}
                      <div className="dv-band-name" title={String(p.name)}>
                        {renderName(type, source)}
                      </div>
                      {child && renderChildParents && (
                        <div className="dv-band-child-parents">
                          {renderChildParents(child)}
                        </div>
                      )}
                      {renderActions(type, source)}
                      {(!child || options.children?.linkEntries !== false) &&
                        port(
                          { type: "project", id: p.id, side: "entries" },
                          `Connect ${p.name} to an ${entryLabel}`,
                          !entries.some((e) => canEdit(main, e)),
                        )}
                    </div>
                  </Fragment>
                );
              })}
            </div>
            {options.children && !readOnly && (
              <AddRecord
                label={options.children.label || "initiative"}
                onAdd={(name) => {
                  const parentId =
                    selectedProject &&
                    (childRecords.has(selectedProject.id)
                      ? parentForChild(selectedProject.id)
                      : selectedProject.id);
                  if (parentId)
                    setExpandedParents(
                      (current) => new Set([...current, parentId]),
                    );
                  setSelection({
                    type: "project",
                    id: childConnectionId(
                      onCreate(options.children!.collection, name, parentId),
                    ),
                  });
                }}
              />
            )}
            {!options.children && !readOnly && !groupFixed && (
              <AddRecord
                label={groupLabel}
                onAdd={(name) =>
                  setSelection({
                    type: "project",
                    id: onCreate(options.groupCollection, name),
                  })
                }
              />
            )}
          </div>
          <div className="dv-band-column">
            <h2>
              {entryLabel[0].toUpperCase() + entryLabel.slice(1)}s ·{" "}
              {onlyUnassigned || entryStatus || hasFoldedEntries
                ? `${visibleEntries.length} / ${entries.length}`
                : entries.length}
              {statusFilter && (
                <select
                  className="dv-band-filter"
                  aria-label={`Filter ${entryLabel}s by status`}
                  value={entryStatus}
                  onChange={(event) => {
                    setEntryStatus(event.target.value);
                    setTubeMenu(null);
                    putWire(null);
                  }}
                >
                  <option value="">All statuses</option>
                  {statusFilter.values.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              )}
              {options.unassignedField && (
                <button
                  type="button"
                  className="dv-band-filter"
                  aria-pressed={onlyUnassigned}
                  onClick={() => {
                    setOnlyUnassigned((value) => !value);
                    setSelection(null);
                    setTubeMenu(null);
                    putWire(null);
                  }}
                >
                  {options.unassignedLabel || "Unassigned"} (
                  {unassignedEntries.length})
                </button>
              )}
              {foldableCount > 0 && (
                <button
                  type="button"
                  className="dv-band-filter"
                  aria-expanded={showFoldedEntries}
                  onClick={() => {
                    setShowFoldedEntries((value) => !value);
                    setTubeMenu(null);
                    putWire(null);
                  }}
                >
                  {showFoldedEntries ? "▾ Hide" : "▸ Show"} {foldableCount}{" "}
                  {foldedStatus}
                </button>
              )}
            </h2>
            <div className="dv-band-list" ref={entryList}>
              {(onlyUnassigned || entryStatus) && !statusEntries.length && (
                <p className="dv-band-filter-empty">
                  {entryStatus
                    ? `No ${entryLabel}s match the filters.`
                    : `All ${entryLabel}s have a royal lead.`}
                </p>
              )}
              {sortedEntries.map((e) => (
                <div
                  key={e.id}
                  data-band-node={`entry:${e.id}`}
                  className={className("entry", e.id, activeEntries.has(e.id))}
                  onClick={(event) => selectBox("entry", e.id, event)}
                >
                  {port(
                    { type: "entry", id: e.id },
                    `Connect ${e.name} to a ${groupLabel}`,
                    !canEdit(main, e),
                  )}
                  <button
                    type="button"
                    className="dv-band-box-select"
                    aria-label={`Select ${e.name}`}
                    aria-pressed={
                      selection?.type === "entry" && selection.id === e.id
                    }
                    onClick={() => choose("entry", e.id)}
                  />
                  <div className="dv-band-name">
                    {renderName(
                      main,
                      e,
                      options.entryShortNameField &&
                        String(e[options.entryShortNameField] || "").trim()
                        ? options.entryShortNameField
                        : "name",
                    )}
                  </div>
                  {options.entryShortNameField &&
                    String(e[options.entryShortNameField] || "").trim() &&
                    e[options.entryShortNameField] !== e.name && (
                      <div className="dv-band-description">
                        {renderName(main, e)}
                      </div>
                    )}
                  {options.entryDescriptionField &&
                    (String(e[options.entryDescriptionField] || "").trim() ||
                      (selection?.type === "entry" &&
                        selection.id === e.id)) && (
                      <div className="dv-band-description dv-band-entry-description">
                        {selection?.type === "entry" &&
                        selection.id === e.id ? (
                          renderField(e, options.entryDescriptionField)
                        ) : (
                          <span>
                            {String(e[options.entryDescriptionField] || "")
                              .split("\n")
                              .find((line) => line.trim())
                              ?.replace(/^- /, "")}
                          </span>
                        )}
                      </div>
                    )}
                  <div className="dv-band-fields">
                    {fields
                      .filter(
                        (f) =>
                          f !== options.entryDescriptionField &&
                          ((f !== options.memberField &&
                            f !== options.children?.memberField &&
                            f !== options.entryShortNameField &&
                            !options.detailFields?.includes(f)) ||
                            (selection?.type === "entry" &&
                              selection.id === e.id)),
                      )
                      .map((f) => (
                        <div
                          className={
                            options.detailFields?.includes(f) ||
                            f === options.entryShortNameField
                              ? "dv-band-field dv-band-detail"
                              : "dv-band-field"
                          }
                          key={f}
                        >
                          {(options.detailFields?.includes(f) ||
                            f === options.entryShortNameField) && (
                            <span className="dv-band-detail-label">
                              {f.replace(/([A-Z])/g, " $1")}
                            </span>
                          )}
                          {renderField(e, f)}
                        </div>
                      ))}
                  </div>
                  {renderActions(main, e)}
                </div>
              ))}
            </div>
            {!readOnly && !entryFixed && (
              <AddRecord
                label={entryLabel}
                onAdd={(name) =>
                  setSelection({
                    type: "entry",
                    id: onCreate(
                      main,
                      name,
                      selectedProject &&
                        (options.children?.linkEntries !== false ||
                          !childRecords.has(selectedProject.id))
                        ? selectedProject.id
                        : undefined,
                    ),
                  })
                }
              />
            )}
          </div>
        </div>
      </div>
      {tubeMenu &&
        (() => {
          const goal = options.goals.find((g) => g.id === tubeMenu.goalId);
          const project = projects.find((p) => p.id === tubeMenu.projectId);
          const entry = entries.find((e) => e.id === tubeMenu.entryId);
          if (entry && project && canEdit(main, entry))
            return (
              <div
                ref={tubeMenuRef}
                className="dv-band-tube-menu"
                data-tube-menu
                role="dialog"
                aria-label={`${project.name} → ${entry.name}`}
                style={{
                  left: Math.max(
                    8,
                    Math.min(tubeMenu.x, window.innerWidth - 240),
                  ),
                  top: Math.max(
                    8,
                    Math.min(tubeMenu.y, window.innerHeight - 130),
                  ),
                }}
              >
                <strong>
                  {String(project.name)} → {String(entry.name)}
                </strong>
                <button
                  className="dv-band-tube-remove"
                  onClick={() => {
                    onSetMembership(entry, project.id, false);
                    setTubeMenu(null);
                  }}
                >
                  Remove connection
                </button>
              </div>
            );
          if (
            !goal?.projectField ||
            !project ||
            !canEdit(options.groupCollection, project)
          )
            return null;
          const current = connectionStrength(goal, project);
          return (
            <div
              ref={tubeMenuRef}
              className="dv-band-tube-menu"
              data-tube-menu
              role="dialog"
              aria-label={`${goal.label} → ${project.name}`}
              style={{
                left: Math.max(
                  8,
                  Math.min(tubeMenu.x, window.innerWidth - 240),
                ),
                top: Math.max(
                  8,
                  Math.min(tubeMenu.y, window.innerHeight - 220),
                ),
              }}
            >
              <strong>
                {goal.label} → {String(project.name)}
              </strong>
              {(["Primary", "Supporting"] as const).map((strength) => (
                <button
                  key={strength}
                  aria-pressed={current === strength}
                  onClick={() => {
                    onSetConnection(project, goal.projectField!, strength);
                    setTubeMenu(null);
                  }}
                >
                  {strength}
                </button>
              ))}
              <button
                className="dv-band-tube-remove"
                onClick={() => {
                  onSetConnection(project, goal.projectField!, "Unmapped");
                  setTubeMenu(null);
                }}
              >
                Remove connection
              </button>
            </div>
          );
        })()}
    </div>
  );
}
