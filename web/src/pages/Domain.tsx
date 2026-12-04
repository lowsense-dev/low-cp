import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ExternalLink, Info, X } from "lucide-react";
import { api, put } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { qk, useDomain } from "../lib/queries";
import { cn } from "../lib/util";
import { Button, CopyButton, ErrorBox, Field, Input, PageHeader, Skeleton, useConfirm, useNotify } from "../components/ui";

export function Domain() {
  const { t } = useI18n();
  const notify = useNotify();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useDomain();
  const [domain, setDomain] = useState("");
  const [restartNotice, setRestartNotice] = useState(false);

  useEffect(() => {
    if (data) setDomain(data.domain);
  }, [data]);

  const bind = useMutation({
    mutationFn: () => put<{ restart_required?: boolean }>("/lowcp/domain", { domain: domain.trim() }),
    onSuccess: (res) => {
      notify.ok(t("domain.bound"));
      setRestartNotice(!!res.restart_required);
      qc.invalidateQueries({ queryKey: qk.domain });
      qc.invalidateQueries({ queryKey: qk.config });
    },
    onError: notify.err,
  });

  const unbind = async () => {
    if (!data?.domain) return;
    if (!(await confirm({ title: t("domain.unbind"), body: t("domain.unbindConfirm", { domain: data.domain }), confirm: t("domain.unbind"), danger: true }))) return;
    try {
      await api("/lowcp/domain", { method: "DELETE" });
      notify.ok(t("domain.unbound"));
      qc.invalidateQueries({ queryKey: qk.domain });
    } catch (e) {
      notify.err(e);
    }
  };

  if (error) return <ErrorBox error={error} />;
  if (isLoading || !data) return <Skeleton className="h-80" />;

  const checks = [
    { ok: data.caddy_installed, label: t("domain.check.caddy") },
    { ok: data.import_present, label: t("domain.check.import") },
    { ok: data.snippet_writable, label: t("domain.check.writable") },
    { ok: data.trusted_proxies_ok, label: t("domain.check.trusted"), soft: true },
  ];
  const ready = data.caddy_installed && data.import_present && data.snippet_writable;

  return (
    <>
      <PageHeader title={t("domain.title")} subtitle={t("domain.subtitle")} />
      <div className="grid gap-10 lg:grid-cols-5">
        <div className="space-y-10 lg:col-span-3">
          <section>
            <h2 className="mb-1 text-xs font-medium text-muted">{t("domain.current")}</h2>
            {data.domain ? (
              <a href={`https://${data.domain}/panel/`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-lg font-medium tracking-tight hover:text-accent">
                {data.domain}
                <ExternalLink className="size-4" />
              </a>
            ) : (
              <div className="text-lg font-medium tracking-tight text-faint">{t("overview.noDomain")}</div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                bind.mutate();
              }}
              className="mt-6 max-w-md space-y-3"
            >
              <Field label={t("domain.input")} hint={t("domain.dns")}>
                <Input value={domain} onChange={(e) => setDomain(e.target.value.toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, ""))} placeholder="llm.example.com" disabled={!ready} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="primary" loading={bind.isPending} disabled={!ready || !domain.trim() || domain.trim() === data.domain}>
                  {data.domain ? t("domain.rebind") : t("domain.bind")}
                </Button>
                {data.domain && (
                  <Button type="button" variant="ghost" className="text-err hover:text-err" onClick={unbind}>
                    {t("domain.unbind")}
                  </Button>
                )}
              </div>
            </form>
            {restartNotice && (
              <div className="mt-4 flex max-w-md items-start gap-2 rounded-lg bg-warn-soft px-3 py-2.5 text-sm text-warn">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {t("domain.restart")}
              </div>
            )}
          </section>

          {!ready && (
            <section>
              <h2 className="font-medium">{t("domain.setup")}</h2>
              <p className="mt-1 mb-3 text-sm text-muted">{t("domain.setupHint")}</p>
              <div className="max-w-xl space-y-2">
                {data.setup_commands.map((cmd) => (
                  <div key={cmd} className="flex items-center gap-2 rounded-lg bg-surface-2 py-1.5 pr-1.5 pl-3">
                    <code className="min-w-0 flex-1 overflow-x-auto font-mono text-xs whitespace-nowrap">{cmd}</code>
                    <CopyButton value={cmd} />
                  </div>
                ))}
              </div>
              <Button className="mt-4" onClick={() => refetch()} loading={isFetching}>
                {t("common.refresh")}
              </Button>
            </section>
          )}
        </div>

        <section className="h-fit lg:col-span-2">
          <ul className="space-y-3">
            {checks.map((c) => (
              <li key={c.label} className="flex items-center gap-2.5 text-sm">
                {c.ok ? <Check className="size-4 shrink-0 text-ok" strokeWidth={2.5} /> : <X className={cn("size-4 shrink-0", c.soft ? "text-warn" : "text-err")} strokeWidth={2.5} />}
                {c.label}
              </li>
            ))}
          </ul>
          <div className="mt-6 space-y-2 text-xs text-muted">
            <div className="flex items-start gap-1.5">
              <Info className="mt-0.5 size-3.5 shrink-0" />
              <span>
                {t("domain.upstream")} <code className="font-mono">{data.upstream}</code>
              </span>
            </div>
            <div className="font-mono break-all text-faint">{data.snippet}</div>
            <div className="font-mono break-all text-faint">{data.caddyfile}</div>
          </div>
        </section>
      </div>
    </>
  );
}
