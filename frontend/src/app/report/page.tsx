import { HazardForm } from "@/components/reporting/HazardForm";

export default function ReportPage() {
  return (
    <section className="space-y-4">
      <h1 className="font-display text-2xl">Hazard Reporting</h1>
      <p className="text-sm text-slate-300">Submit geotagged road hazards with severity, photos, and verification status tracking.</p>
      <HazardForm />
    </section>
  );
}
