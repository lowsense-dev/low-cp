import { useEffect, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { AvailableModel } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Checkbox, Input, Spinner } from "./ui";

/** Checkbox list of models with search, select all / deselect all / invert. */
export function ModelPicker({ models, loading, selected, onChange }: { models: AvailableModel[]; loading: boolean; selected: Set<string>; onChange: (next: Set<string>) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" focuses the search box unless the user is already typing in a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return models;
    // A mask with * / ? matches the whole model id (e.g. "*:free"); plain text stays a substring search.
    if (!q.includes("*") && !q.includes("?")) return models.filter((m) => m.id.toLowerCase().includes(q) || m.owned_by?.toLowerCase().includes(q));
    const mask = new RegExp(`^${q.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`);
    return models.filter((m) => mask.test(m.id.toLowerCase()));
  }, [models, query]);

  const groups = useMemo(() => {
    const map = new Map<string, AvailableModel[]>();
    for (const m of visible) {
      const owner = m.owned_by || "–";
      map.set(owner, [...(map.get(owner) ?? []), m]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [visible]);

  // Bulk buttons act on the visible (filtered) list only.
  const apply = (fn: (id: string, isOn: boolean) => boolean) => {
    const next = new Set(selected);
    for (const m of visible) {
      if (fn(m.id, next.has(m.id))) next.add(m.id);
      else next.delete(m.id);
    }
    onChange(next);
  };

  const toggle = (id: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    onChange(next);
  };

  const count = models.filter((m) => selected.has(m.id)).length;

  return (
    <div className="space-y-2">
      <div className="space-y-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
          <Input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("access.modelsSearch")} className="h-8 pl-9 text-xs" aria-label={t("access.modelsSearch")} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button size="sm" onClick={() => apply(() => true)}>
            {t("access.selectAll")}
          </Button>
          <Button size="sm" onClick={() => apply(() => false)}>
            {t("access.deselectAll")}
          </Button>
          <Button size="sm" onClick={() => apply((_, isOn) => !isOn)}>
            {t("access.invert")}
          </Button>
          <span className="ml-auto text-xs text-muted">{t("access.selectedCount", { n: count, total: models.length })}</span>
        </div>
        {query.trim() && <p className="text-2xs text-faint">{t("access.filteredNote")}</p>}
      </div>
      <div className="max-h-64 overflow-y-auto">
        {loading ? (
          <div className="flex justify-center py-6">
            <Spinner />
          </div>
        ) : groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-faint">{t("access.noModels")}</p>
        ) : (
          groups.map(([owner, list]) => (
            <div key={owner} className="mb-1">
              {owner !== "–" && (
                <div className="sticky top-0 z-10 flex items-baseline justify-between bg-surface px-2 pt-2 pb-1 text-2xs font-medium text-faint">
                  <span>{owner}</span>
                  <span className="tabular-nums">{list.length}</span>
                </div>
              )}
              {list.map((m) => (
                <label key={m.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 hover:bg-surface-2">
                  <Checkbox label={m.id} checked={selected.has(m.id)} onChange={(v) => toggle(m.id, v)} />
                  <span className="truncate text-xs">{m.id}</span>
                </label>
              ))}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
