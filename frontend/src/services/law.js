export async function loadLawFile(file) {
  const text = await file.text()
  const data = JSON.parse(text)
  const arr = Array.isArray(data) ? data
            : Array.isArray(data.items) ? data.items
            : Object.values(data)
  if (!Array.isArray(arr)) throw new Error('Bad law JSON structure')
  return arr
}

export function searchLawDatabase(lawDb, keywords) {
  if (!Array.isArray(lawDb)) return []
  const terms = (keywords||[]).map(t=>String(t||'').toLowerCase())
  return lawDb.filter(law => {
    const s = ((law.quote||'') + ' ' + (law.ref||'')).toLowerCase()
    return terms.some(t=> s.includes(t))
  })
}
