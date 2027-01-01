import { Link } from "react-router-dom";

const LINKS = [["/privacy", "Privacy"], ["/terms", "Terms"], ["/refund", "Refunds"], ["/contact", "Contact"]] as const;

export function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <nav aria-label="Policies" className={`flex flex-wrap gap-x-5 ${className}`}>
      {LINKS.map(([to, label]) => <Link key={to} to={to} className="inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline">{label}</Link>)}
    </nav>
  );
}
