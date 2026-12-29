// Onboarding checklist filled when a distributor is added (and editable later).
// Shared by the forms and the server, so both check the same rules.

export const ONBOARDING_DOCUMENTS = [
  { value: "GSTN", label: "GSTN" },
  { value: "GOMASTA", label: "Gomasta" },
  { value: "PAN", label: "PAN card" },
  { value: "AADHAAR", label: "Aadhaar card" },
] as const;

export const PAYMENT_TERMS = [
  { value: "ADVANCE", label: "Advance" },
  { value: "CREDIT_PDC", label: "On credit (PDC)" },
  { value: "PARTIAL", label: "Partial payment" },
] as const;

export type OnboardingDocument = (typeof ONBOARDING_DOCUMENTS)[number]["value"];
export type PaymentTerm = (typeof PAYMENT_TERMS)[number]["value"];

export type DistributorOnboarding = {
  agreementSigned: boolean | null;
  documentsCollected: boolean | null;
  documents: OnboardingDocument[];
  securityCheque: boolean | null;
  paymentTerms: PaymentTerm | null;
  updatedAt?: string;
};

export const EMPTY_ONBOARDING: DistributorOnboarding = {
  agreementSigned: null,
  documentsCollected: null,
  documents: [],
  securityCheque: null,
  paymentTerms: null,
};

const DOC_VALUES = ONBOARDING_DOCUMENTS.map((item) => item.value) as string[];
const TERM_VALUES = PAYMENT_TERMS.map((item) => item.value) as string[];

// Returns the first thing still missing, or null when the checklist is complete.
export function onboardingProblem(value: DistributorOnboarding): string | null {
  if (value.agreementSigned === null) return "Choose Yes or No for Agreement signed";
  if (value.documentsCollected === null) return "Choose Yes or No for Documents collected";
  if (value.documentsCollected && value.documents.length === 0) return "Tick the documents you collected";
  if (value.securityCheque === null) return "Choose Yes or No for Security cheque";
  if (!value.paymentTerms) return "Choose the Payment terms";
  return null;
}

// Server side: accept only a complete, clean checklist.
export function parseOnboarding(raw: unknown): { ok: true; value: DistributorOnboarding } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object") return { ok: false, message: "Onboarding checklist is missing" };
  const input = raw as Record<string, unknown>;
  const yesNo = (key: string) => (typeof input[key] === "boolean" ? (input[key] as boolean) : null);
  const documentsCollected = yesNo("documentsCollected");
  const documents = Array.isArray(input.documents)
    ? Array.from(new Set(input.documents.filter((item): item is OnboardingDocument => typeof item === "string" && DOC_VALUES.includes(item))))
    : [];
  const value: DistributorOnboarding = {
    agreementSigned: yesNo("agreementSigned"),
    documentsCollected,
    documents: documentsCollected ? documents : [],
    securityCheque: yesNo("securityCheque"),
    paymentTerms: typeof input.paymentTerms === "string" && TERM_VALUES.includes(input.paymentTerms) ? (input.paymentTerms as PaymentTerm) : null,
  };
  const problem = onboardingProblem(value);
  return problem ? { ok: false, message: problem } : { ok: true, value: { ...value, updatedAt: new Date().toISOString() } };
}

export function paymentTermLabel(value: string | null | undefined): string {
  return PAYMENT_TERMS.find((item) => item.value === value)?.label ?? "";
}

// Short line for lists, e.g. "Agreement (tick), 3 docs, Cheque (cross), Advance"
export function onboardingSummary(value: DistributorOnboarding | null | undefined): { complete: boolean; text: string } {
  if (!value) return { complete: false, text: "Not filled" };
  const yes = (flag: boolean | null) => (flag === null ? "?" : flag ? "\u2713" : "\u2717");
  const docs = value.documentsCollected ? `${value.documents.length} doc${value.documents.length === 1 ? "" : "s"}` : `Docs ${yes(value.documentsCollected)}`;
  return {
    complete: onboardingProblem(value) === null,
    text: [`Agreement ${yes(value.agreementSigned)}`, docs, `Cheque ${yes(value.securityCheque)}`, paymentTermLabel(value.paymentTerms) || "Payment ?"].join(" \u00B7 "),
  };
}
