const express = require('express');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');
const { Redis } = require('@upstash/redis');

const app = express();
const PORT = process.env.PORT || 3000;

const BOT_TOKEN = process.env.BOT_TOKEN || '9090659541:AAF9tbrallHfG38Q6b6atqf1AvbyfWhepXY';
const ADMIN_ID = Number(process.env.ADMIN_ID || 5224967757);
const CHANNEL_URL = process.env.CHANNEL_URL || 'https://t.me/monl1sgold';
const CHANNEL_USERNAME = process.env.CHANNEL_USERNAME || '@monl1sgold';

const RAW_APP_URL = process.env.RENDER_EXTERNAL_URL || 'https://standoffgold-bot20.onrender.com';
const APP_BASE_URL = RAW_APP_URL.endsWith('/') ? RAW_APP_URL.slice(0, -1) : RAW_APP_URL;

const GOLD_PRICE_UAH = 0.35;
const MIN_DEPOSIT_GOLD = 100;
const MIN_WITHDRAW_GOLD = 100;
const DAILY_BONUS_GOLD = 5;
const CHANNEL_BONUS_GOLD = 15;
const REFERRAL_BONUS_GOLD = 15;

const REDIS_USERS_KEY = process.env.REDIS_USERS_KEY || 'standoffgold:users';

const redis =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? new Redis({
        url: process.env.UPSTASH_REDIS_REST_URL,
        token: process.env.UPSTASH_REDIS_REST_TOKEN
      })
    : Redis.fromEnv();

let usersDb = {};
let saveQueue = Promise.resolve();

async function loadUsers() {
  try {
    const data = await redis.get(REDIS_USERS_KEY);
    if (!data) {
      await redis.set(REDIS_USERS_KEY, {});
      usersDb = {};
      return usersDb;
    }

    if (typeof data === 'string') {
      const parsed = JSON.parse(data || '{}');
      usersDb = parsed && typeof parsed === 'object' ? parsed : {};
      return usersDb;
    }

    usersDb = typeof data === 'object' ? data : {};
    return usersDb;
  } catch (err) {
    console.error('Load users from Redis error:', err?.message || err);
    usersDb = {};
    return usersDb;
  }
}

function saveUsers() {
  const snapshot = JSON.parse(JSON.stringify(usersDb));
  saveQueue = saveQueue
    .then(async () => {
      await redis.set(REDIS_USERS_KEY, snapshot);
    })
    .catch((err) => {
      console.error('Save users to Redis error:', err?.message || err);
    });
  return saveQueue;
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveUserId(body = {}) {
  const raw =
    body.userId ??
    body.user_id ??
    body.id ??
    body.tgId ??
    body.tg_id ??
    (body.user && (body.user.id ?? body.user.userId)) ??
    '';
  const cleaned = String(raw).trim();
  return /^\d+$/.test(cleaned) ? cleaned : '';
}

async function getOrCreateUser(userId, profile = {}, referrerId = '') {
  const id = String(userId || '').trim();
  if (!/^\d+$/.test(id)) return null;

  const isNew = !usersDb[id];

  if (isNew) {
    usersDb[id] = {
      id,
      username: profile.username || '',
      firstName: profile.firstName || profile.first_name || 'Игрок',
      balance: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      lastDailyBonus: 0,
      channelBonusClaimed: false,
      referredBy: '',
      referrals: [],
      orders: [],
      createdAt: new Date().toISOString()
    };

    const refId = String(referrerId || '').trim();
    if (/^\d+$/.test(refId) && refId !== id && usersDb[refId]) {
      usersDb[id].referredBy = refId;
      usersDb[refId].referrals = Array.isArray(usersDb[refId].referrals) ? usersDb[refId].referrals : [];
      if (!usersDb[refId].referrals.includes(id)) {
        usersDb[refId].referrals.push(id);
        usersDb[refId].balance = Math.round((Number(usersDb[refId].balance || 0) + REFERRAL_BONUS_GOLD) * 100) / 100;
      }
    }
  } else {
    if (profile.username) usersDb[id].username = profile.username;
    if (profile.firstName || profile.first_name) {
      usersDb[id].firstName = profile.firstName || profile.first_name;
    }
    if (!Array.isArray(usersDb[id].orders)) usersDb[id].orders = [];
    if (!Array.isArray(usersDb[id].referrals)) usersDb[id].referrals = [];
  }

  await saveUsers();
  return usersDb[id];
}

app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
  res.json({ ok: true, url: APP_BASE_URL, storage: 'upstash-redis' });
});

