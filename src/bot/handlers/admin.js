const bot = require('../bot');
const AuctionDraft = require('../../db/models/AuctionDraft');
const auctionService = require('../../services/auction.service');
const config = require('../../config');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const { Markup } = require('telegraf');

console.log('admin.js loaded!');

// ============ ОДОБРИТЬ ============
bot.action(/^admin_approve_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  if (!config.ADMIN_IDS.includes(ctx.from.id)) {
    await ctx.answerCbQuery('❌ Нет доступа', { show_alert: true });
    return;
  }

  try {
    const draft = await AuctionDraft.findById(draftId);
    if (!draft) {
      await ctx.answerCbQuery('❌ Черновик не найден', { show_alert: true });
      return;
    }
    if (draft.status !== 'pending_review') {
      await ctx.answerCbQuery(`⚠️ Статус черновика: ${draft.status}`, { show_alert: true });
      return;
    }

    let auction;
    try {
      auction = await auctionService.approveAuction(draftId, ctx.from.id);
    } catch (err) {
      await ctx.answerCbQuery('❌ Ошибка: ' + err.message, { show_alert: true });
      try {
        await ctx.editMessageText(
          `Действия модерации:\n\n❌ *Ошибка публикации:* ${err.message}`,
          { parse_mode: 'Markdown' }
        );
      } catch (e) {}
      return;
    }

    // Помечаем шаблон верифицированным
    try {
      const templateService = require('../../services/template.service');
      const marked = await templateService.markAsVerified(draft.userId, draft.category, draft.data);
      if (marked) console.log(`✅ Шаблон для ${draft.userId} помечен как верифицированный`);
    } catch (e) {
      console.error('Failed to mark template as verified:', e.message);
    }

    // Лог модерации
    try {
      await ModerationLog.create({
        draftId: draft._id,
        adminId: ctx.from.id,
        targetUserId: draft.userId,
        action: 'approve'
      });
    } catch (e) {}

    if (draft.adminKeyboardMsgId) {
      try {
        await ctx.telegram.editMessageText(
          config.ADMIN_CHAT_ID,
          draft.adminKeyboardMsgId,
          null,
          'Действия модерации:\n\n✅ *ОДОБРЕН И ОПУБЛИКОВАН*',
          { parse_mode: 'Markdown' }
        );
      } catch (e) {
        try {
          await ctx.telegram.sendMessage(
            config.ADMIN_CHAT_ID,
            'Действия модерации:\n\n✅ *ОДОБРЕН И ОПУБЛИКОВАН*',
            { parse_mode: 'Markdown' }
          );
        } catch (e2) {}
      }
    } else {
      try {
        await ctx.editMessageText(
          'Действия модерации:\n\n✅ *ОДОБРЕН И ОПУБЛИКОВАН*',
          { parse_mode: 'Markdown' }
        );
      } catch (e) {}
    }

    // Уведомляем продавца
    try {
      const user = await User.findOne({ telegramId: draft.userId });
      if (user) {
        const auctionLink = auction?.channelPostUrl || '';
        const buttons = [];
        if (auctionLink) buttons.push([Markup.button.url('🔗 Перейти к аукциону', auctionLink)]);
        const keyboard = buttons.length > 0 ? Markup.inlineKeyboard(buttons) : null;

        await bot.telegram.sendMessage(
          user.telegramId,
          '✅ Ваш аукцион одобрен и опубликован на канале!',
          keyboard ? { reply_markup: keyboard.reply_markup } : {}
        );
      }
    } catch (e) {
      console.log('Could not notify seller:', e.message);
    }

    await ctx.answerCbQuery('✅ Аукцион одобрен');
  } catch (error) {
    console.error('Approve error:', error);
    await ctx.answerCbQuery('❌ Ошибка: ' + error.message, { show_alert: true });
  }
});

