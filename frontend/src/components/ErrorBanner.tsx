export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-2xl border-2 border-danger bg-danger-soft px-4 py-3 text-sm font-semibold text-danger shadow-[3px_3px_0_var(--color-danger)]"
    >
      <span>{message}</span>
      {onDismiss && (
        <button onClick={onDismiss} className="font-bold" aria-label="Dismiss">
          ×
        </button>
      )}
    </div>
  );
}
