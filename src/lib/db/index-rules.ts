// Database indexes the app's queries need (every orderByChild in the code).
// Without one, Firebase refuses the fast query and the app downloads the whole list instead,
// which is what makes screens slow or stuck as the data grows.
export const REQUIRED_INDEXES: Record<string, string[]> = {
  users: ["email", "phone", "firebaseUid", "role", "cfId"],
  stores: ["type", "territoryKey", "ownerUid", "managerUid", "approvalStatus"],
  orders: ["createdAt", "distributorId", "asmId", "placedByUid", "cfId", "paymentProofUrl"],
  auditLogs: ["createdAt"],
  productSkus: ["productId", "sku", "barcode"],
  "notifications/$uid": ["createdAt", "read"],
};

// Firebase rules may hold // or /* */ comments; drop them (outside strings) before JSON.parse.
export function parseRules(text: string): any {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === "\\") { out += text[++i] ?? ""; continue; }
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; out += "\n"; continue; }
    if (ch === "/" && text[i + 1] === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i++; continue; }
    out += ch;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

// Adds only the missing ".indexOn" entries. Read/write rules and everything else stay exactly as they are.
export function mergeIndexes(current: any, required = REQUIRED_INDEXES) {
  const rules = JSON.parse(JSON.stringify(current ?? { rules: {} }));
  rules.rules ??= {};
  const missing: string[] = [];
  for (const [path, fields] of Object.entries(required)) {
    let node = rules.rules;
    for (const part of path.split("/")) {
      // A "$uid"-style wildcard: reuse whatever wildcard name the rules already use there.
      const key = part.startsWith("$") ? (Object.keys(node).find((k) => k.startsWith("$")) ?? part) : part;
      node[key] ??= {};
      node = node[key];
    }
    const have = new Set<string>(Array.isArray(node[".indexOn"]) ? node[".indexOn"] : node[".indexOn"] ? [node[".indexOn"]] : []);
    for (const field of fields) {
      if (!have.has(field)) { missing.push(`${path}: ${field}`); have.add(field); }
    }
    node[".indexOn"] = Array.from(have);
  }
  return { rules, missing };
}
