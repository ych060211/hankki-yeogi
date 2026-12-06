import { journalReturnPath } from "../food-journal/model";

export function accountReturnPath(value: unknown) {
  return value === "/" || value === "/explore" ? value : journalReturnPath(value);
}

// Presentation preference only. The header checks both server sessions before using it.
export const accountPreference = "hankki:account-preference";

export function preferAccount(role: "consumer" | "operator") {
  try { sessionStorage.setItem(accountPreference, role); } catch { /* Storage may be disabled. */ }
}
