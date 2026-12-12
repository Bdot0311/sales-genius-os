/**
 * HTML for a queued email that was stored as plain text only.
 *
 * process-scheduled-emails sends every row as text/html. A follow-up written
 * by process-sequence-step is stored with body_text and no body_html, and that
 * text went out as the HTML body untouched: HTML ignores line breaks, so the
 * greeting, the paragraphs and the sender's name arrived as one run-on line,
 * and the signature every first touch carries was never added.
 */

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function signatureText(signatureHtml: string): string {
  return signatureHtml
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Paragraphs for each blank-line-separated block, line breaks kept inside a
 * block, and the signature appended once.
 *
 * When the signature already carries the sender's name, the bare name line the
 * writer ends on is dropped so the email does not sign off twice.
 */
export function plainBodyToHtml(text: string, signatureHtml?: string | null): string {
  const blocks = String(text ?? "")
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").map((line) => line.trim()).filter(Boolean))
    .filter((block) => block.length > 0);

  const signature = String(signatureHtml ?? "").trim();
  if (signature && blocks.length > 1) {
    const last = blocks[blocks.length - 1];
    const sigText = signatureText(signature);
    const nameLine = (line: string) =>
      line.length <= 60 && sigText.includes(line.replace(/\s+/g, " ").trim().toLowerCase());
    if (last.length === 1 && nameLine(last[0])) {
      blocks.pop();
    } else if (last.length > 1 && nameLine(last[last.length - 1])) {
      // "Best,\nBrandon": keep the sign-off word, drop the name the
      // signature already carries, so the name is not shown twice.
      last.pop();
    }
  }

  const paragraphs = blocks.map((block, i) => {
    const inner = block.map(escapeHtml).join("<br>");
    // The sign-off sits tight against what follows it, as on a first touch.
    const isLast = i === blocks.length - 1;
    return isLast && !signature ? `<p style="margin:0">${inner}</p>` : `<p>${inner}</p>`;
  });

  return signature ? `${paragraphs.join("\n")}\n${signature}` : paragraphs.join("\n");
}
