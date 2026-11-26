const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const TelegramBot = require('node-telegram-bot-api');

// === НАЛАШТУВАННЯ ===
const TOKEN = '9090659541:AAF9tbrallHfG38Q6b6atqf1AvbyfWhepXY';
const ADMIN_ID = 5224967757;
const BOT_USERNAME = 'so2_gold_market_bot';

// Вкажи сюди реальну адресу вашого Web Service на Render після створення сервісу
// Наприклад: 'https://monlis-gold-store.onrender.com'
const APP_BASE_URL = process.env.RENDER_EXTERNAL_URL || 'https://standoffgold-bot20.onrender.com';
const WEBAPP_URL = APP_BASE_URL.endsWith('/') ? APP_BASE_URL : `${APP_BASE_URL}/`;

// Вкажіть посилання на канал у форматі https://t.me/... та ID/username для перевірки підписки
const CHANNEL_URL = 'https://t.me/monl1sgold';
const CHANNEL_CHECK_ID = '@monl1sgold';

const RATE_PER_100 = 35; // 100 G = 35 грн
const MARKET_FEE = 0.8; // Комісія ринку 20%
const MIN_DEPOSIT = 100;
const MIN_WITHDRAW = 100;
const DAILY_BONUS = 5;
const SUB_BONUS = 15;
const REF_BONUS = 15;
const PORT = process.env.PORT || 3000;

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({ storage: multer.memoryStorage() });
const bot = new TelegramBot(TOKEN, { polling: true });

// Нижня кнопка меню бота для відкриття Mini App
bot.setChatMenuButton({
  menu_button: {
    type: 'web_app',
    text: 'Monl1sGold.Store',
    web_app: { url: WEBAPP_URL }
  }
}).catch((err) => console.error('Menu button error:', err.message));

const DB_FILE = path.join(__dirname, 'db.json');

function readDB() {
  if (!fs.existsSync(DB_FILE)) {
    fs.writeFileSync(DB_FILE, JSON.stringify({ users: {}, orders: [] }, null, 2));
  }
  return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
}

function writeDB(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function getUser(db, userId, username = '', firstName = 'Игрок') {
  const id = String(userId);
  if (!db.users[id]) {
    db.users[id] = {
      id,
      username: username || '',
      firstName: firstName || 'Игрок',
      goldBalance: 0,
      totalDeposited: 0,
      totalWithdrawn: 0,
      lastDailyClaim: 0,
      channelClaimed: false,
      invitedBy: null,
      referralsCount: 0,
      referralEarned: 0,
      createdAt: new Date().toISOString()
    };
  } else {
    if (username) db.users[id].username = username;
    if (firstName) db.users[id].firstName = firstName;
    if (typeof db.users[id].lastDailyClaim !== 'number') db.users[id].lastDailyClaim = 0;
    if (typeof db.users[id].channelClaimed !== 'boolean') db.users[id].channelClaimed = false;
    if (typeof db.users[id].referralsCount !== 'number') db.users[id].referralsCount = 0;
    if (typeof db.users[id].referralEarned !== 'number') db.users[id].referralEarned = 0;
  }
  return db.users[id];
}

// === /START ТА РЕФЕРАЛЬНА ПРОГРАМА ===
bot.onText(/\/start(?:\s+(.+))?/, async (msg, match) => {
  const chatId = msg.chat.id;
  const userId = String(msg.from.id);
  const startParam = match && match[1] ? match[1].trim() : null;

  const db = readDB();
  const isNewUser = !db.users[userId];
  const user = getUser(db, userId, msg.from.username, msg.from.first_name);

  if (isNewUser && startParam && startParam.startsWith('ref_')) {
    const refId = startParam.replace('ref_', '');
    if (refId && refId !== userId && db.users[refId]) {
      user.invitedBy = refId;
      const inviter = db.users[refId];
      inviter.referralsCount = (inviter.referralsCount || 0) + 1;
      inviter.referralEarned = Number(((inviter.referralEarned || 0) + REF_BONUS).toFixed(2));
      inviter.goldBalance = Number(((inviter.goldBalance || 0) + REF_BONUS).toFixed(2));

      bot.sendMessage(
        refId,
        `🎉 *Новый реферал!*\nПо вашей ссылке зашёл @${user.username || user.firstName}.\nНа ваш баланс начислено *+${REF_BONUS} G*!`,
        { parse_mode: 'Markdown' }
      ).catch(() => {});
    }
  }

  writeDB(db);

  await bot.sendMessage(
    chatId,
    `🔥 *Monl1sGold.Store — Магазин голды Standoff 2*\n\n` +
    `💎 Курс: *100 G = ${RATE_PER_100} грн*\n` +
    `🎁 Бонус *${DAILY_BONUS} G* каждые 24 часа, *${SUB_BONUS} G* за подписку на канал и *+${REF_BONUS} G* за друга!\n` +
    `🚀 Игра *«Ракетка»* внутри приложения\n\n` +
    `Нажмите кнопку ниже, чтобы открыть приложение 👇`,
    {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🎮 Открыть Monl1sGold.Store', web_app: { url: WEBAPP_URL } }],
          [{ text: '📢 Наш канал', url: CHANNEL_URL }]
        ]
      }
    }
  );
});

