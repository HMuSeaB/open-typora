import type { DocumentRecord } from "./types";

export type TabCloseKind = "left" | "right" | "others" | "saved" | "all";
export type TabCloseDecision = "save" | "discard" | "cancel";

export function tabCloseTargets(
  documents: Pick<DocumentRecord, "id" | "path" | "content" | "savedContent">[],
  id: string,
  kind: TabCloseKind,
): string[] {
  const index = documents.findIndex(record => record.id === id);
  if (index < 0 && (kind === "left" || kind === "right")) return [];
  return documents
    .filter((record, at) =>
      kind === "left"
        ? at < index
        : kind === "right"
          ? at > index
          : kind === "others"
            ? record.id !== id
            : kind === "saved"
              ? !!record.path && record.content === record.savedContent
              : true,
    )
    .map(record => record.id);
}

export interface GroupedCloseResult<T extends Pick<DocumentRecord, "id" | "name" | "path" | "content" | "savedContent">> {
  committed: boolean;
  remaining: T[];
  closed: { id: string; name: string }[];
  nextActiveId: string;
}

/**
 * Resolve every dirty-document decision and save before removing any tabs.
 * Canceling any prompt or failing any save aborts the grouped close intact.
 */
export async function executeGroupedClose<
  T extends Pick<DocumentRecord, "id" | "name" | "path" | "content" | "savedContent">,
>(options: {
  documents: T[];
  activeId: string;
  targetIds: string[];
  confirmClose(name: string): Promise<TabCloseDecision>;
  save(record: T): Promise<boolean>;
  discard?(record: T): Promise<void>;
}): Promise<GroupedCloseResult<T>> {
  const targets = options.targetIds
    .map(id => options.documents.find(doc => doc.id === id))
    .filter((doc): doc is T => !!doc);
  if (!targets.length) {
    return {
      committed: false,
      remaining: [...options.documents],
      closed: [],
      nextActiveId: options.activeId,
    };
  }

  const decisions = new Map<string, TabCloseDecision>();
  for (const record of targets) {
    if (record.content === record.savedContent) continue;
    const decision = await options.confirmClose(record.name);
    if (decision === "cancel") {
      return {
        committed: false,
        remaining: [...options.documents],
        closed: [],
        nextActiveId: options.activeId,
      };
    }
    decisions.set(record.id, decision);
  }

  for (const record of targets) {
    if (decisions.get(record.id) !== "save") continue;
    const saved = await options.save(record);
    if (!saved) {
      return {
        committed: false,
        remaining: [...options.documents],
        closed: [],
        nextActiveId: options.activeId,
      };
    }
  }

  if (options.discard) {
    for (const record of targets) {
      if (decisions.get(record.id) === "discard" && record.path) {
        await options.discard(record);
      }
    }
  }

  const targetSet = new Set(targets.map(doc => doc.id));
  const remaining = options.documents.filter(doc => !targetSet.has(doc.id));
  const nextActiveId = remaining.some(doc => doc.id === options.activeId)
    ? options.activeId
    : remaining[0]?.id || "";
  return {
    committed: true,
    remaining,
    closed: targets.map(doc => ({ id: doc.id, name: doc.name })),
    nextActiveId,
  };
}
