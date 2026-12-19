import { Form } from "react-router";
import type { Route } from "./+types/signout";
import { signOutAction } from "~/lib/auth.server";

export async function action({ request }: Route.ActionArgs) {
  return signOutAction(request);
}

export default function SignOut() {
  return (
    <div className="auth">
      <div className="auth__card">
        <h1 className="auth__title">Sign out</h1>
        <p className="auth__subtitle">
          This ends the session on this device. Your conversations stay on the server.
        </p>
        <Form method="post" className="auth__form">
          <button type="submit" className="primary">
            Sign out
          </button>
        </Form>
      </div>
    </div>
  );
}
