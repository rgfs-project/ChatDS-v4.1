import { useState } from "react";
import { useRevalidator } from "react-router";
import type { Route } from "./+types/_app.admin";
import { api } from "~/lib/api";
import { adminLoader } from "~/lib/routes.server";
import { useToast } from "~/components/Toasts";

export async function loader({ request }: Route.LoaderArgs) {
  return adminLoader(request);
}

export default function Admin({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const toast = useToast();
  const [providerName, setProviderName] = useState("");
  const [providerUrl, setProviderUrl] = useState("");
  const [providerKey, setProviderKey] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await work();
      toast(success);
      revalidator.revalidate();
    } catch (error) {
      toast(error instanceof Error ? error.message : "That did not work", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Admin</h1>
          <p className="page__subtitle">Providers, models, accounts and instance settings.</p>
        </div>
      </div>

      <section className="panel" aria-labelledby="providers-title">
        <div className="panel__head">
          <h2 className="panel__title" id="providers-title">
            Providers
          </h2>
        </div>
        <div className="rows">
          {loaderData.providers.length === 0 ? (
            <div className="row">
              <span className="row__meta">No provider yet. Add one below to start chatting.</span>
            </div>
          ) : (
            loaderData.providers.map((provider) => (
              <div key={provider.id} className="row">
                <div className="row__main">
                  <span className="row__title">
                    {provider.name} <span className="row__meta">({provider.id})</span>
                  </span>
                  <span className="row__meta">
                    {provider.baseUrl} · context {provider.contextLength} · key{" "}
                    {provider.hasKey ? "stored" : "none"}
                  </span>
                </div>
                <div className="row__actions">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          api(`/api/admin/providers/${provider.id}/test`, {
                            method: "POST",
                            body: {},
                          }),
                        "Connection verified",
                      )
                    }
                  >
                    Test
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api(`/api/admin/providers/${provider.id}`, { method: "DELETE" }),
                        "Provider removed",
                      )
                    }
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <form
          className="panel__body"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              () =>
                api("/api/admin/providers", {
                  method: "POST",
                  body: {
                    name: providerName,
                    baseUrl: providerUrl,
                    apiKey: providerKey.length > 0 ? providerKey : null,
                    contextLength: 8192,
                  },
                }),
              "Provider added",
            );
            setProviderName("");
            setProviderUrl("");
            setProviderKey("");
          }}
        >
          <div className="field">
            <label className="field__label" htmlFor="provider-name">
              Name
            </label>
            <input
              id="provider-name"
              value={providerName}
              onChange={(event) => setProviderName(event.target.value)}
              placeholder="Local llama.cpp"
              required
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="provider-url">
              Base URL
            </label>
            <input
              id="provider-url"
              value={providerUrl}
              onChange={(event) => setProviderUrl(event.target.value)}
              placeholder="http://127.0.0.1:8080/v1"
              required
            />
            <span className="field__hint">OpenAI-compatible endpoint, including the /v1 path.</span>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="provider-key">
              API key (optional)
            </label>
            <input
              id="provider-key"
              type="password"
              value={providerKey}
              onChange={(event) => setProviderKey(event.target.value)}
              autoComplete="off"
            />
            <span className="field__hint">Stored write-only; it is never shown again.</span>
          </div>
          <div>
            <button type="submit" className="primary" disabled={busy}>
              Add provider
            </button>
          </div>
        </form>
      </section>

      <section className="panel" aria-labelledby="instance-title">
        <div className="panel__head">
          <h2 className="panel__title" id="instance-title">
            Instance
          </h2>
        </div>
        <div className="panel__body">
          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Registration</span>
              <span className="row__meta">Open registration lets anyone create an account.</span>
            </div>
            <div className="segmented">
              {(["closed", "open"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="segmented__option"
                  aria-pressed={loaderData.settings.registrationMode === mode}
                  onClick={() =>
                    void run(
                      () =>
                        api("/api/admin/settings", {
                          method: "PUT",
                          body: { registrationMode: mode },
                        }),
                      `Registration ${mode}`,
                    )
                  }
                >
                  {mode === "closed" ? "Closed" : "Open"}
                </button>
              ))}
            </div>
          </div>
          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Default model</span>
              <span className="row__meta">
                {loaderData.settings.defaultModel ?? "first available model"}
              </span>
            </div>
            <span className="row__meta">Set it from the model picker in a conversation.</span>
          </div>
          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Output cap</span>
              <span className="row__meta">Upper bound on generated tokens per reply.</span>
            </div>
            <span className="row__meta">{loaderData.settings.outputTokenCap} tokens</span>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="accounts-title">
        <div className="panel__head">
          <h2 className="panel__title" id="accounts-title">
            Accounts
          </h2>
        </div>
        <div className="rows">
          {loaderData.users.map((account) => (
            <div key={account.id} className="row">
              <div className="row__main">
                <span className="row__title">{account.username}</span>
                <span className="row__meta">
                  {account.role} · {account.status}
                </span>
              </div>
              <div className="row__actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(`/api/admin/users/${account.id}`, {
                          method: "PATCH",
                          body: { role: account.role === "admin" ? "user" : "admin" },
                        }),
                      account.role === "admin" ? "Demoted to member" : "Promoted to admin",
                    )
                  }
                >
                  {account.role === "admin" ? "Make member" : "Make admin"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(`/api/admin/users/${account.id}`, {
                          method: "PATCH",
                          body: { status: account.status === "active" ? "disabled" : "active" },
                        }),
                      account.status === "active" ? "Account disabled" : "Account enabled",
                    )
                  }
                >
                  {account.status === "active" ? "Disable" : "Enable"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