// === API ДЛЯ MINI APP ===
app.get('/api/user/:id', (req, res) => {
  try {
    const db = readDB();
    const user = getUser(db, req.params.id);
    writeDB(db);

    const orders = db.orders
      .filter((o) => String(o.userId) === String(req.params.id))
      .slice(-40)
      .reverse();

    res.json({
      success: true,
      user,
      orders,
      config: {
        botUsername: BOT_USERNAME,
        channelUrl: CHANNEL_URL,
        ratePer100: RATE_PER_100,
        minDeposit: MIN_DEPOSIT,
        minWithdraw: MIN_WITHDRAW,
        dailyBonus: DAILY_BONUS,
        subBonus: SUB_BONUS,
        refBonus: REF_BONUS
      }
    });
  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ success: false, error: 'Ошибка чтения данных пользователя' });
  }
});

// Бонус +5 G раз на 24 години
app.post('/api/bonus/daily', (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) return res.status(400).json({ success: false, error: 'Не указан ID пользователя' });

    const db = readDB();
    const user = getUser(db, userId);
    const now = Date.now();
    const cooldown = 24 * 60 * 60 * 1000;

    if (now - user.lastDailyClaim < cooldown) {
      const remainingMs = cooldown - (now - user.lastDailyClaim);
      return res.status(400).json({ success: false, error: 'cooldown', remainingMs });
    }

    user.lastDailyClaim = now;
    user.goldBalance = Number((user.goldBalance + DAILY_BONUS).toFixed(2));
    writeDB(db);

    res.json({ success: true, balance: user.goldBalance, lastDailyClaim: user.lastDailyClaim });
  } catch (err) {
    console.error('Daily bonus error:', err);
    res.status(500).json({ success: false, error: 'Ошибка начисления ежедневного бонуса' });
  }
});

// Бонус +15 G за підписку на канал
app.post('/api/bonus/channel', async (req, res) => {
  try {
    const { userId } = req.body || {};
    if (!userId) return res.status(400).json({ success: false, error: 'Не указан ID пользователя' });

    const db = readDB();
    const user = getUser(db, userId);

    if (user.channelClaimed) {
      return res.status(400).json({ success: false, error: 'already_claimed' });
    }

    const member = await bot.getChatMember(CHANNEL_CHECK_ID, Number(userId));
    const allowed = ['member', 'administrator', 'creator'].includes(member.status);
    if (!allowed) {
      return res.status(400).json({ success: false, error: 'not_subscribed' });
    }

    user.channelClaimed = true;
    user.goldBalance = Number((user.goldBalance + SUB_BONUS).toFixed(2));
    writeDB(db);

    res.json({ success: true, balance: user.goldBalance, channelClaimed: true });
  } catch (err) {
    console.error('Channel check error:', err.message);
    res.status(400).json({ success: false, error: 'not_subscribed' });
  }
});

