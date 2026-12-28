// One search rule for every distributor list: matches code (MWD-0733, 0733 or 733),
// name, city, state, district, phone (with or without +91 / spaces), GSTIN and ASM name.
// Every word typed must match somewhere, so "ganesh bhopal" works.

type Searchable = {
  code?: string | null;
  name?: string | null;
  city?: string | null;
  state?: string | null;
  districtId?: string | null;
  phone?: string | null;
  gstin?: string | null;
  address?: string | null;
  pincode?: string | null;
};

const digits = (value: unknown) => String(value ?? "").replace(/\D/g, "");

export function distributorMatches(item: Searchable, query: string, extra = ""): boolean {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [item.code, item.name, item.city, item.state, String(item.districtId ?? "").replace(/\|/g, " "), item.phone, item.gstin, item.address, item.pincode, extra]
    .map((part) => String(part ?? "").toLowerCase())
    .join(" ");
  const phoneDigits = digits(item.phone);
  const codeNumber = Number(digits(item.code)) || 0;
  return words.every((word) => {
    if (text.includes(word)) return true;
    const wordDigits = digits(word);
    if (wordDigits.length >= 1 && wordDigits === word.replace(/[^0-9a-z]/g, "").replace(/^mwd/, "")) {
      if (codeNumber && Number(wordDigits) === codeNumber) return true;
      if (wordDigits.length >= 4 && phoneDigits.includes(wordDigits)) return true;
    }
    return false;
  });
}
