import { Form, Link, useActionData, useNavigation } from "react-router";
import type { Route } from "./+types/register";
import { registerAction, registerLoader } from "~/lib/auth.server";

export async function loader({ request }: Route.LoaderArgs) {
  return registerLoader(request);
}

export async function action({ request }: Route.ActionArgs) {
  return registerAction(request);
}

export default function Register({ loaderData }: Route.ComponentProps) {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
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
        <h1 className="auth__title">Create an account</h1>
        <p className="auth__subtitle">
          Anyone with an account can keep their own conversations here.
        </p>

        {actionData?.error ? (
          <p className="auth__error" role="alert" style={{ marginTop: "1rem" }}>
            {actionData.error}
          </p>
        ) : null}

        <Form method="post" className="auth__form">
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
            <span className="field__hint">3-32 characters, lowercase letters, digits, . - _</span>
          </div>
          <div className="field">
            <label className="field__label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={10}
              required
            />
            <span className="field__hint">At least 10 characters.</span>
          </div>
          <button type="submit" className="primary" disabled={busy}>
            {busy ? "Creating account…" : "Create account"}
          </button>
        </Form>

        <p className="auth__footer">
          Already have an account? <Link to="/signin">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
