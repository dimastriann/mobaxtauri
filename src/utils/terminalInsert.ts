type TerminalInsertHandler = (text: string, run: boolean) => boolean;

const handlers = new Map<string, TerminalInsertHandler>();

export function registerTerminalInsert(
  sessionId: string,
  handler: TerminalInsertHandler,
): () => void {
  handlers.set(sessionId, handler);
  return () => {
    if (handlers.get(sessionId) === handler) handlers.delete(sessionId);
  };
}

/** Insert text into a live terminal through its guarded input path. */
export function insertIntoTerminal(
  sessionId: string | null | undefined,
  text: string,
  run: boolean,
): boolean {
  if (!sessionId || !text) return false;
  const handler = handlers.get(sessionId);
  if (!handler) return false;
  return handler(text, run);
}
