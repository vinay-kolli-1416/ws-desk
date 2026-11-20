import { cn } from "@/lib/utils";
import {
  statusDot,
  statusLabel,
  statusTone,
  type StatusBucket,
} from "@/lib/conversation";

export function StatusPill({
  status,
  className,
}: {
  status: StatusBucket;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-medium",
        statusTone(status),
        className
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", statusDot(status))} />
      {statusLabel(status)}
    </span>
  );
}
