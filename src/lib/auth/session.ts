import { auth } from "../../../auth";

export function getServerSession() {
  return auth();
}
