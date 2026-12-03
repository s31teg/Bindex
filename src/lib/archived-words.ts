/**
 * What an archived place says when something is asked of it that an archived
 * place cannot do. One function, so the page's refusal, the server's refusal
 * (the confirm action and the REST API) and the buttons that say why they
 * cannot act all use the same sentence, word for word.
 *
 * `name` is the nearest archived place: the place itself, or the place above
 * it that archived it.
 */
export type ArchivedAsk = "add" | "count";

export function archivedWords(name: string, ask: ArchivedAsk): string {
  return ask === "add"
    ? `${name} is archived, so nothing can be added here. Unarchive it first.`
    : `${name} is archived, so its stock cannot be checked. Unarchive it first.`;
}
