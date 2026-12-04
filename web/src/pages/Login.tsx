import { useState } from "react";
import { KeyRound } from "lucide-react";
import { api, ApiError, setKey } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, ErrorBox, Input } from "../components/ui";

export function Login({ onDone }: { onDone: () => void }) {
  const { t, lang, setLang } = useI18n();
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      await api("/config", { key: value.trim() });
      setKey(value.trim());
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError(t("login.invalid"));
      else if (err instanceof ApiError && err.status === 403) setError(t("login.banned"));
      else setError(t("login.unreachable"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-full items-center justify-center px-4 py-10">
      <div className="w-full max-w-xs">
        <div className="mb-8">
          <div className="text-xl font-semibold tracking-tight">low-cp</div>
          <div className="mt-1 text-sm text-muted">{t("app.tagline")}</div>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <h1 className="font-medium">{t("login.title")}</h1>
            <p className="mt-1 text-sm text-muted">{t("login.subtitle")}</p>
          </div>
          <div className="relative">
            <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" />
            <Input type="password" autoFocus autoComplete="current-password" placeholder={t("login.key")} aria-label={t("login.key")} value={value} onChange={(e) => setValue(e.target.value)} className="pl-9" />
          </div>
          {error && <ErrorBox error={error} />}
          <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={!value.trim()}>
            {t("login.submit")}
          </Button>
        </form>
        <div className="mt-6">
          <button onClick={() => setLang(lang === "ru" ? "en" : "ru")} className="press text-xs text-muted hover:text-fg">
            {lang === "ru" ? "English" : "Русский"}
          </button>
        </div>
      </div>
    </div>
  );
}
