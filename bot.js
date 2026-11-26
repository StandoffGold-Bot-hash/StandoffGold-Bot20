const express = require('express');
const fs = require('fs');
const path = require('path');
const TelegramBot = require('node-telegram-bot-api');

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

const DATA_FILE = path.join(__dirname, 'users.json');

function loadUsers() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify({}, null, 2), 'utf8');
      return {};
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.error('Load users error:', err.message);
    return {};
  }
}

let usersDb = loadUsers();

function saveUsers() {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(usersDb, null, 2), 'utf8');
  } catch (err) {
    console.error('Save users error:', err.message);
  }
}

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getOrCreateUser(userId, profile = {}) {
  const id = String(userId || '').trim();
  if (!id) return null;

  if (!usersDb[id]) {
    usersDb[id] = {
      id,
      username: profile.username || '',
      firstName: profile.firstName || profile.first_name || 'Игрок',
      balance: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      lastDailyBonus: 0,
      channelBonusClaimed: false,
      orders: [],
      createdAt: new Date().toISOString()
    };
  } else {
    if (profile.username) usersDb[id].username = profile.username;
    if (profile.firstName || profile.first_name) {
      usersDb[id].firstName = profile.firstName || profile.first_name;
    }
    if (!Array.isArray(usersDb[id].orders)) {
      usersDb[id].orders = [];
    }
  }

  saveUsers();
  return usersDb[id];
}

app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/health', (req, res) => {
  res.json({ ok: true, url: APP_BASE_URL });
});

