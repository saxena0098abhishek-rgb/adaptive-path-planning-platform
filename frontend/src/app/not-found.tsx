import Link from "next/link";

export default function NotFound() {
  return (
    <section className="panel mx-auto max-w-md p-6 text-center">
      <h1 className="font-display text-2xl">Page not found</h1>
      <p className="mt-2 text-sm text-slate-300">The page does not exist or may have moved.</p>
      <Link href="/dashboard" className="mt-4 inline-block rounded-xl bg-accent-500 px-4 py-2 font-semibold text-slate-950">
        Go to Dashboard
      </Link>
    </section>
  );
}
