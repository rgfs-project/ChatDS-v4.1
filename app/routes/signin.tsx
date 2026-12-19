import { Form, Link, useActionData, useNavigation, useSearchParams } from "react-router";
import type { Route } from "./+types/signin";
import { signInAction, signInLoader } from "~/lib/auth.server";

export async function loader({ request }: Route.LoaderArgs) {
  return signInLoader(request);
}

export async function action({ request }: Route.ActionArgs) {
  return signInAction(request);
}

export default function SignIn({ loaderData }: Route.ComponentProps) {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();
  const busy = navigation.state === "submitting";

  return (
    <div className="auth">
      <div className="auth__card">
        <div className="auth__brand">
          <span className="brand__mark" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2 6h8M6 2v8"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </span>
          {loaderData.instanceName}
        </div>
        <h1 className="auth__title">Sign in</h1>
        <p className="auth__subtitle">Your conversations stay on this server.</p>

        {actionData?.error ? (
          <p className="auth__error" role="alert" style={{ marginTop: "1rem" }}>
            {actionData.error}
          </p>
        ) : null}

        <Form method="post" className="auth__form">
          <input type="hidden" name="next" value={loaderData.next} />
          <div className="field">
            <label className="field__label" htmlFor="username">
              Username
            </label>
            <input
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </div>
          <div className="field">
            <label className="field__label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </Form>

        {loaderData.registrationMode === "open" ? (
          <p className="auth__footer">
            No account yet?{" "}
            <Link
              to={`/register${params.get("next") ? `?next=${encodeURIComponent(params.get("next") ?? "")}` : ""}`}
            >
              Create one
            </Link>
          </p>
        ) : (
          <p className="auth__footer">
            Registration is closed. Ask an administrator for an account.
          </p>
        )}
      </div>
    </div>
  );
}
