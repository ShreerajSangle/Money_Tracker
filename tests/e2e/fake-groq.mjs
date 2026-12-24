// A stand-in for Groq, for tests only. It answers from what each test lines up, and keeps what it was sent.
import { createServer } from "node:http";

export async function startFakeGroq(port) {
  const state = { sent: [], photos: [], read: new Map(), names: {}, trouble: [] };
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks)), photo = Array.isArray(body.messages[1].content), user = body.messages[1].content;
    const kind = photo ? "photo" : body.response_format?.json_schema?.schema?.properties?.payments ? "read" : "names";
    state.sent.push({ kind, key: req.headers.authorization, text: photo ? body.messages[1].content[0].text : user, system: body.messages[0].content, image: photo ? user[1].image_url.url : null });
    const trouble = state.trouble.shift();
    if (trouble) { res.writeHead(trouble.status, { "content-type": "application/json", ...trouble.headers }); return res.end(trouble.body ?? "{}"); }
    const answer = kind === "photo" ? state.photos.shift() ?? "UNREADABLE"
      : kind === "read" ? JSON.stringify(state.read.get(user.split("\n")[0].trim()) ?? { payments: [] })
      : JSON.stringify({ answers: JSON.parse(user).map(({ n, name }) => ({ n, kind: "unclear", category: "unclear", ...state.names[name] })) });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: typeof answer === "string" ? answer : JSON.stringify(answer) } }] }));
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { ...state, state, close: () => { server.close(); server.closeAllConnections(); } };
}
