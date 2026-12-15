import { z } from 'zod';
export const LOCALES = ['ru', 'kk', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export type I18n = Record<Locale, string>;
export const locale = z.enum(LOCALES);
export const i18n = (max = 200, min = 1) => z.object({ ru: z.string().trim().min(min).max(max), kk: z.string().trim().min(min).max(max), en: z.string().trim().min(min).max(max) });
export const email = z.string().trim().toLowerCase().max(200).pipe(z.email());
export const password = z.string().min(8).max(128);
export const phone = z.string().transform((v) => {
  let d = v.replace(/\D/g, '');
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  if (d.length === 10) d = '7' + d;
  return '+' + d;
}).pipe(z.string().regex(/^\+7\d{10}$/));
export const id = z.coerce.number().int().positive().max(2147483647);
export const uuid = z.uuid();
export const price = z.coerce.number().int().min(0).max(10_000_000);
export const imageUrl = z.string().max(500).refine((v) => v === '' || v.startsWith('/uploads/') || /^https:\/\/images\.(unsplash|pexels)\.com\//.test(v), 'image_url');
const ids = z.array(id).max(20).default([]);
export const cartItem = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('product'), productId: id, sizeId: id.nullish(), doughId: id.nullish(), add: ids, remove: ids, qty: z.number().int().min(1).max(50) }),
  z.object({ kind: z.literal('custom'), sizeId: id, doughId: id, sauceId: id, add: ids, qty: z.number().int().min(1).max(50) }),
]);
export type CartItem = z.infer<typeof cartItem>;
export const cart = z.array(cartItem).max(40);
export const address = z.object({
  street: z.string().trim().min(2).max(120), house: z.string().trim().min(1).max(20), apartment: z.string().trim().max(20).default(''),
  floor: z.string().trim().max(10).default(''), entrance: z.string().trim().max(10).default(''),
  lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
});