// Поповнення балансу (мін. 100 G)
app.post('/api/deposit', upload.single('receipt'), async (req, res) => {
  try {
    const { userId, username, goldAmount, priceUah, bankName } = req.body;
    const gold = Number(goldAmount);

    if (!userId || !gold || gold < MIN_DEPOSIT) {
      return res.status(400).json({ success: false, error: `Минимальное пополнение — ${MIN_DEPOSIT} G` });
    }
    if (!req.file) {
      return res.status(400).json({ success: false, error: 'Прикрепите скриншот квитанции' });
    }

    const db = readDB();
    getUser(db, userId, username);

    const calcUah = Number(((gold / 100) * RATE_PER_100).toFixed(2));
    const orderId = 'DEP-' + Math.floor(100000 + Math.random() * 900000);

    const order = {
      orderId,
      type: 'deposit',
      userId: String(userId),
      username: username || 'без_ника',
      goldAmount: gold,
      priceUah: Number(priceUah) || calcUah,
      bankName: bankName || 'Карта',
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    db.orders.push(order);
    writeDB(db);

    const caption =
      `💰 *ЗАЯВКА НА ПОПОЛНЕНИЕ #${orderId}*\n\n` +
      `👤 Игрок: @${order.username} (\`${order.userId}\`)\n` +
      `💎 Сумма: *${order.goldAmount} G*\n` +
      `💳 К оплате: *${order.priceUah} грн*\n` +
      `🏦 Банк: *${order.bankName}*`;

    await bot.sendPhoto(ADMIN_ID, req.file.buffer, {
      caption,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [
            { text: '✅ Зачислить на баланс', callback_data: `approve_${orderId}` },
            { text: '❌ Отклонить', callback_data: `reject_${orderId}` }
          ]
        ]
      }
    });

    res.json({ success: true, order });
  } catch (err) {
    console.error('Deposit error:', err);
    res.status(500).json({ success: false, error: 'Ошибка создания заявки' });
  }
});

// Вивід голди у Standoff 2 (мін. 100 G)
app.post('/api/withdraw', upload.single('skinPhoto'), async (req, res) => {
  try {
    const { userId, username, goldAmount, marketPrice, skinName } = req.body;
    const gold = Number(goldAmount);

    const db = readDB();
    const user = getUser(db, userId, username);

    if (!gold || gold < MIN_WITHDRAW) {
      return res.status(400).json({ success: false, error: `Минимальный вывод — ${MIN_WITHDRAW} G` });
    }
    if (user.goldBalance < gold) {
      return res.status(400).json({ success: false, error: 'Недостаточно голды на балансе' });
    }
    if (!skinName) {
      return res.status(400).json({ success: false, error: 'Укажите название скина' });
    }

    user.goldBalance = Number((user.goldBalance - gold).toFixed(2));
    const orderId = 'WDR-' + Math.floor(100000 + Math.random() * 900000);

    const order = {
      orderId,
      type: 'withdraw',
      userId: String(userId),
      username: username || 'без_ника',
      goldAmount: gold,
      marketPrice: Number(marketPrice) || Number((gold / MARKET_FEE).toFixed(2)),
      skinName: skinName.trim(),
      status: 'pending',
      createdAt: new Date().toISOString()
    };

    db.orders.push(order);
    writeDB(db);

    const caption =
      `📤 *ЗАЯВКА НА ВЫВОД В STANDOFF 2 #${orderId}*\n\n` +
      `👤 Игрок: @${order.username} (\`${order.userId}\`)\n` +
      `💎 Вывод (чистыми): *${order.goldAmount} G*\n` +
      `🔫 Скин: *${order.skinName}*\n` +
      `🏷 Выставлен за: *${order.marketPrice} G*`;

    const keyboard = {
      inline_keyboard: [
        [
          { text: '✅ Скин выкуплен', callback_data: `approve_${orderId}` },
          { text: '❌ Отклонить (вернуть G)', callback_data: `reject_${orderId}` }
        ]
      ]
    };

    if (req.file) {
      await bot.sendPhoto(ADMIN_ID, req.file.buffer, {
        caption,
        parse_mode: 'Markdown',
        reply_markup: keyboard
      });
    } else {
      await bot.sendMessage(ADMIN_ID, caption, {
        parse_mode: 'Markdown',
        reply_markup: keyboard
      });
    }

    res.json({ success: true, balance: user.goldBalance, order });
  } catch (err) {
    console.error('Withdraw error:', err);
    res.status(500).json({ success: false, error: 'Ошибка создания заявки на вывод' });
  }
});

// Гра Ракетка
const activeGames = {};

