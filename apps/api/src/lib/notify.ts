import { config } from '../config.js';
import { db, one } from '../db.js';
import { sendMail } from './mail.js';
import type { I18n, Locale } from './schemas.js';

export type OrderEvent = 'placed' | 'paid' | 'payment_failed' | 'confirmed' | 'cooking' | 'on_way' | 'ready' | 'delivered' | 'cancelled' | 'refunded';
const N: Record<OrderEvent, [I18n, I18n]> = {
  placed: [{ ru: 'Заказ {n} оформлен', kk: '{n} тапсырысы рәсімделді', en: 'Order {n} placed' }, { ru: 'Мы получили заказ и скоро его подтвердим. Ориентировочно к {t}.', kk: 'Тапсырысты алдық, жақында растаймыз. Шамамен {t}.', en: 'We have your order and will confirm it shortly. Expected around {t}.' }],
  paid: [{ ru: 'Оплата заказа {n} прошла', kk: '{n} тапсырысының төлемі өтті', en: 'Payment for order {n} received' }, { ru: 'Банк подтвердил платёж на {s}.', kk: 'Банк {s} төлемді растады.', en: 'The bank confirmed your payment of {s}.' }],
  payment_failed: [{ ru: 'Оплата заказа {n} не прошла', kk: '{n} тапсырысының төлемі өтпеді', en: 'Payment for order {n} failed' }, { ru: 'Деньги не списаны. Попробуйте ещё раз на странице заказа.', kk: 'Ақша алынған жоқ. Тапсырыс бетінде қайталап көріңіз.', en: 'You were not charged. Try again on the order page.' }],
  confirmed: [{ ru: 'Заказ {n} подтверждён', kk: '{n} тапсырысы расталды', en: 'Order {n} confirmed' }, { ru: 'Передаём на кухню. Ориентировочно к {t}.', kk: 'Асүйге береміз. Шамамен {t}.', en: 'It is going to the kitchen. Expected around {t}.' }],
  cooking: [{ ru: 'Заказ {n} готовится', kk: '{n} тапсырысы дайындалып жатыр', en: 'Order {n} is being made' }, { ru: 'Пицца уже у печи.', kk: 'Пицца пеш жанында.', en: 'Your pizza is at the oven.' }],
  on_way: [{ ru: 'Заказ {n} у курьера', kk: '{n} тапсырысы курьерде', en: 'Order {n} is on its way' }, { ru: 'Курьер выехал. Ориентировочно будет к {t}.', kk: 'Курьер шықты. Шамамен {t} келеді.', en: 'The courier has left. Expected around {t}.' }],
  ready: [{ ru: 'Заказ {n} можно забирать', kk: '{n} тапсырысын алуға болады', en: 'Order {n} is ready to collect' }, { ru: 'Заказ ждёт вас в пиццерии.', kk: 'Тапсырыс пиццерияда күтіп тұр.', en: 'Your order is waiting at the pizzeria.' }],
  delivered: [{ ru: 'Заказ {n} получен', kk: '{n} тапсырысы алынды', en: 'Order {n} completed' }, { ru: 'Приятного аппетита! Оцените блюда, это поможет другим гостям.', kk: 'Ас болсын! Тағамдарды бағалаңыз, бұл басқа қонақтарға көмектеседі.', en: 'Enjoy your meal! Rate the dishes to help other guests.' }],
  cancelled: [{ ru: 'Заказ {n} отменён', kk: '{n} тапсырысы тоқтатылды', en: 'Order {n} cancelled' }, { ru: 'Списанные бонусы вернулись на счёт. Если вы платили онлайн, деньги вернутся на карту.', kk: 'Жұмсалған бонустар шотқа қайтарылды. Онлайн төлеген болсаңыз, ақша картаға қайтады.', en: 'Any bonuses used are back on your account. Online payments are returned to your card.' }],
  refunded: [{ ru: 'Возврат по заказу {n}', kk: '{n} тапсырысы бойынша қайтарым', en: 'Refund for order {n}' }, { ru: 'Мы отправили возврат в банк. Срок зачисления зависит от банка.', kk: 'Қайтарымды банкке жібердік. Түсу мерзімі банкке байланысты.', en: 'We sent the refund to the bank. Timing depends on your bank.' }],
};
export async function notifyOrder(orderId: string, event: OrderEvent) {
  try {
    const o = await one(db, 'SELECT * FROM orders WHERE id=$1', [orderId]);
    if (!o) return;
    const fill = (x: I18n, l: Locale) => x[l].replace('{n}', o.number).replace('{s}', `${o.total.toLocaleString('ru-RU')} ₸`)
      .replace('{t}', new Intl.DateTimeFormat('ru-RU', { timeZone: config.TIME_ZONE, hour: '2-digit', minute: '2-digit' }).format(new Date(o.eta_at)));
    const all = (x: I18n): I18n => ({ ru: fill(x, 'ru'), kk: fill(x, 'kk'), en: fill(x, 'en') });
    const [title, body] = N[event];
    if (o.user_id) await db.query('INSERT INTO notifications(user_id,order_id,type,title,body) VALUES($1,$2,$3,$4,$5)', [o.user_id, o.id, event, JSON.stringify(all(title)), JSON.stringify(all(body))]);
    const l = o.locale as Locale; const lines = [fill(body, l)];
    if (event === 'placed') {
      const items = await db.query('SELECT title,qty,total FROM order_items WHERE order_id=$1 ORDER BY id', [o.id]);
      lines.push(items.map((i: any) => `${i.title[l]} x ${i.qty}: ${i.total.toLocaleString('ru-RU')} ₸`).join('\n'), { ru: 'Итого', kk: 'Барлығы', en: 'Total' }[l] + `: ${o.total.toLocaleString('ru-RU')} ₸`);
    }
    await sendMail(o.email, fill(title, l), lines, { label: { ru: 'Следить за заказом', kk: 'Тапсырысты бақылау', en: 'Track order' }[l], url: `${config.APP_URL}/${l}/order/${o.token}` });
  } catch (e) { console.error('[notify]', e); }
}