app.post('/api/user', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    const user = await getOrCreateUser(
      numericUserId,
      {
        username: body.username || body.user?.username,
        firstName: body.firstName || body.first_name || body.user?.first_name
      },
      body.referrerId || body.startParam || body.start_param || ''
    );

    return res.json({
      ok: true,
      user,
      config: {
        goldPriceUah: GOLD_PRICE_UAH,
        minDepositGold: MIN_DEPOSIT_GOLD,
        minWithdrawGold: MIN_WITHDRAW_GOLD,
        dailyBonusGold: DAILY_BONUS_GOLD,
        channelBonusGold: CHANNEL_BONUS_GOLD,
        referralBonusGold: REFERRAL_BONUS_GOLD,
        channelUrl: CHANNEL_URL
      }
    });
  } catch (err) {
    console.error('API /api/user error:', err.message);
    return res.status(500).json({ ok: false, error: 'Ошибка загрузки профиля' });
  }
});

app.post('/api/deposit', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    const goldAmount = body.goldAmount ?? body.gold_amount ?? body.amount ?? body.gold;
    const uahAmount = body.uahAmount ?? body.uah_amount ?? body.uah;
    const bank = body.bank ?? body.bankName ?? 'Не указан';
    const receiptBase64 =
      body.receiptBase64 ??
      body.receipt_base64 ??
      body.photoBase64 ??
      body.photo ??
      body.receipt ??
      body.image ??
      '';
    const receiptName = body.receiptName ?? body.receipt_name ?? body.fileName ?? 'receipt.jpg';
    const receiptMime = body.receiptMime ?? body.receipt_mime ?? body.mimeType ?? 'image/jpeg';

    const numericGold = Number(goldAmount);

    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    if (!Number.isFinite(numericGold) || numericGold < MIN_DEPOSIT_GOLD) {
      return res.status(400).json({
        ok: false,
        error: `Минимальная сумма пополнения ${MIN_DEPOSIT_GOLD} G`
      });
    }

    if (!receiptBase64) {
      return res.status(400).json({ ok: false, error: 'Прикрепите скриншот чека' });
    }

    const cleanBase64 = String(receiptBase64).replace(/^data:[^;]+;base64,/, '');
    const fileBuffer = Buffer.from(cleanBase64, 'base64');

    if (!fileBuffer.length) {
      return res.status(400).json({ ok: false, error: 'Файл чека пустой или повреждён' });
    }

    const calculatedUah =
      Number.isFinite(Number(uahAmount)) && Number(uahAmount) > 0
        ? Number(uahAmount)
        : Math.round(numericGold * GOLD_PRICE_UAH * 100) / 100;

    const orderId = `DEP-${Math.floor(100000 + Math.random() * 900000)}`;
    const userRecord = await getOrCreateUser(numericUserId, {
      username: body.username || body.user?.username,
      firstName: body.firstName || body.first_name || body.user?.first_name
    });

    const orderItem = {
      id: orderId,
      type: 'deposit',
      gold: numericGold,
      uah: calculatedUah,
      bank: String(bank),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    userRecord.orders.unshift(orderItem);
    await saveUsers();

    const safeName = escapeHtml(userRecord.firstName || body.firstName || body.first_name || 'Игрок');
    const cleanUsername = String(userRecord.username || body.username || body.user?.username || '').replace(/^@/, '');
    const safeUsername = cleanUsername ? `@${escapeHtml(cleanUsername)}` : 'без username';
    const safeBank = escapeHtml(bank);
    const safeOrderId = escapeHtml(orderId);
    const safeUserId = escapeHtml(numericUserId);

    const caption =
      `<b>ЗАЯВКА НА ПОПОЛНЕНИЕ #${safeOrderId}</b>\n\n` +
      `Игрок: <b>${safeName}</b> (${safeUsername})\n` +
      `ID: <code>${safeUserId}</code>\n` +
      `Сумма: <b>${escapeHtml(numericGold)} G</b>\n` +
      `К оплате: <b>${escapeHtml(calculatedUah)} грн</b>\n` +
      `Банк: <b>${safeBank}</b>`;

    if (ADMIN_ID) {
      await bot.sendPhoto(
        ADMIN_ID,
        fileBuffer,
        {
          caption,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [
                { text: '✅ Подтвердить', callback_data: `approve_dep_${numericUserId}_${orderId}_${numericGold}` },
                { text: '❌ Отклонить', callback_data: `reject_dep_${numericUserId}_${orderId}` }
              ]
            ]
          }
        },
        {
          filename: receiptName,
          contentType: receiptMime
        }
      );
    }

    return res.json({
      ok: true,
      orderId,
      order: orderItem,
      message: `Заявка #${orderId} отправлена`
    });
  } catch (err) {
    console.error('Deposit error:', err?.message || err);
    return res.status(500).json({
      ok: false,
      error: 'Ошибка создания заявки'
    });
  }
});

