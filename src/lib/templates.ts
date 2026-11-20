export interface CannedReply {
  id: string;
  title: string;
  tags: string[];
  body: string;
}

export const CANNED_REPLIES: CannedReply[] = [
  {
    id: "order-status",
    title: "Order status",
    tags: ["Order Status", "Website Order", "Amazon Order"],
    body: `Hi {{name}},

Thank you for reaching out to WaterScience. I've checked your order and here is the latest status:

• Current status: {{status}}
• Expected delivery: {{eta}}

We'll notify you as soon as there is an update. Please reply with your order number if I don't have it yet.

— {{agent}}, WaterScience Customer Care`,
  },
  {
    id: "installation",
    title: "Installation scheduling",
    tags: ["Installation", "Installation Pending", "Technician Visit"],
    body: `Hi {{name}},

We'd be happy to schedule your WaterScience installation in Bengaluru.

Please share a preferred date/slot (morning 10–1 or afternoon 2–5) and confirm the installation address. Once confirmed, a technician will be assigned and you'll receive an SMS.

— {{agent}}, WaterScience Customer Care`,
  },
  {
    id: "leakage",
    title: "Leakage troubleshooting",
    tags: ["Leakage", "Damage", "RO Service"],
    body: `Hi {{name}},

Sorry about the leakage. Please try these quick checks safely:

1. Close the inlet valve and wipe the area dry.
2. Check if the outlet elbow / RO faucet connection is hand-tight (do not overtighten).
3. Re-open the inlet and observe for 5–10 minutes.

If the drip continues, reply with a clear photo of the leak point and we'll arrange a technician visit.

— {{agent}}, WaterScience Customer Care`,
  },
  {
    id: "cartridge",
    title: "Replacement cartridge",
    tags: ["Cartridge", "Replacement", "Filter Change", "Spare Parts"],
    body: `Hi {{name}},

For cartridge replacement, please share your model name (from the label on the RO/softener) and we'll confirm the correct kit.

Typical sediment/carbon cartridges are due every 6–12 months depending on water quality. Once confirmed, we can share purchase options and install guidance.

— {{agent}}, WaterScience Customer Care`,
  },
  {
    id: "refund",
    title: "Refund process",
    tags: ["Return & Refund", "Cancellation", "Pickup"],
    body: `Hi {{name}},

I've noted your return/refund request. Here's what happens next:

1. We verify eligibility (unused/defective as applicable).
2. Pickup is scheduled if the product needs to be returned.
3. Refund is initiated after QC — typically 5–7 business days to the original payment method.

I'll keep you posted at each step.

— {{agent}}, WaterScience Customer Care`,
  },
  {
    id: "delay",
    title: "Delivery delay",
    tags: ["Delay in Delivery", "Order Status"],
    body: `Hi {{name}},

Apologies for the delay in delivery. I've followed up with the courier partner.

Updated ETA: {{eta}}. If this slips again, we can explore alternate dispatch or a cancellation/refund as you prefer.

Thank you for your patience.

— {{agent}}, WaterScience Customer Care`,
  },
];

export function fillTemplate(
  body: string,
  vars: Record<string, string>
): string {
  return body.replace(/\{\{(\w+)\}\}/g, (_, key: string) => vars[key] ?? "");
}

export function suggestFromTicket(input: {
  tags: string[];
  name: string;
  partnerName: string;
  agentName: string;
  description?: string;
}): { templateId: string; title: string; body: string; source: "template" } {
  const hay = `${input.tags.join(" ")} ${input.name} ${input.description || ""}`.toLowerCase();
  const scored = CANNED_REPLIES.map((t) => {
    let score = 0;
    for (const tag of t.tags) {
      if (input.tags.some((x) => x.toLowerCase() === tag.toLowerCase())) score += 3;
      if (hay.includes(tag.toLowerCase())) score += 1;
    }
    return { t, score };
  }).sort((a, b) => b.score - a.score);

  const best = scored[0]?.score ? scored[0].t : CANNED_REPLIES[0];
  const body = fillTemplate(best.body, {
    name: input.partnerName,
    agent: input.agentName,
    status: "In transit / being processed",
    eta: "within 2–3 business days",
  });
  return { templateId: best.id, title: best.title, body, source: "template" };
}
