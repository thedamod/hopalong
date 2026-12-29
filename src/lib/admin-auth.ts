import { currentUser } from "./auth";
import { isAllowedAdmin } from "./admin-access";

export function isAdmin(identity: Parameters<typeof isAllowedAdmin>[0]) {
  return isAllowedAdmin(identity, process.env.RYDE_ADMIN_EMAILS);
}

export async function currentAdmin() {
  const user = await currentUser();
  return isAdmin(user) ? user : null;
}