app.post('/api/rocket/start', (req, res) => {
  const { userId, bet } = req.body;
  const betAmount = Number(bet);
  const db = readDB();
  const user = getUser(db, userId);

  if (!betAmount || betAmount < 1 || user.goldBalance < betAmount) {
    return res.status(400).json({ success: false, error: 'Недостаточно голды (мин. 1 G)' });
  }

  user.goldBalance = Number((user.goldBalance - betAmount).toFixed(2));
  writeDB(db);

  const r = Math.random();
  let crashPoint = 1.01;
  if (r >= 0.08) {
    crashPoint = Number(Math.min(30, 0.96 / (1 - r)).toFixed(2));
    if (crashPoint < 1.02) crashPoint = 1.02;
  }

  activeGames[String(userId)] = {
    bet: betAmount,
    crashPoint,
    startedAt: Date.now()
  };

  res.json({
    success: true,
    balance: user.goldBalance,
    crashPoint
  });
});

app.post('/api/rocket/cashout', (req, res) => {
  const { userId, multiplier } = req.body;
  const game = activeGames[String(userId)];
  if (!game) {
    return res.status(400).json({ success: false, error: 'Раунд не найден' });
  }

  const mult = Number(multiplier);
  if (!mult || mult < 1 || mult > game.crashPoint) {
    delete activeGames[String(userId)];
    return res.status(400).json({ success: false, error: 'Ракетка уже взорвалась!' });
  }

  const winAmount = Number((game.bet * mult).toFixed(2));
  delete activeGames[String(userId)];

  const db = readDB();
  const user = getUser(db, userId);
  user.goldBalance = Number((user.goldBalance + winAmount).toFixed(2));
  writeDB(db);

  res.json({ success: true, winAmount, balance: user.goldBalance });
});

// Кнопки адміна
bot.on('callback_query', async (query) => {
  if (query.from.id !== ADMIN_ID) {
    return bot.answerCallbackQuery(query.id, { text: 'Нет прав администратора' });
  }

  const [action, orderId] = (query.data || '').split('_');
  const db = readDB();
  const order = db.orders.find((o) => o.orderId === orderId);

  if (!order || order.status !== 'pending') {
    return bot.answerCallbackQuery(query.id, { text: 'Заявка уже обработана' });
  }

  const user = getUser(db, order.userId);

  if (action === 'approve') {
    order.status = 'completed';

    if (order.type === 'deposit') {
      user.goldBalance = Number((user.goldBalance + order.goldAmount).toFixed(2));
      user.totalDeposited = Number((user.totalDeposited + order.goldAmount).toFixed(2));
    } else if (order.type === 'withdraw') {
      user.totalWithdrawn = Number((user.totalWithdrawn + order.goldAmount).toFixed(2));
    }

    writeDB(db);

    await bot.editMessageReplyMarkup(
      { inline_keyboard: [] },
      { chat_id: query.message.chat.id, message_id: query.message.message_id }
    );
    await bot.sendMessage(query.message.chat.id, `✅ Заявка *#${orderId}* подтверждена.`, { parse_mode: 'Markdown' });

    const userNotice =
      order.type === 'deposit'
        ? `✅ Пополнение *#${orderId}* подтверждено! На ваш баланс в приложении зачислено *+${order.goldAmount} G* 💎`
        : `✅ Вывод *#${orderId}* выполнен! Ваш скин *${order.skinName}* выкуплен на *${order.goldAmount} G* (чистыми). Спасибо! 🔥`;

    await bot.sendMessage(order.userId, userNotice, { parse_mode: 'Markdown' }).catch(() => {});
  } else if (action === 'reject') {
    order.status = 'rejected';

    if (order.type === 'withdraw') {
      user.goldBalance = Number((user.goldBalance + order.goldAmount).toFixed(2));
    }

    writeDB(db);

    await bot.editMessageReplyMarkup(
      { inline_keyboard: [] },
      { chat_id: query.message.chat.id, message_id: query.message.message_id }
    );
    await bot.sendMessage(query.message.chat.id, `❌ Заявка *#${orderId}* отклонена.`, { parse_mode: 'Markdown' });

    const rejectNotice =
      order.type === 'withdraw'
        ? `❌ Заявка на вывод *#${orderId}* отклонена. *${order.goldAmount} G* возвращены на ваш баланс в приложении.`
        : `❌ Заявка на пополнение *#${orderId}* отклонена. Проверьте чек и попробуйте снова.`;

    await bot.sendMessage(order.userId, rejectNotice, { parse_mode: 'Markdown' }).catch(() => {});
  }

  bot.answerCallbackQuery(query.id);
});

bot.on('polling_error', (err) => {
  console.error('Polling error:', err.message);
});

app.listen(PORT, () => {
  console.log(`🚀 Monl1sGold.Store запущен на порту ${PORT}`);
});
