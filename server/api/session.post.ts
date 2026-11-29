// Does nothing: local-only.ts answers it only for this board's session cookie
// and its printed token in the session header, so the tab can check a
// `#token=` fragment before it keeps it (app/plugins/session.client.ts).
export default defineEventHandler(() => ({ ok: true }))