app.post('/api/withdraw', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    const goldAmount = body.goldAmount ?? body.gold_amount ?? body.amount ?? body.gold;
    const playerId = body.playerId ?? body.player_id ?? body.gameId ?? body.game_id ?? '';
    const skinInfo = body.skinInfo ?? body.skin_info ?? body.skin ?? body.item ?? '';
    const numericGold = Number(goldAmount);

    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    if (!Number.isFinite(numericGold) || numericGold < MIN_WITHDRAW_GOLD) {
      return res.status(400).json({
        ok: false,
        error: `Минимальная сумма вывода ${MIN_WITHDRAW_GOLD} G`
      });
    }

    const userRecord = await getOrCreateUser(numericUserId, {
      username: body.username || body.user?.username,
      firstName: body.firstName || body.first_name || body.user?.first_name
    });

    if (Number(userRecord.balance || 0) < numericGold) {
      return res.status(400).json({ ok: false, error: 'Недостаточно голды на балансе' });
    }

    userRecord.balance = Math.round((Number(userRecord.balance) - numericGold) * 100) / 100;
    const orderId = `WDR-${Math.floor(100000 + Math.random() * 900000)}`;

    const orderItem = {
      id: orderId,
      type: 'withdraw',
      gold: numericGold,
      playerId: String(playerId),
      skinInfo: String(skinInfo),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    userRecord.orders.unshift(orderItem);
    await saveUsers();

    const safeName = escapeHtml(userRecord.firstName || body.firstName || body.first_name || 'Игрок');
    const cleanUsername = String(userRecord.username || body.username || body.user?.username || '').replace(/^@/, '');
    const safeUsername = cleanUsername ? `@${escapeHtml(cleanUsername)}` : 'без username';

    if (ADMIN_ID) {
      const text =
        `<b>ЗАЯВКА НА ВЫВОД #${escapeHtml(orderId)}</b>\n\n` +
        `Игрок: <b>${safeName}</b> (${safeUsername})\n` +
        `ID Telegram: <code>${escapeHtml(numericUserId)}</code>\n` +
        `ID в игре: <code>${escapeHtml(playerId || 'не указан')}</code>\n` +
        `Скин / лот: <b>${escapeHtml(skinInfo || 'не указан')}</b>\n` +
        `Сумма: <b>${escapeHtml(numericGold)} G</b>`;

      await bot.sendMessage(ADMIN_ID, text, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Выплачено', callback_data: `approve_wdr_${numericUserId}_${orderId}_${numericGold}` },
              { text: '↩️ Вернуть баланс', callback_data: `reject_wdr_${numericUserId}_${orderId}_${numericGold}` }
            ]
          ]
        }
      });
    }

    return res.json({
      ok: true,
      orderId,
      balance: userRecord.balance,
      order: orderItem
    });
  } catch (err) {
    console.error('Withdraw error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Ошибка создания заявки на вывод' });
  }
});

app.post('/api/bonus/daily', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    const userRecord = await getOrCreateUser(numericUserId, {
      username: body.username || body.user?.username,
      firstName: body.firstName || body.first_name || body.user?.first_name
    });

    const now = Date.now();
    const cooldownMs = 24 * 60 * 60 * 1000;
    const elapsed = now - Number(userRecord.lastDailyBonus || 0);

    if (elapsed < cooldownMs) {
      const leftHours = Math.ceil((cooldownMs - elapsed) / (60 * 60 * 1000));
      return res.status(400).json({
        ok: false,
        error: `Ежедневный бонус будет доступен через ~${leftHours} ч.`
      });
    }

    userRecord.lastDailyBonus = now;
    userRecord.balance = Math.round((Number(userRecord.balance || 0) + DAILY_BONUS_GOLD) * 100) / 100;
    await saveUsers();

    return res.json({
      ok: true,
      reward: DAILY_BONUS_GOLD,
      balance: userRecord.balance
    });
  } catch (err) {
    console.error('Daily bonus error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Ошибка получения бонуса' });
  }
});

