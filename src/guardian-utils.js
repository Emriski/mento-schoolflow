/**
 * Count unique guardian contacts across siblings without double-counting
 * the same parent account or repeated contact details.
 */
export function countUniqueGuardianContacts(rows = []) {
  const keys = new Set();
  for (const guardian of Array.isArray(rows) ? rows : []) {
    if (guardian?.guardian_user_id) {
      keys.add("user:" + String(guardian.guardian_user_id));
      continue;
    }
    const email = String(guardian?.guardian_email || "").trim().toLowerCase();
    if (email) {
      keys.add("email:" + email);
      continue;
    }
    const phone = String(guardian?.guardian_phone || "").replace(/[^0-9+]/g, "");
    const name = String(guardian?.guardian_name || "").trim().toLowerCase();
    if (phone || name) {
      keys.add("contact:" + name + ":" + phone);
      continue;
    }
    if (guardian?.id) keys.add("record:" + String(guardian.id));
  }
  return keys.size;
}

export function countUniqueLinkedGuardianAccounts(rows = []) {
  return new Set(
    (Array.isArray(rows) ? rows : [])
      .map((guardian) => guardian?.guardian_user_id)
      .filter(Boolean)
      .map(String)
  ).size;
}
