import { crc32 } from "node:zlib";

/** Minimal store-only (uncompressed) ZIP writer for the 2023-style export. */
export function zipStore(entries: { name: string; data: Buffer }[]): Buffer {
  const now = new Date();
  const dosTime =
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate =
    ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 names
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!
  );

/** Self-contained, read-only chat.html like the 2023 export. */
export function exportChatHtml(
  chats: {
    title: string;
    updated: number;
    messages: { role: string; text: string; work?: { code: string; outputs: string[] }[] }[];
  }[]
): string {
  const body = chats
    .map(
      (c) => `<section class="conversation">
<h2>${esc(c.title)}</h2>
<p class="date">${esc(new Date(c.updated).toISOString().slice(0, 16).replace("T", " "))}</p>
${c.messages
  .map(
    (m) => `<div class="message ${m.role === "user" ? "user" : "assistant"}">
<div class="author">${m.role === "user" ? "You" : "ChatGPT"}</div>
${(m.work || [])
  .map(
    (w) =>
      `<pre class="code">${esc(w.code)}</pre>${
        w.outputs.length ? `<pre class="output">${esc(w.outputs.join("\n"))}</pre>` : ""
      }`
  )
  .join("\n")}
<div class="text">${esc(m.text)}</div>
</div>`
  )
  .join("\n")}
</section>`
    )
    .join("\n");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ChatGPT Data Export</title>
<style>
body{font-family:-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;margin:0;background:#fff;color:#343541}
h1{font-size:20px;padding:20px 24px;margin:0;border-bottom:1px solid #e5e5e5}
.conversation{max-width:800px;margin:0 auto;padding:24px;border-bottom:1px solid #e5e5e5}
.conversation h2{font-size:18px;margin:0}.date{color:#8e8ea0;font-size:13px;margin:4px 0 16px}
.message{padding:12px 0;border-top:1px solid #f0f0f0}.author{font-weight:600;font-size:13px;margin-bottom:4px}
.assistant .author{color:#10a37f}.text{white-space:pre-wrap;line-height:1.55}
pre{white-space:pre-wrap;font:12px/1.5 ui-monospace,Menlo,monospace;padding:10px;border-radius:6px}
.code{background:#000;color:#fff}.output{background:#f7f7f8}
</style></head>
<body><h1>ChatGPT Data Export</h1>
${body || "<p style='padding:24px'>No conversations.</p>"}
</body></html>
`;
}
