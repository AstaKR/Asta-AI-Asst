export function Loading({ label = "Loading…", full = false }: { label?: string; full?: boolean }) {
  return (
    <div role="status" className={full ? "workspace grid min-h-dvh place-items-center" : "py-5"}>
      <span className="inline-flex items-center gap-3 text-sm font-medium text-muted">
        <span aria-hidden="true" className="loading-wave"><i/><i/><i/><i/><i/></span>
        {label}
      </span>
    </div>
  );
}
