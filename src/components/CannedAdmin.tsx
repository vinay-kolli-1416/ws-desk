"use client";

import { useCallback, useEffect, useState } from "react";

type Item = {
  id: number;
  source: string;
  substitution: string;
  description?: string | false;
};

export function CannedAdmin() {
  const [items, setItems] = useState<Item[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [source, setSource] = useState("");
  const [substitution, setSubstitution] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const r = await fetch("/api/canned");
    const d = await r.json();
    if (!r.ok) {
      setError(d.error || "Failed to load");
      return;
    }
    setItems(d.items || []);
    setCanManage(Boolean(d.canManage));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    if (!source.trim() || !substitution.trim()) return;
    const r = await fetch("/api/canned", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editId || undefined,
        source: source.trim(),
        substitution: substitution.trim(),
      }),
    });
    const d = await r.json();
    if (!r.ok) {
      setNotice(d.error || "Save failed");
      return;
    }
    setNotice(d.notice || "Saved");
    setSource("");
    setSubstitution("");
    setEditId(null);
    await load();
  }

  async function remove(id: number) {
    const r = await fetch(`/api/canned?id=${id}`, { method: "DELETE" });
    const d = await r.json();
    setNotice(d.notice || d.error || "");
    await load();
  }

  function startEdit(item: Item) {
    setEditId(item.id);
    setSource(item.source);
    setSubstitution(item.substitution);
  }

  if (error) {
    return <p className="p-8 text-sm text-red-600">{error}</p>;
  }

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto p-5 md:p-8"
      data-testid="canned-admin"
    >
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-[#0f1c2e]">
          Canned responses
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Type <span className="font-medium text-[#004E91]">/</span> in email or
          WhatsApp composers. Variables:{" "}
          <code className="text-[12px]">%attender.name%</code>,{" "}
          <code className="text-[12px]">%partner.name%</code>,{" "}
          <code className="text-[12px]">%ticket.number%</code>.
        </p>
      </div>

      {canManage ? (
        <div
          className="mb-8 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(15,28,46,0.04)]"
          data-testid="canned-form"
        >
          <h2 className="text-sm font-semibold text-[#0f1c2e]">
            {editId ? "Edit response" : "New response"}
          </h2>
          <div className="mt-3 grid gap-3 md:grid-cols-[180px_1fr_auto]">
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="shortcut (e.g. wshello)"
              data-testid="canned-source"
              className="h-10 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-[#004E91]/40"
            />
            <textarea
              value={substitution}
              onChange={(e) => setSubstitution(e.target.value)}
              placeholder="Message body…"
              rows={2}
              data-testid="canned-body"
              className="rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#004E91]/40"
            />
            <button
              type="button"
              data-testid="canned-save"
              onClick={save}
              className="h-10 rounded-xl bg-[#004E91] px-4 text-sm font-semibold text-white"
            >
              {editId ? "Update" : "Add"}
            </button>
          </div>
          {editId ? (
            <button
              type="button"
              className="mt-2 text-[12px] text-slate-500"
              onClick={() => {
                setEditId(null);
                setSource("");
                setSubstitution("");
              }}
            >
              Cancel edit
            </button>
          ) : null}
        </div>
      ) : (
        <p className="mb-6 text-sm text-slate-500">
          Ask a manager to add or edit canned responses.
        </p>
      )}

      {notice ? (
        <p className="mb-4 text-[13px] text-emerald-700">{notice}</p>
      ) : null}

      <ul className="space-y-2" data-testid="canned-list">
        {items.map((c) => (
          <li
            key={c.id}
            data-testid={`canned-row-${c.source}`}
            className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(15,28,46,0.04)] transition hover:border-slate-300"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#004E91]">
                  /{c.source}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[13px] text-slate-600">
                  {c.substitution}
                </p>
              </div>
              {canManage ? (
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    data-testid={`canned-edit-${c.source}`}
                    onClick={() => startEdit(c)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[12px] transition hover:bg-slate-50"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    data-testid={`canned-delete-${c.source}`}
                    onClick={() => remove(c.id)}
                    className="rounded-lg border border-rose-200 px-2.5 py-1 text-[12px] text-rose-700 transition hover:bg-rose-50"
                  >
                    Delete
                  </button>
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
