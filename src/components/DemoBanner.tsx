export function DemoBanner() {
  return (
    <div
      data-testid="demo-banner"
      className="flex items-center justify-center gap-2 border-b border-amber-200/80 bg-amber-50 px-3 py-1.5 text-center text-xs font-medium text-amber-900"
    >
      <span className="inline-block h-1.5 w-1.5 animate-pulse-soft rounded-full bg-amber-500" />
      Demo mode — nothing is sent to customers or Odoo. Changes stay in a local store
      only.
    </div>
  );
}