app.post('/api/bonus/channel', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    const userRecord = await getOrCreateUser(numericUserId, {
      username: body.username || body.user?.username,
      firstName: body.firstName || body.first_name || body.user?.first_name
    });

    if (userRecord.channelBonusClaimed) {
      return res.status(400).json({ ok: false, error: 'Бонус за подписку уже получен' });
    }

    try {
      const member = await bot.getChatMember(CHANNEL_USERNAME, Number(numericUserId));
      const allowedStatuses = ['member', 'administrator', 'creator'];
      if (!member || !allowedStatuses.includes(member.status)) {
        return res.status(400).json({
          ok: false,
          error: `Подпишитесь на канал ${CHANNEL_USERNAME} и повторите проверку`
        });
      }
    } catch (subErr) {
      console.error('Channel check error:', subErr?.message || subErr);
      return res.status(400).json({
        ok: false,
        error: 'Не удалось проверить подписку. Проверьте, что бот добавлен в канал администратором'
      });
    }

    userRecord.channelBonusClaimed = true;
    userRecord.balance = Math.round((Number(userRecord.balance || 0) + CHANNEL_BONUS_GOLD) * 100) / 100;
    await saveUsers();

    return res.json({
      ok: true,
      reward: CHANNEL_BONUS_GOLD,
      balance: userRecord.balance
    });
  } catch (err) {
    console.error('Channel bonus error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Ошибка начисления бонуса' });
  }
});

app.post('/api/game/result', async (req, res) => {
  try {
    const body = req.body || {};
    const numericUserId = resolveUserId(body);
    const delta = Number(body.deltaGold ?? body.delta_gold ?? body.delta ?? 0);

    if (!numericUserId) {
      return res.status(400).json({ ok: false, error: 'Не найден ID пользователя' });
    }

    const userRecord = await getOrCreateUser(numericUserId, {
      username: body.username || body.user?.username,
      firstName: body.firstName || body.first_name || body.user?.first_name
    });

    if (!Number.isFinite(delta)) {
      return res.status(400).json({ ok: false, error: 'Некорректные данные игры' });
    }

    const nextBalance = Math.round((Number(userRecord.balance || 0) + delta) * 100) / 100;
    if (nextBalance < 0) {
      return res.status(400).json({ ok: false, error: 'Недостаточно голды' });
    }

    userRecord.balance = nextBalance;
    await saveUsers();

    return res.json({ ok: true, balance: userRecord.balance });
  } catch (err) {
    console.error('Game result error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Ошибка сохранения результата' });
  }
});

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

bot.on('polling_error', (err) => {
  console.error('Polling error:', err?.message || err);
});

bot.onText(/\/start(?:\s+(.+))?/, async (msg, match) => {
  try {
    const chatId = msg.chat.id;
    const from = msg.from || {};
    const startParam = match && match[1] ? String(match[1]).trim() : '';
    const refId = startParam.startsWith('ref_') ? startParam.replace('ref_', '') : startParam;

    await getOrCreateUser(
      from.id,
      {
        username: from.username,
        firstName: from.first_name
      },
      refId
    );

    const safeName = escapeHtml(from.first_name || 'Игрок');
    const welcomeText =
      `🔥 <b>Monl1sGold.Store — Магазин голды Standoff 2</b>\n\n` +
      `Привет, <b>${safeName}</b>! 👋\n` +
      `💎 Курс: <b>100 G = 35 грн</b>\n` +
      `🎁 Бонус <b>5 G</b> каждые 24 часа, <b>15 G</b> за подписку на канал и <b>+15 G</b> за друга!\n` +
      `🚀 Игра «Ракетка» внутри приложения\n\n` +
      `Нажмите кнопку ниже, чтобы открыть приложение ⚡`;

    await bot.sendMessage(chatId, welcomeText, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 Открыть Monl1sGold.Store', web_app: { url: APP_BASE_URL } }],
          [{ text: '📢 Наш канал', url: CHANNEL_URL }]
        ]
      }
    });
  } catch (err) {
    console.error('/start error:', err?.message || err);
  }
});