// ============ ОТКЛОНИТЬ ============
bot.action(/^admin_reject_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  if (!config.ADMIN_IDS.includes(ctx.from.id)) {
    await ctx.answerCbQuery('❌ Нет доступа', { show_alert: true });
    return;
  }

  try {
    const draft = await AuctionDraft.findById(draftId);
    if (!draft) {
      await ctx.answerCbQuery('❌ Черновик не найден', { show_alert: true });
      return;
    }
    if (draft.status !== 'pending_review') {
      await ctx.answerCbQuery(`⚠️ Статус черновика: ${draft.status}`, { show_alert: true });
      return;
    }

    await auctionService.rejectAuction(draftId);

    try {
      await ModerationLog.create({
        draftId: draft._id,
        adminId: ctx.from.id,
        targetUserId: draft.userId,
        action: 'reject'
      });
    } catch (e) {}

    if (draft.adminKeyboardMsgId) {
      try {
        await ctx.telegram.editMessageText(
          config.ADMIN_CHAT_ID,
          draft.adminKeyboardMsgId,
          null,
          'Действия модерации:\n\n❌ *ОТКЛОНЕН*',
          { parse_mode: 'Markdown' }
        );
      } catch (e) {
        try {
          await ctx.telegram.sendMessage(
            config.ADMIN_CHAT_ID,
            'Действия модерации:\n\n❌ *ОТКЛОНЕН*',
            { parse_mode: 'Markdown' }
          );
        } catch (e2) {}
      }
    } else {
      try {
        await ctx.editMessageText(
          'Действия модерации:\n\n❌ *ОТКЛОНЕН*',
          { parse_mode: 'Markdown' }
        );
      } catch (e) {}
    }

    try {
      const user = await User.findOne({ telegramId: draft.userId });
      if (user) {
        await bot.telegram.sendMessage(
          user.telegramId,
          '❌ Ваш аукцион отклонен модератором.'
        );
      }
    } catch (e) {}

    await ctx.answerCbQuery('❌ Аукцион отклонен');
  } catch (error) {
    console.error('Reject error:', error);
    await ctx.answerCbQuery('❌ Ошибка', { show_alert: true });
  }
});

// ============ НА ДОРАБОТКУ (с примечанием) ============
bot.action(/^admin_revision_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  if (!config.ADMIN_IDS.includes(ctx.from.id)) {
    await ctx.answerCbQuery('❌ Нет доступа', { show_alert: true });
    return;
  }

  try {
    const draft = await AuctionDraft.findById(draftId);
    if (!draft) {
      await ctx.answerCbQuery('❌ Черновик не найден', { show_alert: true });
      return;
    }
    if (draft.status !== 'pending_review') {
      await ctx.answerCbQuery(`⚠️ Статус черновика: ${draft.status}`, { show_alert: true });
      return;
    }

    await ctx.answerCbQuery();
    ctx.session.adminRevisionDraftId = draftId;
    await ctx.reply(
      `✏️ <b>Причина отправки на доработку</b>\n\nЧерновик #${draftId.toString().slice(-6)}\n\nВведите примечание (что не так с аукционом):`,
      { parse_mode: 'HTML', reply_markup: { force_reply: true } }
    );
  } catch (error) {
    console.error('Revision request error:', error);
    await ctx.answerCbQuery('❌ Ошибка', { show_alert: true });
  }
});

// Обработка примечания админа
bot.on('text', async (ctx, next) => {
  const draftId = ctx.session?.adminRevisionDraftId;
  if (!draftId) return next();
  if (!config.ADMIN_IDS.includes(ctx.from.id)) {
    delete ctx.session.adminRevisionDraftId;
    return next();
  }

  const comment = ctx.message?.text?.trim();
  if (!comment || comment.startsWith('/')) return next();
  delete ctx.session.adminRevisionDraftId;
  try { await ctx.deleteMessage(); } catch (e) {}

  try {
    const draft = await AuctionDraft.findById(draftId);
    if (!draft) return ctx.reply('❌ Черновик не найден');

    await auctionService.sendForRevision(draftId, comment);

    try {
      await ModerationLog.create({
        draftId: draft._id,
        adminId: ctx.from.id,
        targetUserId: draft.userId,
        action: 'revision',
        reason: comment
      });
    } catch (e) {}

    // Редактируем сообщение с шаблоном в админ-чате
    if (draft.adminKeyboardMsgId) {
      try {
        await ctx.telegram.editMessageText(
          config.ADMIN_CHAT_ID,
          draft.adminKeyboardMsgId,
          null,
          `Действия модерации:\n\n✏️ *ОТПРАВЛЕН НА ДОРАБОТКУ*\n\n📝 Примечание: ${comment}`,
          { parse_mode: 'Markdown' }
        );
      } catch (e) {
        try {
          await ctx.telegram.sendMessage(
            config.ADMIN_CHAT_ID,
            `✏️ *ОТПРАВЛЕН НА ДОРАБОТКУ*\n\n📝 Примечание: ${comment}`,
            { parse_mode: 'Markdown' }
          );
        } catch (e2) {}
      }
    }

    // Уведомляем продавца с примечанием и кнопкой «Исправить»
    try {
      const user = await User.findOne({ telegramId: draft.userId });
      if (user) {
        await bot.telegram.sendMessage(
          user.telegramId,
          `✏️ Ваш аукцион отправлен на доработку.\n\n📝 Причина: ${comment}\n\nНажмите «Исправить», чтобы отредактировать аукцион.`,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('✏️ Исправить', `fix_draft_${draft._id}`)]
            ])
          }
        );
      }
    } catch (e) {
      console.log('Could not notify seller about revision:', e.message);
    }

    await ctx.reply(`✅ Отправлено на доработку. Причина: ${comment}`);
  } catch (error) {
    console.error('Revision error:', error);
    await ctx.reply('❌ Ошибка: ' + error.message);
  }
});

module.exports = {};
