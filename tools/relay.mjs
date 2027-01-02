/**
 * Passes a provider's reply on piece by piece, as it arrives, and returns the whole of it at the end. So a paid run can measure when the first
 * words come up, as a visitor would see them. `pass` gets each line of the stream, already in the chat-completions format.
 */
export async function relay(body, pass = () => {}) {
  const decode = new TextDecoder(), message = { role: "assistant", content: "" }, calls = []; let rest = "", finish = null, usage = null, first = null, last = null, pieces = 0; const from = Date.now();
  const take = (line) => {
    if (!line.startsWith("data:")) return; const data = line.slice(5).trim(); if (!data || data === "[DONE]") return; const v = JSON.parse(data), c = v.choices?.[0]; if (v.usage) usage = v.usage; if (c?.finish_reason) finish = c.finish_reason;
    if (c?.delta?.content) { last = Date.now() - from; first ??= last; pieces++; message.content += c.delta.content; }
    for (const t of c?.delta?.tool_calls ?? []) { const old = calls[t.index ?? 0]; if (old) { old.function.arguments += t.function?.arguments ?? ""; old.function.name ||= t.function?.name; } else { const { index, ...call } = t; calls[index ?? 0] = { ...call, function: { name: t.function?.name ?? "", arguments: t.function?.arguments ?? "" } }; } }
    pass(`data: ${data}\n\n`);
  };
  for await (const part of body) { rest += decode.decode(part, { stream: true }); const lines = rest.split("\n"); rest = lines.pop(); for (const l of lines) take(l.trim()); }
  take(rest.trim()); return { message: { ...message, content: message.content || null, ...(calls.length ? { tool_calls: calls } : {}) }, finish, usage, first, /** How the words came: in how many pieces, and when the last one did. One burst at the end would show here. */ last, pieces };
}
