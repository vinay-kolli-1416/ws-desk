# Odoo naming pain — before → after (real snapshot)

Examples from the masked production export (`data/helpdesk_snapshot.json`).

| Raw Odoo title / partner | What agents see |
|--------------------------|-----------------|
| `WhatsApp: 9188XXXXX12` (partner Ragini) | **Ragini** — `Installation · customer request` |
| `Regarding my order` (partner Nova) | **Nova** — `Regarding my order` |
| `WhatsApp: 9197XXXXX77` (partner `🤗Paizzz🤗`) | **Paizzz** — `Reduced Flow` / `Customer Unresponsive` |
| `WhatsApp: 9189XXXXX36` (partner `🕉️`) | **WhatsApp customer · 8936** — clean fallback, no emoji title |
| `WhatsApp: 9198XXXXX00` (partner `🙂`) | **WhatsApp customer · 9800** |
| Separate email ticket + WhatsApp chat for same first name | **One merged timeline** with email / WhatsApp icons per bubble |
| WaterScience offline auto-replies + stage/system chatter | Hidden by default; optional **Show activity** |
| Stages: New, In Progress, Follow-Up Pending Customer, Closed, … | Pills: **Open**, **Waiting on customer**, **Waiting on us**, **Done** (raw Odoo stage in details) |
