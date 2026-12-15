export function call(r: { method: string; url: string; headers?: Record<string, string>; body?: Buffer; ip: string }): Promise<{ status: number; headers: Record<string, string | string[] | number | undefined>; body: Buffer }>;
export function afterRequest(): Promise<void>;
