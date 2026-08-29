import "server-only";

import { auth } from "../../../auth";

export function getServerSession() {
  return auth();
}
