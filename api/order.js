// Серверна функція Vercel: приймає замовлення з форми на сайті та надсилає лист на Gmail.
// Адреса: POST /api/order
//
// Змінні середовища (Vercel → Project → Settings → Environment Variables):
//   GMAIL_USER          — ваша адреса Gmail, з якої надсилається лист (наприклад, tetyana.vokoshin@gmail.com)
//   GMAIL_APP_PASSWORD  — пароль застосунку Google (16 символів; потрібна двоетапна перевірка)
//   ORDER_TO            — (необов'язково) куди надсилати замовлення; якщо не задано — на GMAIL_USER
// Підтримуються й інші поширені назви: EMAIL_USER / EMAIL_PASS, SMTP_USER / SMTP_PASS, GMAIL_PASS.

const nodemailer = require('nodemailer');

const pick = (...names) => {
  for (const n of names) {
    const v = process.env[n];
    if (v && String(v).trim()) return String(v).trim();
  }
  return '';
};

const esc = (v) => String(v == null ? '' : v)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return send(res, 405, { ok: false, error: 'Метод не підтримується.' });
  }

  // Тіло запиту (Vercel зазвичай уже розбирає JSON, але підстрахуємось)
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = null; }
  }
  if (!body || typeof body !== 'object') {
    return send(res, 400, { ok: false, error: 'Некоректні дані замовлення. Оновіть сторінку й спробуйте ще раз.' });
  }

  // Захист від ботів: приховане поле має бути порожнім. Боту відповідаємо «успіхом», лист не шлемо.
  if (body.website) return send(res, 200, { ok: true });

  const name = clip(body.name, 100).replace(/\s+/g, ' ');
  const phone = clip(body.phone, 24);
  const comment = clip(body.comment, 1000);
  const orderId = clip(body.orderId, 64);
  const product = body.product && typeof body.product === 'object' ? body.product : {};
  const pCode = clip(product.code, 10);
  const pName = clip(product.name, 120);
  const pPrice = clip(product.price, 40);

  if (name.split(' ').filter(Boolean).length < 2) {
    return send(res, 400, { ok: false, error: 'Вкажіть, будь ласка, ім’я та прізвище.' });
  }
  if (!/^\+\d{9,15}$/.test(phone)) {
    return send(res, 400, { ok: false, error: 'Вкажіть коректний номер телефону.' });
  }

  const user = pick('GMAIL_USER', 'EMAIL_USER', 'SMTP_USER', 'GMAIL_EMAIL', 'GMAIL');
  const pass = pick('GMAIL_APP_PASSWORD', 'GMAIL_PASS', 'GMAIL_PASSWORD', 'EMAIL_PASS', 'EMAIL_PASSWORD', 'SMTP_PASS', 'APP_PASSWORD').replace(/\s+/g, '');
  const to = pick('ORDER_TO', 'ORDER_EMAIL', 'TO_EMAIL') || user;

  if (!user || !pass) {
    console.error('[order] Не задано змінні середовища: GMAIL_USER та/або GMAIL_APP_PASSWORD');
    return send(res, 500, { ok: false, error: 'Сервер замовлень ще не налаштований. Напишіть нам, будь ласка, у Telegram або Instagram.' });
  }

  const when = new Date().toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv' });
  const subject = `Нове замовлення: ${pName || 'виріб'} (#${pCode || '—'}) — ${name}`;

  const text = [
    'Нове замовлення з сайту TETI VOLOSHKA',
    '',
    `Виріб: ${pName} (код #${pCode})`,
    `Ціна: ${pPrice}`,
    '',
    `Ім’я: ${name}`,
    `Телефон: ${phone}`,
    `Коментар: ${comment || '—'}`,
    '',
    `Час: ${when}`,
    `ID замовлення: ${orderId || '—'}`,
  ].join('\n');

  const row = (k, v) => `<tr><td style="padding:6px 14px 6px 0;color:#595959;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:6px 0;color:#141414">${v}</td></tr>`;
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#141414">
    <h2 style="margin:0 0 4px;font-size:20px">Нове замовлення з сайту</h2>
    <p style="margin:0 0 16px;color:#B91C1C;font-weight:bold">TETI VOLOSHKA</p>
    <table style="border-collapse:collapse">
      ${row('Виріб', `<b>${esc(pName)}</b> (код #${esc(pCode)})`)}
      ${row('Ціна', esc(pPrice))}
      ${row('Ім’я', esc(name))}
      ${row('Телефон', `<a href="tel:${esc(phone)}" style="color:#B91C1C">${esc(phone)}</a>`)}
      ${row('Коментар', comment ? esc(comment).replace(/\n/g, '<br>') : '—')}
      ${row('Час', esc(when))}
      ${row('ID', `<span style="color:#9a9a9a">${esc(orderId || '—')}</span>`)}
    </table>
  </div>`;

  try {
    const transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
    });
    await transporter.sendMail({
      from: `"Сайт TETI VOLOSHKA" <${user}>`,
      to,
      subject,
      text,
      html,
      headers: orderId ? { 'X-Order-Id': orderId } : undefined,
    });
    return send(res, 200, { ok: true });
  } catch (err) {
    console.error('[order] Помилка відправки листа:', err && (err.code || ''), err && err.message);
    const authFail = err && (err.code === 'EAUTH' || err.responseCode === 535);
    return send(res, 502, {
      ok: false,
      error: authFail
        ? 'Не вдалося відправити замовлення: пошта сайту не налаштована. Напишіть нам, будь ласка, у Telegram.'
        : 'Не вдалося відправити замовлення. Спробуйте ще раз за хвилину.',
    });
  }
};
