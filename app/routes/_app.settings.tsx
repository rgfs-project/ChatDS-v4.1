import { useEffect, useState } from "react";
import { Form, useNavigation, useOutletContext } from "react-router";
import type { Route } from "./+types/_app.settings";
import {
  applyAppearance,
  readStoredAppearance,
  storeAppearance,
  type StoredAppearance,
} from "~/lib/appearance";
import type { ShellData } from "~/lib/types";
import { DataPanel } from "~/components/DataPanel";
import { changePasswordAction } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  return changePasswordAction(request);
}

export default function Settings({ actionData }: Route.ComponentProps) {
  const shell = useOutletContext<ShellData>();
  const navigation = useNavigation();
  const [appearance, setAppearance] = useState<StoredAppearance>({
    theme: "system",
    accent: "blue",
    textSize: "m",
    reducedMotion: false,
  });

  useEffect(() => {
    setAppearance(readStoredAppearance());
  }, []);

  const update = (patch: StoredAppearance) => {
    const next = { ...appearance, ...patch };
    setAppearance(next);
    storeAppearance(next);
    applyAppearance(next);
  };

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Settings</h1>
          <p className="page__subtitle">
            Appearance and account for {shell.session.user?.username}.
          </p>
        </div>
      </div>

      <section className="panel" id="appearance" aria-labelledby="appearance-title">
        <div className="panel__head">
          <h2 className="panel__title" id="appearance-title">
            Appearance
          </h2>
        </div>
        <div className="panel__body">
          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Theme</span>
              <span className="row__meta">Applies to every page on this device.</span>
            </div>
            <div className="segmented" role="group" aria-label="Theme">
              {(["light", "dark", "system"] as const).map((theme) => (
                <button
                  key={theme}
                  type="button"
                  className="segmented__option"
                  aria-pressed={(appearance.theme ?? "system") === theme}
                  onClick={() => update({ theme })}
                >
                  {theme === "light" ? "Light" : theme === "dark" ? "Dark" : "System"}
                </button>
              ))}
            </div>
          </div>

          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Accent</span>
              <span className="row__meta">Used for focus rings and selections.</span>
            </div>
            <div className="segmented" role="group" aria-label="Accent">
              {(["blue", "ink", "violet", "teal", "amber"] as const).map((accent) => (
                <button
                  key={accent}
                  type="button"
                  className="segmented__option"
                  aria-pressed={(appearance.accent ?? "blue") === accent}
                  onClick={() => update({ accent })}
                >
                  {accent}
                </button>
              ))}
            </div>
          </div>

          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Text size</span>
              <span className="row__meta">Scales the whole interface.</span>
            </div>
            <div className="segmented" role="group" aria-label="Text size">
              {(["s", "m", "l"] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  className="segmented__option"
                  aria-pressed={(appearance.textSize ?? "m") === size}
                  onClick={() => update({ textSize: size })}
                >
                  {size === "s" ? "Small" : size === "m" ? "Medium" : "Large"}
                </button>
              ))}
            </div>
          </div>

          <div className="row" style={{ padding: 0, border: 0 }}>
            <div className="row__main">
              <span className="row__title">Reduce motion</span>
              <span className="row__meta">Stops the streaming animation and smooth scrolling.</span>
            </div>
            <div className="segmented">
              <button
                type="button"
                className="segmented__option"
                aria-pressed={appearance.reducedMotion === true}
                onClick={() => update({ reducedMotion: true })}
              >
                On
              </button>
              <button
                type="button"
                className="segmented__option"
                aria-pressed={appearance.reducedMotion !== true}
                onClick={() => update({ reducedMotion: false })}
              >
                Off
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="panel" aria-labelledby="data-title">
        <div className="panel__head">
          <h2 className="panel__title" id="data-title">
            Data
          </h2>
        </div>
        <div className="panel__body">
          <DataPanel />
        </div>
      </section>

      <section className="panel" aria-labelledby="account-title">
        <div className="panel__head">
          <h2 className="panel__title" id="account-title">
            Account
          </h2>
        </div>
        <Form method="post" className="panel__body">
          {actionData?.error ? (
            <p className="auth__error" role="alert">
              {actionData.error}
            </p>
          ) : null}
          <div className="field">
            <label className="field__label" htmlFor="currentPassword">
              Current password
            </label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="newPassword">
              New password
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
            <span className="field__hint">Changing it signs you out everywhere else.</span>
          </div>
          <div>
            <button type="submit" className="primary" disabled={navigation.state === "submitting"}>
              {navigation.state === "submitting" ? "Saving…" : "Change password"}
            </button>
          </div>
        </Form>
      </section>

      <section className="panel" aria-labelledby="shortcuts-title">
        <div className="panel__head">
          <h2 className="panel__title" id="shortcuts-title">
            Keyboard shortcuts
          </h2>
        </div>
        <div className="panel__body">
          <div className="kbd-list">
            <span>Search conversations</span>
            <span>
              <span className="kbd">Ctrl</span> <span className="kbd">K</span>
            </span>
            <span>Send message</span>
            <span>
              <span className="kbd">Enter</span>
            </span>
            <span>New line</span>
            <span>
              <span className="kbd">Shift</span> <span className="kbd">Enter</span>
            </span>
            <span>Composer commands</span>
            <span>
              <span className="kbd">/</span>
            </span>
            <span>Close a dialog or menu</span>
            <span>
              <span className="kbd">Esc</span>
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
