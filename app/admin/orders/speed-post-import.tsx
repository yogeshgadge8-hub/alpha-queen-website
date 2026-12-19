"use client";

import { useState } from "react";

type Row = { id: string; awb: string };

function parseRows(text: string): Row[] {
  const lines = text.replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  if (!/^\s*"?order_id"?\s*,\s*"?awb"?\s*$/i.test(lines.shift() ?? "")) throw new Error("Use CSV columns: order_id,awb");
  if (!lines.length || lines.length > 100) throw new Error("Upload 1–100 rows per file.");
  const orders = new Set<string>(), articles = new Set<string>();
  return lines.map((line, index) => {
    const row = /^\s*"?([A-Z0-9-]{1,40})"?\s*,\s*"?([A-Z]{2}[0-9]{9}IN)"?\s*$/i.exec(line);
    if (!row) throw new Error(`Invalid Order ID or Speed Post AWB on line ${index + 2}.`);
    const [, id, value] = row;
    const awb = value.toUpperCase();
    if (orders.has(id.toUpperCase()) || articles.has(awb)) throw new Error(`Duplicate Order ID or AWB on line ${index + 2}.`);
    orders.add(id.toUpperCase()); articles.add(awb);
    return { id, awb };
  });
}

export function SpeedPostImport({ refreshed }: { refreshed: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<string[]>([]);
  return <details className="no-print"><summary>Import Speed Post AWBs (CSV)</summary>
    <p>Use <code>order_id,awb</code> as the CSV header. Use Alpha Queen order IDs from your booking records, not customer names. Packed, shipped or delivered orders only. Import does not change order status.</p>
    <input type="file" accept=".csv,text/csv" aria-label="Speed Post AWB CSV" disabled={busy} onChange={async (event) => {
      const file = event.target.files?.[0];
      setRows([]); setNotice(""); setResults([]);
      if (!file) return;
      try {
        if (file.size > 30_000) throw new Error("CSV is too large.");
        setRows(parseRows(await file.text()));
      } catch (error) { setNotice(error instanceof Error ? error.message : "Unable to read the CSV."); }
    }} />
    {notice && <p role="status">{notice}</p>}
    {rows.length > 0 && <><p>Preview — {rows.length} entries. Review each mapping before saving.</p><table><thead><tr><th>Order ID</th><th>Speed Post AWB</th></tr></thead><tbody>
      {rows.map(({ id, awb }) => <tr key={id}><td>{id}</td><td>{awb}</td></tr>)}
    </tbody></table><button type="button" disabled={busy} onClick={async () => {
      setBusy(true); setNotice(""); setResults([]);
      const outcomes: string[] = [];
      let saved = 0;
      try {
        for (const { id, awb } of rows) {
          try {
            const response = await fetch("/api/orders", { method: "PATCH", headers: { "content-type": "application/json" },
              body: JSON.stringify({ id, awb, action: "save-speed-post" }) });
            const result = await response.json();
            if (!response.ok) outcomes.push(`${id}: ${result.error ?? "Not saved"}`);
            else saved++;
          } catch { outcomes.push(`${id}: Unable to confirm save. Refresh orders before retrying.`); }
        }
        setNotice(`Saved ${saved} of ${rows.length} AWBs.`);
        setResults(outcomes); setRows([]);
        await refreshed();
      } finally { setBusy(false); }
    }}>{busy ? "Saving…" : "Confirm and save AWBs"}</button></>}
    {results.length > 0 && <ul>{results.map(result => <li key={result}>{result}</li>)}</ul>}
  </details>;
}
