import { Mail, MessageCircle, Phone, Globe, StickyNote, Bot } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ChannelKind } from "@/lib/conversation";

export function ChannelIcon({
  channel,
  className,
}: {
  channel: ChannelKind;
  className?: string;
}) {
  const cls = cn("h-3.5 w-3.5 shrink-0", className);
  switch (channel) {
    case "whatsapp":
      return <MessageCircle className={cn(cls, "text-emerald-600")} aria-label="WhatsApp" />;
    case "email":
      return <Mail className={cn(cls, "text-sky-600")} aria-label="Email" />;
    case "phone":
      return <Phone className={cn(cls, "text-ws-muted")} aria-label="Phone" />;
    case "web":
      return <Globe className={cn(cls, "text-ws-muted")} aria-label="Web" />;
    case "note":
      return <StickyNote className={cn(cls, "text-amber-600")} aria-label="Note" />;
    case "system":
      return <Bot className={cn(cls, "text-ws-muted")} aria-label="System" />;
    default:
      return <Mail className={cls} />;
  }
}
