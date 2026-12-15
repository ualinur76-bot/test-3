export class AppError extends Error {
  constructor(public status: number, public code: string, public data?: unknown) { super(code); }
}
export const bad = (code: string, data?: unknown) => new AppError(400, code, data);
export const notFound = () => new AppError(404, 'not_found');
