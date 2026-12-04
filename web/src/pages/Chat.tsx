import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, MessageSquare, Plus, Send, Square } from "lucide-react";
import { streamChat, type AvailableModel, type ChatMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/util";
import { useAvailableModels } from "../lib/queries";
import { Button, Card, CopyButton, Empty, ErrorBox, Input, PageHeader, Spinner, Textarea, useNotify } from "../components/ui";

type Msg = {
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  error?: string;
  usage?: { in?: number; out?: number };
};

const MODEL_STORAGE = "lowcp.chat.model";

export function Chat() {
  const { t } = useI18n();
  const notify = useNotify();
  const modelsQuery = useAvailableModels();
  const models = useMemo(() => (modelsQuery.data ?? []).filter((m) => !m.disabled), [modelsQuery.data]);

  const [model, setModel] = useState(() => {
    try {
      return localStorage.getItem(MODEL_STORAGE) ?? "";
    } catch {
      return "";
    }
  });
  const [system, setSystem] = useState("");
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const pickModel = (value: string) => {
    setModel(value);
    try {
      localStorage.setItem(MODEL_STORAGE, value);
    } catch {
      /* storage unavailable: the choice lives for this session */
    }
  };

  const clear = () => {
    abort.current?.abort();
    setMessages([]);
  };

  const send = async () => {
    const text = input.trim();
    const id = model.trim();
    if (!text || busy) return;
    if (!id) {
      notify.err(t("chat.noModel"));
      return;
    }

    const history: ChatMessage[] = messages.filter((m) => !m.error && m.content).map((m) => ({ role: m.role, content: m.content }));
    if (system.trim()) history.unshift({ role: "system", content: system.trim() });
    history.push({ role: "user", content: text });

    const index = messages.length + 1;
    setMessages([...messages, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    const patch = (fn: (m: Msg) => Msg) => setMessages((cur) => cur.map((m, i) => (i === index ? fn(m) : m)));
    try {
      await streamChat(
        { model: id, messages: history, stream: true },
        (delta) =>
          patch((m) => ({
            ...m,
            content: m.content + (delta.content ?? ""),
            reasoning: (m.reasoning ?? "") + (delta.reasoning ?? ""),
            usage: delta.usage ? { in: delta.usage.prompt_tokens, out: delta.usage.completion_tokens } : m.usage,
          })),
        controller.signal,
      );
    } catch (e) {
      if (!(e instanceof Error && e.name === "AbortError")) patch((m) => ({ ...m, error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
      abort.current = null;
    }
  };

  return (
    <>
      <PageHeader
        title={t("chat.title")}
        subtitle={t("chat.subtitle")}
        actions={
          <Button size="sm" icon={<Plus className="size-4" />} onClick={clear} disabled={messages.length === 0} className="h-11 sm:h-7">
            {t("chat.clear")}
          </Button>
        }
      />
      <Card className="chat-frame flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-2.5">
          <label htmlFor="chat-model" className="text-xs font-medium text-muted">
            {t("chat.model")}
          </label>
          <ModelField value={model} onChange={pickModel} models={models} loading={modelsQuery.isLoading} />
          <Input
            value={system}
            onChange={(e) => setSystem(e.target.value)}
            placeholder={t("chat.system")}
            aria-label={t("chat.system")}
            className="h-8 min-w-40 flex-1 text-xs"
          />
        </div>

        <div ref={list} className="flex-1 space-y-4 overflow-y-auto p-4">
          {messages.length === 0 ? (
            <Empty icon={<MessageSquare className="size-5" />} title={t("chat.empty")} />
          ) : (
            messages.map((m, i) => <Bubble key={i} msg={m} streaming={busy && i === messages.length - 1} />)
          )}
        </div>

        <div className="border-t border-line p-3">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={t("chat.placeholder")}
            aria-label={t("chat.placeholder")}
            rows={2}
            className="max-h-40 min-h-16 resize-none"
          />
          <div className="mt-2 flex justify-end gap-2">
            {busy ? (
              <Button size="sm" variant="danger" icon={<Square className="size-3.5" />} onClick={() => abort.current?.abort()} className="h-11 sm:h-7">
                {t("chat.stop")}
              </Button>
            ) : (
              <Button size="sm" variant="primary" icon={<Send className="size-4" />} onClick={() => void send()} disabled={!input.trim()} className="h-11 sm:h-7">
                {t("chat.send")}
              </Button>
            )}
          </div>
        </div>
      </Card>
    </>
  );
}

function Bubble({ msg, streaming }: { msg: Msg; streaming: boolean }) {
  const { t } = useI18n();

  if (msg.role === "user") {
    return (
      <div className="flex flex-col items-end gap-1">
        <span className="text-2xs font-medium text-faint">{t("chat.you")}</span>
        <div className="max-w-xl rounded-xl rounded-br-md bg-accent-soft px-3.5 py-2 text-sm break-words whitespace-pre-wrap">{msg.content}</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5">
        <span className="text-2xs font-medium text-faint">{t("chat.assistant")}</span>
        {streaming && <Spinner className="size-3" />}
        {(msg.content || msg.reasoning) && <CopyButton value={msg.content} className="size-6" />}
        {msg.usage && (
          <span className="ml-auto text-2xs text-faint">{t("chat.usage", { in: msg.usage.in ?? 0, out: msg.usage.out ?? 0 })}</span>
        )}
      </div>
      {msg.reasoning && (
        <details className="max-w-xl rounded-lg bg-surface-2 px-3 py-2">
          <summary className="cursor-pointer text-xs font-medium text-muted">{t("chat.reasoning")}</summary>
          <div className="mt-1.5 text-xs break-words whitespace-pre-wrap text-muted">{msg.reasoning}</div>
        </details>
      )}
      {msg.content ? (
        <div className="max-w-xl text-sm leading-relaxed break-words whitespace-pre-wrap">{msg.content}</div>
      ) : streaming ? (
        <span className="text-sm text-faint">…</span>
      ) : null}
      {msg.error && <ErrorBox error={msg.error} />}
    </div>
  );
}

/** Editable model combobox: a real grouped list, free-text IDs, no snap-back on clear. */
function ModelField({ value, onChange, models, loading }: { value: string; onChange: (next: string) => void; models: AvailableModel[]; loading: boolean }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // Refresh the visible list while keeping the groups the server reports.
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const map = new Map<string, AvailableModel[]>();
    for (const m of models) {
      if (q && !m.id.toLowerCase().includes(q) && !(m.owned_by ?? "").toLowerCase().includes(q)) continue;
      const owner = m.owned_by || "—";
      const list = map.get(owner);
      if (list) list.push(m);
      else map.set(owner, [m]);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filter, models]);
  const flat = useMemo(() => groups.flatMap(([, list]) => list), [groups]);
  const indexOf = useMemo(() => new Map(flat.map((m, i) => [m.id, i])), [flat]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (active < 0) return;
    box.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const show = () => {
    setFilter("");
    setActive(-1);
    setOpen(true);
  };

  const choose = (id: string) => {
    onChange(id);
    setFilter("");
    setActive(-1);
    setOpen(false);
    input.current?.focus();
  };

  return (
    <div ref={root} className="relative w-64">
      <Input
        ref={input}
        id="chat-model"
        role="combobox"
        aria-expanded={open}
        aria-controls="chat-model-list"
        aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? `chat-model-option-${active}` : undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setFilter(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => {
          if (!open) show();
        }}
        onClick={() => {
          if (!open) show();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) {
              setOpen(true);
              setActive(0);
            } else if (flat.length > 0) {
              const step = e.key === "ArrowDown" ? 1 : -1;
              setActive((i) => (i < 0 ? 0 : (i + step + flat.length) % flat.length));
            }
          } else if (e.key === "Enter") {
            if (open && active >= 0 && flat[active]) {
              e.preventDefault();
              choose(flat[active].id);
            } else {
              setOpen(false);
            }
          } else if (e.key === "Escape") {
            setOpen(false);
          } else if (e.key === "Tab") {
            setOpen(false);
          }
        }}
        placeholder={t("chat.modelPlaceholder")}
        className="h-8 pr-8 text-xs"
        autoComplete="off"
        spellCheck={false}
      />
      <button
        type="button"
        aria-label={t("chat.model")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open ? setOpen(false) : show())}
        className="press absolute top-1/2 right-1 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"
      >
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
      </button>

      {open && (
        <div ref={box} id="chat-model-list" role="listbox" aria-label={t("chat.model")} className="absolute top-full left-0 z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg bg-surface p-1 shadow-panel">
          {loading ? (
            <div className="flex justify-center py-4">
              <Spinner />
            </div>
          ) : flat.length === 0 ? (
            <p className="px-2 py-3 text-center text-xs text-faint">{models.length ? t("chat.noMatches") : t("chat.noModels")}</p>
          ) : (
            groups.map(([owner, list]) => (
              <div key={owner}>
                <div className="sticky top-0 bg-surface px-2 py-1 text-2xs font-medium text-faint">{owner}</div>
                {list.map((m) => {
                  const idx = indexOf.get(m.id) ?? -1;
                  const selected = m.id === value;
                  return (
                    <button
                      key={m.id}
                      id={`chat-model-option-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-active={active === idx}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => choose(m.id)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm",
                        active === idx ? "bg-surface-2" : selected ? "bg-accent-soft text-accent" : "",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{m.id}</span>
                      {selected && <Check className="size-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
