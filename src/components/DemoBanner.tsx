export function DemoBanner() {
  return (
    <div
      className="flex h-7 shrink-0 items-center justify-center bg-amber-50 text-[11px] font-medium text-amber-800"
      data-testid="demo-banner"
    >
      Demo mode — changes stay local · nothing sent to customers or Odoo
    </div>
  );
}
