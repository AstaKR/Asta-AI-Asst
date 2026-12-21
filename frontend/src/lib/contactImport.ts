export interface ImportedContact {
  name: string;
  number: string;
}

/** Reads a contacts file exported from a phone or Google Contacts (.vcf or .csv) into name and number pairs. */
export function parseContactFile(filename: string, text: string): ImportedContact[] {
  return filename.toLowerCase().endsWith(".csv") ? parseCsv(text) : parseVcf(text);
}

function parseVcf(text: string): ImportedContact[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n"); // unfold wrapped lines
  const out: ImportedContact[] = [];
  let name = "";
  let numbers: string[] = [];
  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith("BEGIN:VCARD")) {
      name = "";
      numbers = [];
    } else if (upper.startsWith("FN") && line.includes(":") && /^FN[:;]/i.test(line)) {
      name = line.slice(line.indexOf(":") + 1).trim();
    } else if (/^TEL[:;]/i.test(line)) {
      const n = line.slice(line.indexOf(":") + 1).trim();
      if (n) numbers.push(n);
    } else if (upper.startsWith("END:VCARD")) {
      for (const number of numbers) out.push({ name, number });
    }
  }
  return out;
}

function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

function parseCsv(text: string): ImportedContact[] {
  const rows = splitCsv(text.replace(/^\uFEFF/, ""));
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const phoneCols = head.map((h, i) => (/phone|mobile|tel/.test(h) && !/type|label/.test(h) ? i : -1)).filter((i) => i >= 0);
  const nameCol = head.findIndex((h) => h === "name" || h === "full name" || h === "display name");
  const first = head.findIndex((h) => h === "first name" || h === "given name");
  const last = head.findIndex((h) => h === "last name" || h === "family name");
  const out: ImportedContact[] = [];
  for (const row of rows.slice(1)) {
    const name = nameCol >= 0 ? (row[nameCol] ?? "").trim() : [first >= 0 ? row[first] : "", last >= 0 ? row[last] : ""].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
    for (const c of phoneCols) {
      for (const part of (row[c] ?? "").split(":::")) {
        const number = part.trim();
        if (number) out.push({ name, number });
      }
    }
  }
  return out;
}
