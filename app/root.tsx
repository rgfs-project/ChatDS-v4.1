import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useRouteError,
  type LinksFunction,
  type MetaFunction,
} from "react-router";
import stylesheet from "~/styles/index.css?url";
import { THEME_SCRIPT } from "~/lib/appearance";

export const meta: MetaFunction = () => [
  { title: "ChatUI" },
  { name: "description", content: "A self-hosted chat for models on your own hardware." },
];

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: stylesheet },
  {
    rel: "icon",
    href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='4' fill='%230d0d0d'/%3E%3Cpath d='M4 8h8M8 4v8' stroke='white' stroke-width='1.6' stroke-linecap='round'/%3E%3C/svg%3E",
  },
];

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light" data-accent="blue" data-text-size="m">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="color-scheme" content="light dark" />
        <meta name="referrer" content="same-origin" />
        <Meta />
        <Links />
        <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const title = isRouteErrorResponse(error)
    ? error.statusText || "Something went wrong"
    : "Something went wrong";

  return (
    <div className="status-page">
      <div className="status-page__card">
        <h1 className="page__title">{title}</h1>
        <p className="page__subtitle">
          {status === 404
            ? "That page does not exist. Check the address, or start a new chat from the sidebar."
            : "The server hit an unexpected problem. Try again, and check the server logs if it keeps happening."}
        </p>
        <div className="dialog__actions">
          <a className="secondary" href="/">
            Back to ChatUI
          </a>
        </div>
      </div>
    </div>
  );
}
