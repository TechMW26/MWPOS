// Search for user lists (Users, ASMs, C&F): every typed word must match the
// name, a phone number (any part of the digits), the role, or a district / state.
type Person = {
  displayName?: string | null; phone?: string | null; altPhone?: string | null; email?: string | null; role?: string | null;
  districtId?: string | null; locations?: Array<{ state?: string; district?: string; districtId?: string }> | null;
};

const ROLE_WORDS: Record<string, string> = { ASM: "asm area sales manager", C_AND_F: "c&f cnf candf carry forward", DISTRIBUTOR: "distributor", ADMIN: "admin", SUPERADMIN: "superadmin" };

export function personMatches(person: Person, query: string, extra = ""): boolean {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const places = (person.locations ?? []).flatMap((location) => [location.state, location.district, location.districtId]);
  const text = [person.displayName, person.email, ROLE_WORDS[person.role ?? ""] ?? person.role, String(person.districtId ?? "").replace(/\|/g, " "), ...places, extra]
    .map((part) => String(part ?? "").toLowerCase().replace(/\|/g, " "))
    .join(" ");
  const phones = [person.phone, person.altPhone].map((phone) => String(phone ?? "").replace(/\D/g, "")).join(" ");
  // A typed phone number ("+91 98765 43210", "98765-43210"): compare the digits as one.
  if (/^[+\d\s()-]+$/.test(query.trim())) {
    const typed = query.replace(/\D/g, "");
    const local = typed.length === 12 && typed.startsWith("91") ? typed.slice(2) : typed;
    if (local.length >= 3 && phones.includes(local)) return true;
  }
  return words.every((word) => text.includes(word) || (/\d/.test(word) && word.replace(/\D/g, "").length >= 3 && phones.includes(word.replace(/\D/g, ""))));
}

// Generic list search: every typed word must appear somewhere in the given parts (any order, any case).
export function wordsMatch(query: string, ...parts: unknown[]): boolean {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = parts.map((part) => String(part ?? "")).join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}