app.post('/api/user', (req, res) => {
  try {
    const { userId, username, firstName } = req.body || {};
    if (!userId) {
      return res.status(400).json({ ok: false, error: 'Не указан userId' });
    }
    const user = getOrCreateUser(userId, { username, firstName });
    return res.json({
      ok: true,
      user,
      config: {
        goldPriceUah: GOLD_PRICE_UAH,
        minDepositGold: MIN_DEPOSIT_GOLD,
        minWithdrawGold: MIN_WITHDRAW_GOLD,
        dailyBonusGold: DAILY_BONUS_GOLD,
        channelBonusGold: CHANNEL_BONUS_GOLD,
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
    const {
      userId,
      username,
      firstName,
      goldAmount,
      uahAmount,
      bank,
      receiptBase64,
      receiptName,
      receiptMime
    } = req.body || {};

    const numericUserId = String(userId || '').trim();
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

    const calculatedUah = Number.isFinite(Number(uahAmount)) && Number(uahAmount) > 0
      ? Number(uahAmount)
      : Math.round(numericGold * GOLD_PRICE_UAH * 100) / 100;

    const orderId = `DEP-${Math.floor(100000 + Math.random() * 900000)}`;
    const userRecord = getOrCreateUser(numericUserId, { username, firstName });

    const orderItem = {
      id: orderId,
      type: 'deposit',
      gold: numericGold,
      uah: calculatedUah,
      bank: String(bank || 'Не указан'),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    userRecord.orders.unshift(orderItem);
    saveUsers();

    const safeName = escapeHtml(userRecord.firstName || firstName || 'Игрок');
    const cleanUsername = String(userRecord.username || username || '').replace(/^@/, '');
    const safeUsername = cleanUsername ? `@${escapeHtml(cleanUsername)}` : 'без username';
    const safeBank = escapeHtml(bank || 'Не указан');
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
          filename: receiptName || 'receipt.jpg',
          contentType: receiptMime || 'image/jpeg'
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
    const { userId, username, firstName, goldAmount, playerId, skinInfo } = req.body || {};
    const numericUserId = String(userId || '').trim();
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

    const userRecord = getOrCreateUser(numericUserId, { username, firstName });
    if (Number(userRecord.balance || 0) < numericGold) {
      return res.status(400).json({ ok: false, error: 'Недостаточно голды на балансе' });
    }

    userRecord.balance = Math.round((Number(userRecord.balance) - numericGold) * 100) / 100;
    const orderId = `WDR-${Math.floor(100000 + Math.random() * 900000)}`;

    const orderItem = {
      id: orderId,
      type: 'withdraw',
      gold: numericGold,
      playerId: String(playerId || ''),
      skinInfo: String(skinInfo || ''),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    userRecord.orders.unshift(orderItem);
    saveUsers();

    const safeName = escapeHtml(userRecord.firstName || firstName || 'Игрок');
    const cleanUsername = String(userRecord.username || username || '').replace(/^@/, '');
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

app.post('/api/bonus/daily', (req, res) => {
  try {
    const { userId, username, firstName } = req.body || {};
    const userRecord = getOrCreateUser(userId, { username, firstName });
    if (!userRecord) {
      return res.status(400).json({ ok: false, error: 'Не указан userId' });
    }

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
    saveUsers();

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
    const { userId, username, firstName } = req.body || {};
    const userRecord = getOrCreateUser(userId, { username, firstName });
    if (!userRecord) {
      return res.status(400).json({ ok: false, error: 'Не указан userId' });
    }

    if (userRecord.channelBonusClaimed) {
      return res.status(400).json({ ok: false, error: 'Бонус за подписку уже получен' });
    }

    try {
      const member = await bot.getChatMember(CHANNEL_USERNAME, Number(userId));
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
        error: 'Не удалось проверить подписку. Убедитесь, что бот добавлен в канал администратором'
      });
    }

    userRecord.channelBonusClaimed = true;
    userRecord.balance = Math.round((Number(userRecord.balance || 0) + CHANNEL_BONUS_GOLD) * 100) / 100;
    saveUsers();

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

app.post('/api/game/result', (req, res) => {
  try {
    const { userId, username, firstName, deltaGold } = req.body || {};
    const userRecord = getOrCreateUser(userId, { username, firstName });
    const delta = Number(deltaGold);

    if (!userRecord || !Number.isFinite(delta)) {
      return res.status(400).json({ ok: false, error: 'Некорректные данные игры' });
    }

    const nextBalance = Math.round((Number(userRecord.balance || 0) + delta) * 100) / 100;
    if (nextBalance < 0) {
      return res.status(400).json({ ok: false, error: 'Недостаточно голды' });
    }

    userRecord.balance = nextBalance;
    saveUsers();

    return res.json({ ok: true, balance: userRecord.balance });
  } catch (err) {
    console.error('Game result error:', err?.message || err);
    return res.status(500).json({ ok: false, error: 'Ошибка сохранения результата' });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT} (${APP_BASE_URL})`);
});

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

bot.on('polling_error', (err) => {
  console.error('Polling error:', err?.message || err);
});

bot.onText(/\/start/, async (msg) => {
  try {
    const chatId = msg.chat.id;
    const from = msg.from || {};
    getOrCreateUser(from.id, {
      username: from.username,
      firstName: from.first_name
    });

    const safeName = escapeHtml(from.first_name || 'Игрок');

    await bot.sendMessage(
      chatId,
      `Привет, <b>${safeName}</b>! 👋\n\nДобро пожаловать в <b>Monl1sGold.Store</b> — открой мини-приложение по кнопке ниже.`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🚀 Открыть Monl1sGold.Store', web_app: { url: APP_BASE_URL } }],
            [{ text: '📢 Наш канал', url: CHANNEL_URL }]
          ]
        }
      }
    );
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

      const targetUser = getOrCreateUser(targetUserId);
      if (targetUser && Number.isFinite(goldToAdd) && goldToAdd > 0) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord && ord.status === 'approved') {
          await bot.answerCallbackQuery(query.id, { text: 'Уже подтверждено' });
          return;
        }
        if (ord) ord.status = 'approved';

        targetUser.balance = Math.round((Number(targetUser.balance || 0) + goldToAdd) * 100) / 100;
        targetUser.totalDeposited = Math.round((Number(targetUser.totalDeposited || 0) + goldToAdd) * 100) / 100;
        saveUsers();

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

      const targetUser = getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord) ord.status = 'rejected';
        saveUsers();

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

      const targetUser = getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord) ord.status = 'approved';
        if (Number.isFinite(goldAmt) && goldAmt > 0) {
          targetUser.totalWithdrawn = Math.round((Number(targetUser.totalWithdrawn || 0) + goldAmt) * 100) / 100;
        }
        saveUsers();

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

      const targetUser = getOrCreateUser(targetUserId);
      if (targetUser) {
        const ord = targetUser.orders.find((o) => o.id === orderId);
        if (ord && ord.status !== 'rejected') {
          ord.status = 'rejected';
          if (Number.isFinite(goldAmt) && goldAmt > 0) {
            targetUser.balance = Math.round((Number(targetUser.balance || 0) + goldAmt) * 100) / 100;
          }
          saveUsers();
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
