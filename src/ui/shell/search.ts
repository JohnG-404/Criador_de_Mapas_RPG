/** Texto sem acentos e em minúsculas, para buscas ("agua" acha "Água"). */
export function fold(text: string) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/** Todas as palavras da busca aparecem no texto? Busca vazia aceita tudo. */
export function matches(text: string, query: string) {
  const q = fold(query);
  if (!q) return true;
  const t = fold(text);
  return q.split(/\s+/).every((w) => t.includes(w));
}
