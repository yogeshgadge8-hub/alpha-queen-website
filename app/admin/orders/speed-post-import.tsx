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

async function parsePdf(file: File): Promise<Row[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).href;
  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 30) throw new Error("Upload a PDF with at most 30 pages.");
    const mappings: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      const lines = new Map<number, { x: number; text: string }[]>();
      for (const item of items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const y = Math.round(item.transform[5] * 2);
        const line = lines.get(y) ?? [];
        line.push({ x: item.transform[4], text: item.str });
        lines.set(y, line);
      }
      for (const line of lines.values()) {
        const text = line.sort((a, b) => a.x - b.x).map(item => item.text).join(" ");
        const ids = text.match(/\bAQ-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/gi) ?? [];
        const awbs = text.match(/\b[A-Z]{2}\d{9}IN\b/gi) ?? [];
        if (!ids.length && !awbs.length) continue;
        if (ids.length !== 1 || awbs.length !== 1) {
          throw new Error(`Page ${i}: Each AWB must appear on the same row as exactly one Alpha Queen Order ID. Use CSV if the PDF groups them differently.`);
        }
        mappings.push(`${ids[0]},${awbs[0]}`);
      }
    }
    if (!mappings.length) throw new Error("No readable Order ID and AWB pairs. For scanned PDFs or lists without order IDs, use CSV.");
    return parseRows(["order_id,awb", ...mappings].join("\n"));
  } finally {
    await task.destroy();
  }
}

export function SpeedPostImport({ refreshed }: { refreshed: () => Promise<void> }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [results, setResults] = useState<string[]>([]);
  return <details className="no-print"><summary>Import Speed Post AWBs (PDF or CSV)</summary>
    <p>Choose a text PDF with the Alpha Queen Order ID and AWB on the same row, or a CSV with the header <code>order_id,awb</code>. Packed, shipped or delivered orders only. Import does not change order status.</p>
    <input type="file" accept=".pdf,application/pdf,.csv,text/csv" aria-label="Speed Post AWB PDF or CSV" disabled={busy} onChange={async (event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      setRows([]); setNotice(""); setResults([]);
      if (!file) return;
      setBusy(true);
      try {
        const pdf = /\.pdf$/i.test(file.name);
        if (!pdf && !/\.csv$/i.test(file.name)) throw new Error("Choose a PDF or CSV file.");
        if (file.size > (pdf ? 5_000_000 : 30_000)) throw new Error(pdf ? "PDF must be under 5 MB." : "CSV is too large.");
        setRows(pdf ? await parsePdf(file) : parseRows(await file.text()));
      } catch (error) { setNotice(error instanceof Error ? error.message : "Unable to read the file."); }
      finally { setBusy(false); }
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
