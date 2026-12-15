/** Письма и уведомления уходят после ответа. Встроенный режим дожидается их, иначе хостинг заморозит процесс */
const pending = new Set<Promise<unknown>>();
export function background(p: Promise<unknown>) { const t = p.catch((e) => console.error('[background]', e)).finally(() => pending.delete(t)); pending.add(t); }
export const drain = async () => { while (pending.size) await Promise.allSettled([...pending]); };