bot.on('callback_query', async (query) => {
  const data = String(query.data || '');
  const clickerId = Number(query.from?.id || 0);

  try {
    if (ADMIN_ID && clickerId !== ADMIN_ID) {
      await bot.answerCallbackQuery(query.id, {
        text: 'Только администратор может обрабатывать заявки',
        show_alert: true
      });
      return;
    }

    if (data.startsWith('approve_dep_')) {
      const parts = data.replace('approve_dep_', '').split('_');
      const targetUserId = parts[0];
      const goldToAdd = Number(parts[parts.length - 1]);
      const orderId = parts.slice(1, -1).join('_');

      const targetUser = await getOrCreateUser(targetUserId);
      if (targetUser && Number.isFinite(goldToAdd) && goldToAdd > 0) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord && ord.status === 'approved') {
          await bot.answerCallbackQuery(query.id, { text: 'Уже подтверждено' });
          return;
        }
        if (ord) ord.status = 'approved';

        targetUser.balance = Math.round((Number(targetUser.balance || 0) + goldToAdd) * 100) / 100;
        targetUser.totalDeposited = Math.round((Number(targetUser.totalDeposited || 0) + goldToAdd) * 100) / 100;
        await saveUsers();

        try {
          await bot.sendMessage(
            targetUserId,
            `✅ Пополнение <b>#${escapeHtml(orderId)}</b> подтверждено! На ваш баланс начислено <b>+${escapeHtml(goldToAdd)} G</b> 💎`,
            { parse_mode: 'HTML' }
          );
        } catch (_) {}
      }

      if (query.message?.caption) {
        await bot.editMessageCaption(
          `${query.message.caption}\n\n✅ <b>Подтверждено (+${escapeHtml(goldToAdd)} G)</b>`,
          {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id,
            parse_mode: 'HTML'
          }
        );
      }

      await bot.answerCallbackQuery(query.id, { text: `Начислено +${goldToAdd} G` });
      return;
    }

    if (data.startsWith('reject_dep_')) {
      const parts = data.replace('reject_dep_', '').split('_');
      const targetUserId = parts[0];
      const orderId = parts.slice(1).join('_');

      const targetUser = await getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord) ord.status = 'rejected';
        await saveUsers();

        try {
          await bot.sendMessage(
            targetUserId,
            `❌ Заявка на пополнение <b>#${escapeHtml(orderId)}</b> отклонена.`,
            { parse_mode: 'HTML' }
          );
        } catch (_) {}
      }

      if (query.message?.caption) {
        await bot.editMessageCaption(
          `${query.message.caption}\n\n❌ <b>Отклонено</b>`,
          {
            chat_id: query.message.chat.id,
            message_id: query.message.message_id,
            parse_mode: 'HTML'
          }
        );
      }

      await bot.answerCallbackQuery(query.id, { text: 'Заявка отклонена' });
      return;
    }

    if (data.startsWith('approve_wdr_')) {
      const parts = data.replace('approve_wdr_', '').split('_');
      const targetUserId = parts[0];
      const goldAmt = Number(parts[parts.length - 1]);
      const orderId = parts.slice(1, -1).join('_');

      const targetUser = await getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord) ord.status = 'approved';
        if (Number.isFinite(goldAmt) && goldAmt > 0) {
          targetUser.totalWithdrawn = Math.round((Number(targetUser.totalWithdrawn || 0) + goldAmt) * 100) / 100;
        }
        await saveUsers();

        try {
          await bot.sendMessage(
            targetUserId,
            `✅ Заявка на вывод <b>#${escapeHtml(orderId)}</b> выполнена!`,
            { parse_mode: 'HTML' }
          );
        } catch (_) {}
      }

      if (query.message?.text) {
        await bot.editMessageText(`${query.message.text}\n\n✅ <b>Выплачено</b>`, {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        });
      }

      await bot.answerCallbackQuery(query.id, { text: 'Вывод подтверждён' });
      return;
    }

    if (data.startsWith('reject_wdr_')) {
      const parts = data.replace('reject_wdr_', '').split('_');
      const targetUserId = parts[0];
      const goldAmt = Number(parts[parts.length - 1]);
      const orderId = parts.slice(1, -1).join('_');

      const targetUser = await getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord && ord.status !== 'rejected') {
          ord.status = 'rejected';
          if (Number.isFinite(goldAmt) && goldAmt > 0) {
            targetUser.balance = Math.round((Number(targetUser.balance || 0) + goldAmt) * 100) / 100;
          }
          await saveUsers();
        }

        try {
          await bot.sendMessage(
            targetUserId,
            `↩️ Заявка на вывод <b>#${escapeHtml(orderId)}</b> отклонена, голда возвращена на баланс.`,
            { parse_mode: 'HTML' }
          );
        } catch (_) {}
      }

      if (query.message?.text) {
        await bot.editMessageText(`${query.message.text}\n\n↩️ <b>Отклонено, баланс возвращён</b>`, {
          chat_id: query.message.chat.id,
          message_id: query.message.message_id,
          parse_mode: 'HTML'
        });
      }

      await bot.answerCallbackQuery(query.id, { text: 'Баланс возвращён' });
    }
  } catch (err) {
    console.error('Callback error:', err?.message || err);
    try {
      await bot.answerCallbackQuery(query.id, { text: 'Ошибка обработки', show_alert: false });
    } catch (_) {}
  }
});

(async () => {
  await loadUsers();
  app.listen(PORT, () => {
    console.log(`Server running on port ${PORT} (${APP_BASE_URL}) with Upstash Redis`);
  });
})();
