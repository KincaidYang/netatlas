/**
 * RIPEstat holder string → the short operator name a chip can show, in one copy.
 *
 * `scripts/build-nodes.mjs` names the committed seed and `src/catalog.ts` names
 * what a runtime sweep discovers. They used to hold a copy each, the second
 * marked "mirrors" the first, and the copies had drifted: only the build
 * dropped a trailing Norwegian "AS" and an unclosed "(" left by truncation, so
 * the same holder read differently depending on which one met it first.
 *
 * Node imports this `.ts` from the `.mjs` script directly (native type
 * stripping, no loader, no build step). Keep it erasable-syntax-only.
 */

/** "CHINANET-BACKBONE - No.31" → "CHINANET-BACKBONE"; "X - Acme Telecom Ltd" → "Acme Telecom". */
export function cleanHolder(raw: string): string {
  const first = raw.split(",")[0].trim().replace(/^AS\d+\s*[-–]?\s*/i, "");
  const dash = first.indexOf(" - ");
  let name = first;
  if (dash > 0) {
    const tail = first.slice(dash + 3).trim();
    // The tail is usually the human name, but sometimes it is junk like "No.31".
    name = tail.length >= 5 && !/^No\.|^\d/.test(tail) ? tail : first.slice(0, dash);
  }
  // Registry handles like "ASN-IBSNAZ Telecom Italia" or "AS-MEGALINE-KG Mega-Line"
  // prefix the real name; drop them when something readable follows.
  name = name.replace(/^(AS[N]?-[A-Z0-9-]+|[A-Z0-9]{4,}-[A-Z0-9-]+)\s+(?=[A-Za-z])/, "");
  // "KPN KPN B.V." and friends: drop an immediately repeated word.
  name = name.replace(/\b(\w+)(\s+\1\b)+/gi, "$1");
  name = name.replace(/\s+(Ltd|Limited|Inc|Inc\.|LLC|S\.A\.|SA|GmbH|B\.V\.|BV|Co\.?|Corp\.?|Company|PLC|AG|AB|AS|SAS|SRL|Pty|Pte)\.?$/gi, "").trim();
  if (name.length > 26) {
    name = name.slice(0, 25).trimEnd();
    const open = name.lastIndexOf("(");
    if (open > 0 && !name.includes(")", open)) name = name.slice(0, open).trimEnd();
    name += "…";
  }
  return name;
}
