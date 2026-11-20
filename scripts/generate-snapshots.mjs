#!/usr/bin/env node
/**
 * Generates demo snapshots matching the WaterScience Odoo helpdesk export shape.
 * Used because attached JSON uploads were not available on this VM filesystem.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

const AGENTS = [
  { id: 101, name: "Satya", email: "s****@waterscience.in", role: "Customer Service Associate" },
  { id: 102, name: "Sairam", email: "sa****@waterscience.in", role: "CSA" },
  { id: 103, name: "Pavithra", email: "p****@waterscience.in", role: "CSA" },
  { id: 104, name: "John", email: "j****@waterscience.in", role: "CSA" },
  { id: 105, name: "Koushik", email: "k****@waterscience.in", role: "CSA" },
  { id: 106, name: "Fritz", email: "f****@waterscience.in", role: "Lead" },
  { id: 107, name: "Prasad", email: "pr****@waterscience.in", role: "Ops" },
];

const FIRST_NAMES = [
  "Arun", "Priya", "Rahul", "Ananya", "Vikram", "Sneha", "Karthik", "Divya",
  "Rohan", "Meera", "Aditya", "Nisha", "Suresh", "Lakshmi", "Amit", "Pooja",
  "Naveen", "Kavya", "Manish", "Shreya", "Deepak", "Ishita", "Gaurav", "Neha",
  "Sanjay", "Aisha", "Vivek", "Tanvi", "Harish", "Ritu", "Manoj", "Swati",
];

const TAGS = [
  "Installation", "Leakage", "Damage", "Replacement", "Warranty", "Order Status",
  "Delay in Delivery", "Return & Refund", "Cartridge", "Softener", "RO Service",
  "Water Quality", "No Power", "Noise", "Low Pressure", "Billing", "Spare Parts",
  "Technician Visit", "Reschedule", "Address Change", "Cancellation", "Feedback",
  "WhatsApp", "Amazon Order", "Website Order", "Filter Change", "TDS High",
  "Installation Pending", "Pickup", "Complaint", "Follow-up",
];

const CC_STAGES = [
  "New", "In Progress", "Follow-Up Pending Customer", "Follow-Up Pending Internal",
  "On Hold", "Return & Refund", "Solved", "Closed", "Converted", "Cancelled",
];
const OFFLINE_STAGES = ["New", "In Progress", "Waiting", "Solved", "Closed", "Cancelled"];
const OPS_STAGES = ["New", "Assigned", "In Progress", "Done", "Closed"];

const TEAMS = [
  { id: 1, name: "Customer Care", stages: CC_STAGES },
  { id: 2, name: "Offline Sales", stages: OFFLINE_STAGES },
  { id: 3, name: "Ops", stages: OPS_STAGES },
];

const OPEN_STAGES_CC = new Set([
  "New", "In Progress", "Follow-Up Pending Customer", "Follow-Up Pending Internal",
  "On Hold", "Return & Refund",
]);

function seeded(n) {
  let x = n | 0;
  return () => {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    return (x >>> 0) / 0xffffffff;
  };
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function maskPhone(rng) {
  const last4 = String(1000 + Math.floor(rng() * 9000));
  return `+91 ******${last4}`;
}

function maskEmail(name, rng) {
  const n = name.toLowerCase().slice(0, 2);
  const domains = ["g****.com", "y****.com", "h****.com"];
  return `${n}****@${pick(rng, domains)}`;
}

function daysAgo(rng, maxDays) {
  const d = new Date();
  d.setDate(d.getDate() - Math.floor(rng() * maxDays));
  d.setHours(Math.floor(rng() * 12) + 8, Math.floor(rng() * 60), 0, 0);
  return d.toISOString();
}

function hoursFrom(iso, hours) {
  return new Date(new Date(iso).getTime() + hours * 3600 * 1000).toISOString();
}

const SUBJECTS = {
  Installation: [
    "Installation scheduling for RO system",
    "Need installation slot this week",
    "Technician not assigned for installation",
  ],
  Leakage: [
    "Water leakage from RO outlet",
    "Drip under the sink after install",
    "Filter housing leak",
  ],
  Damage: [
    "Damaged product received",
    "Broken faucet in package",
    "Carton damaged on delivery",
  ],
  Replacement: [
    "Request replacement for faulty unit",
    "Membrane replacement needed",
    "Wrong product delivered — replacement",
  ],
  Warranty: [
    "Warranty claim for pump failure",
    "Is my softener still under warranty?",
    "Warranty card missing",
  ],
  "Order Status": [
    "Where is my order?",
    "Order status update needed",
    "Tracking number not working",
  ],
  "Delay in Delivery": [
    "Delivery delayed beyond ETA",
    "Courier not updating status",
    "Expected yesterday — still pending",
  ],
  "Return & Refund": [
    "Want to return the softener",
    "Refund status for cancelled order",
    "Return pickup not scheduled",
  ],
  Cartridge: [
    "Sediment cartridge due for change",
    "Which cartridge kit do I need?",
    "Cartridge not fitting",
  ],
  Softener: [
    "Softener not regenerating",
    "Salt refill guidance",
    "Softener hardness settings",
  ],
  "RO Service": [
    "Annual service due",
    "RO not purifying properly",
    "Service request — low flow",
  ],
  "Water Quality": [
    "TDS reading high after install",
    "Taste/smell in purified water",
    "Water quality concern",
  ],
};

function subjectFor(tag, rng) {
  const list = SUBJECTS[tag] || [`Query regarding ${tag}`];
  return pick(rng, list);
}

function threadFor(ticket, rng) {
  const messages = [];
  const created = ticket.create_date;
  const customer = ticket.partner_name;
  const agent = ticket.user_id ? AGENTS.find((a) => a.id === ticket.user_id) : null;

  messages.push({
    id: ticket.id * 100 + 1,
    date: created,
    author: customer,
    author_type: "customer",
    body: isWa
      ? `Hi, I need help with my WaterScience product. Please assist.`
      : `Hi, ${subjectFor(tag, rng).toLowerCase()}. Please help.`,
    is_internal: false,
    channel: ticket.channel,
  });

  if (rng() > 0.25 && agent) {
    messages.push({
      id: ticket.id * 100 + 2,
      date: hoursFrom(created, 0.15 + rng() * 1.5),
      author: agent.name,
      author_type: "agent",
      body: `Hi ${customer}, thank you for contacting WaterScience. I'm ${agent.name} from Customer Care. I've noted your request and will help you shortly.`,
      is_internal: false,
      channel: ticket.channel,
    });
  }

  if (rng() > 0.45) {
    messages.push({
      id: ticket.id * 100 + 3,
      date: hoursFrom(created, 1 + rng() * 6),
      author: agent?.name || "Satya",
      author_type: "agent",
      body: `Internal: Checked order/history. Tag=${ticket.tag_ids[0] || "general"}. Next step pending.`,
      is_internal: true,
      channel: "note",
    });
  }

  if (rng() > 0.4) {
    messages.push({
      id: ticket.id * 100 + 4,
      date: hoursFrom(created, 2 + rng() * 10),
      author: customer,
      author_type: "customer",
      body: pick(rng, [
        "Sure, please update me.",
        "Any update on this?",
        "I am available tomorrow after 2pm.",
        "Please arrange a technician visit.",
        "Order number is WS-****" + String(1000 + Math.floor(rng() * 9000)),
      ]),
      is_internal: false,
      channel: ticket.channel,
    });
  }

  if (["Solved", "Closed"].includes(ticket.stage) && agent) {
    messages.push({
      id: ticket.id * 100 + 5,
      date: hoursFrom(created, 8 + rng() * 40),
      author: agent.name,
      author_type: "agent",
      body: `Hi ${customer}, we've resolved this on our side. Please reply if you need anything else. — Team WaterScience`,
      is_internal: false,
      channel: ticket.channel,
    });
  }

  return messages.sort((a, b) => a.date.localeCompare(b.date));
}

function makeTickets() {
  const rng = seeded(20261120);
  const tickets = [];
  let id = 5000;

  const openPlan = [
    ...Array(40).fill({ team: 1, stage: "New" }),
    ...Array(35).fill({ team: 1, stage: "In Progress" }),
    ...Array(25).fill({ team: 1, stage: "Follow-Up Pending Customer" }),
    ...Array(18).fill({ team: 1, stage: "Follow-Up Pending Internal" }),
    ...Array(10).fill({ team: 1, stage: "On Hold" }),
    ...Array(12).fill({ team: 1, stage: "Return & Refund" }),
    ...Array(5).fill({ team: 2, stage: "New" }),
    ...Array(5).fill({ team: 2, stage: "In Progress" }),
    ...Array(4).fill({ team: 3, stage: "Assigned" }),
    ...Array(3).fill({ team: 3, stage: "In Progress" }),
  ];

  const closedPlan = [
    ...Array(70).fill({ team: 1, stage: "Solved" }),
    ...Array(50).fill({ team: 1, stage: "Closed" }),
    ...Array(10).fill({ team: 1, stage: "Cancelled" }),
    ...Array(8).fill({ team: 1, stage: "Converted" }),
    ...Array(6).fill({ team: 2, stage: "Closed" }),
    ...Array(6).fill({ team: 3, stage: "Done" }),
  ];

  function build(plan, open) {
    for (const item of plan) {
      id += 1;
      const team = TEAMS.find((t) => t.id === item.team);
      const partner = pick(rng, FIRST_NAMES);
      const tag = pick(rng, TAGS);
      const tags = [tag];
      if (rng() > 0.7) tags.push(pick(rng, TAGS.filter((t) => t !== tag)));
      const isWa = rng() > 0.55;
      const phone = maskPhone(rng);
      const assignee =
        open && rng() < 0.18
          ? null
          : pick(rng, open ? AGENTS.slice(0, 5) : AGENTS); // Satya often
      const forceSatya = open && rng() < 0.28;
      const user = forceSatya ? AGENTS[0] : assignee;
      const priority = pick(rng, [0, 0, 1, 1, 1, 2, 2, 3]);
      const create_date = daysAgo(rng, open ? 14 : 45);
      const sla_hours = priority >= 2 ? 8 : 24;
      // Prefer upcoming SLAs for open tickets so the inbox feels current
      let sla_deadline = open
        ? hoursFrom(new Date().toISOString(), -6 + rng() * 48)
        : hoursFrom(create_date, sla_hours);
      if (!open) {
        sla_deadline = hoursFrom(create_date, sla_hours);
      }
      const sla_fail =
        open && new Date(sla_deadline) < new Date() && rng() > 0.72;
      const name = isWa
        ? `WhatsApp: ${phone}`
        : subjectFor(tag, rng);

      const ticket = {
        id,
        name,
        description: `${name}. Customer ${partner} in Bengaluru reported an issue related to ${tags.join(", ")}.`,
        team_id: team.id,
        team_name: team.name,
        stage: item.stage,
        stage_id: team.stages.indexOf(item.stage) + team.id * 100,
        tag_ids: tags,
        priority,
        user_id: user?.id ?? false,
        user_name: user?.name ?? false,
        partner_name: partner,
        partner_email: maskEmail(partner, rng),
        partner_phone: phone,
        create_date,
        write_date: (() => {
          const w = new Date(hoursFrom(create_date, rng() * 36));
          return (w > new Date() ? new Date() : w).toISOString();
        })(),
        sla_deadline,
        sla_fail,
        channel: isWa ? "whatsapp" : pick(rng, ["email", "email", "phone", "web"]),
        closed: !open,
      };
      ticket.messages = threadFor(ticket, rng);
      tickets.push(ticket);
    }
  }

  build(openPlan, true);
  build(closedPlan, false);
  return tickets;
}

function makeWhatsapp(tickets) {
  const rng = seeded(86);
  const waTickets = tickets.filter((t) => t.channel === "whatsapp").slice(0, 50);
  const chats = [];
  for (let i = 0; i < 80; i++) {
    const base = waTickets[i % Math.max(waTickets.length, 1)] || tickets[i];
    const phone = base?.partner_phone || maskPhone(rng);
    const partner = base?.partner_name || pick(rng, FIRST_NAMES);
    const agent = AGENTS[Math.floor(rng() * 5)];
    const started = daysAgo(rng, 10);
    const messages = [];
    const customerLines = [
      "Hi, need help with my RO",
      "Is anyone there?",
      "My order is delayed",
      "Leakage under the sink",
      "Want to schedule installation",
      "Refund update please",
      "Cartridge replacement kit?",
      "TDS is showing high",
    ];
    const agentLines = [
      "Hi! Welcome to WaterScience support. How can I help?",
      "Sure — please share your order number or registered phone.",
      "I've checked this. A technician can visit tomorrow 10–1.",
      "Sorry for the delay. Courier ETA is updated to tomorrow.",
      "Please tighten the outlet elbow; if drip continues we'll arrange a visit.",
      "I've raised this with our team. You'll get an update shortly.",
    ];
    let t = new Date(started).getTime();
    const n = 4 + Math.floor(rng() * 8);
    for (let m = 0; m < n; m++) {
      const fromCustomer = m % 2 === 0;
      t += (10 + Math.floor(rng() * 90)) * 60 * 1000;
      messages.push({
        id: i * 100 + m + 1,
        timestamp: new Date(t).toISOString(),
        from: fromCustomer ? "customer" : "agent",
        author: fromCustomer ? partner : agent.name,
        body: fromCustomer ? pick(rng, customerLines) : pick(rng, agentLines),
      });
    }
    const linked = tickets.find(
      (tk) => tk.channel === "whatsapp" && tk.partner_phone === phone
    );
    chats.push({
      id: 9000 + i,
      phone,
      partner_name: partner,
      agent_name: agent.name,
      agent_id: agent.id,
      last_message_at: new Date(t).toISOString(),
      unread: rng() > 0.7 ? Math.floor(rng() * 3) + 1 : 0,
      ticket_id: linked?.id || false,
      ticket_name: linked?.name || `WhatsApp: ${phone}`,
      messages,
    });
  }
  return chats;
}

function stageCounts(tickets) {
  const byTeam = {};
  for (const t of TEAMS) {
    byTeam[t.name] = {};
    for (const s of t.stages) byTeam[t.name][s] = 0;
  }
  for (const tk of tickets) {
    if (!byTeam[tk.team_name][tk.stage]) byTeam[tk.team_name][tk.stage] = 0;
    byTeam[tk.team_name][tk.stage] += 1;
  }
  return byTeam;
}

const tickets = makeTickets();
const whatsapp = makeWhatsapp(tickets);

const helpdesk = {
  exported_at: new Date().toISOString(),
  source: "demo-synthetic-from-schema",
  note: "Phones/emails masked. Replaces missing attached Odoo snapshot on this VM.",
  teams: TEAMS,
  tags: TAGS.map((name, i) => ({ id: i + 1, name })),
  agents: AGENTS,
  stage_counts: stageCounts(tickets),
  tickets,
};

const waSnap = {
  exported_at: new Date().toISOString(),
  source: "demo-synthetic-from-schema",
  monthly_volume_note: "~7,800 WhatsApp chats/month in production",
  conversations: whatsapp,
};

fs.writeFileSync(
  path.join(root, "data/helpdesk_snapshot.json"),
  JSON.stringify(helpdesk)
);
fs.writeFileSync(
  path.join(root, "data/whatsapp_snapshot.json"),
  JSON.stringify(waSnap)
);

const open = tickets.filter((t) => !t.closed).length;
const closed = tickets.filter((t) => t.closed).length;
console.log(
  JSON.stringify({
    tickets: tickets.length,
    open,
    closed,
    whatsapp: whatsapp.length,
    tags: TAGS.length,
  })
);
