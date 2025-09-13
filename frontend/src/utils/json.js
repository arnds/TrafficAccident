export function extractJSON(text) {
  const m = String(text||'').match(/(\{[\s\S]*\}|\[[\s\S]*\])/)
  if (!m) return null
  try { return JSON.parse(m[1]) } catch { return null }
}
