import type { Route } from "./+types/api.$";
import { apiBridge } from "~/lib/routes.server";

export async function loader({ request }: Route.LoaderArgs) {
  return apiBridge(request);
}

export async function action({ request }: Route.ActionArgs) {
  return apiBridge(request);
}
