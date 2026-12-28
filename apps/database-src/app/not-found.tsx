import Link from "next/link";

export default function NotFound() {
  return (
    <div className="panel mx-auto max-w-lg p-10 text-center">
      <p className="text-4xl">🧭</p>
      <h1 className="mt-4 text-xl font-semibold text-white">Page introuvable</h1>
      <p className="mt-2 text-sm text-slate-400">
        Cette base ou cette page n&apos;existe pas (ou plus). Elle a peut-être été supprimée.
      </p>
      <Link href="/" className="btn btn-primary mt-6">
        Retour à mes bases
      </Link>
    </div>
  );
}
