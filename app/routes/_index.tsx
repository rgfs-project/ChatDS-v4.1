import { indexLoader } from "~/lib/routes.server";

export async function loader({ request }: { request: Request }) {
  return indexLoader(request);
}

export default function Index() {
  return null;
}
