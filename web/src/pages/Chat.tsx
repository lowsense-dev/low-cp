import { useEffect, useMemo, useRef, useState } from "react";
import { MessageSquare, Plus, Send, Square } from "lucide-react";
import { streamChat, type ChatMessage } from "../lib/api";
import { useI18n } from "../lib/i18n";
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

  // Select the first available model until the user picks one.
  useEffect(() => {
    if (!model && models.length > 0) setModel(models[0].id);
  }, [model, models]);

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
          <Input
            id="chat-model"
            list="chat-model-options"
            value={model}
            onChange={(e) => pickModel(e.target.value)}
            placeholder={t("chat.modelPlaceholder")}
            className="h-8 w-64 text-xs"
            autoComplete="off"
            spellCheck={false}
          />
          <datalist id="chat-model-options">
            {models.map((m) => (
              <option key={m.id} value={m.id} label={m.owned_by} />
            ))}
          </datalist>
          {modelsQuery.isLoading ? <Spinner /> : models.length === 0 ? <span className="text-2xs text-faint">{t("chat.noModels")}</span> : null}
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
