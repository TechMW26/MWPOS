'use client';

import { ONBOARDING_DOCUMENTS, PAYMENT_TERMS, type DistributorOnboarding, type OnboardingDocument, type PaymentTerm } from '@/lib/distributor-onboarding';

function YesNo({ label, value, onChange }: { label: string; value: boolean | null; onChange: (value: boolean) => void }) {
  return <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="text-sm font-semibold">{label} <span className="text-red-500">*</span></span>
    <div className="grid w-40 grid-cols-2 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label={label}>
      {[true, false].map((option) => {
        const selected = value === option;
        return <button key={String(option)} type="button" role="radio" aria-checked={selected} onClick={() => onChange(option)}
          className={`h-9 rounded-lg text-sm font-bold transition ${selected ? (option ? 'bg-emerald-600 text-white shadow' : 'bg-slate-700 text-white shadow') : 'text-muted-foreground hover:bg-background'}`}>
          {option ? 'Yes' : 'No'}
        </button>;
      })}
    </div>
  </div>;
}

// Onboarding checklist block for the Add / Edit distributor forms.
export function OnboardingChecklist({ value, onChange }: { value: DistributorOnboarding; onChange: (value: DistributorOnboarding) => void }) {
  const set = (patch: Partial<DistributorOnboarding>) => onChange({ ...value, ...patch });
  const toggleDoc = (doc: OnboardingDocument) => set({ documents: value.documents.includes(doc) ? value.documents.filter((item) => item !== doc) : [...value.documents, doc] });

  return <div className="space-y-4 rounded-2xl border bg-muted/30 p-4">
    <p className="text-sm font-bold">Onboarding checklist</p>
    <YesNo label="Agreement signed" value={value.agreementSigned} onChange={(agreementSigned) => set({ agreementSigned })} />
    <div className="space-y-2">
      <YesNo label="Documents collected" value={value.documentsCollected} onChange={(documentsCollected) => set({ documentsCollected, documents: documentsCollected ? value.documents : [] })} />
      {value.documentsCollected && <div className="grid grid-cols-2 gap-2 rounded-xl bg-background p-3">
        {ONBOARDING_DOCUMENTS.map((doc) => <label key={doc.value} className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={value.documents.includes(doc.value)} onChange={() => toggleDoc(doc.value)} />
          {doc.label}
        </label>)}
        {value.documents.length === 0 && <p className="col-span-2 text-xs text-red-600">Tick at least one document.</p>}
      </div>}
    </div>
    <YesNo label="Security cheque" value={value.securityCheque} onChange={(securityCheque) => set({ securityCheque })} />
    <label className="grid gap-1.5">
      <span className="text-sm font-semibold">Payment terms <span className="text-red-500">*</span></span>
      <select className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" value={value.paymentTerms ?? ''} onChange={(event) => set({ paymentTerms: (event.target.value || null) as PaymentTerm | null })}>
        <option value="">Select payment terms</option>
        {PAYMENT_TERMS.map((term) => <option key={term.value} value={term.value}>{term.label}</option>)}
      </select>
    </label>
  </div>;
}
