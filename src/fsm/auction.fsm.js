// src/fsm/auction.fsm.js
// Полноценная FSM для простого сценария создания аукциона (title/price/description).
// Использует собственный in-memory Map, чтобы не зависеть от несуществующего ./state.
// Если в проекте используется state.manager.js — этот файл всё равно безопасен:
// он не конфликтует с ним, т.к. хранит состояние в своём Map по userId.

class AuctionFSM {
  constructor() {
    this.sessions = new Map(); // userId -> { title, price, description, editing }
  }

  _get(userId) {
    return this.sessions.get(userId) || null;
  }

  _set(userId, session) {
    this.sessions.set(userId, session);
  }

  _delete(userId) {
    this.sessions.delete(userId);
  }

  start(ctx) {
    const userId = ctx.from.id;
    const session = {
      title: null,
      price: null,
      description: null,
      editing: null
    };
    this._set(userId, session);
    return this.render(ctx);
  }

  render(ctx) {
    const userId = ctx.from.id;
    const data = this._get(userId) || { title: null, price: null, description: null };

    const text =
`📦 <b>Создание аукциона</b>

📌 Название: ${data.title ?? '—'}
💰 Цена: ${data.price ?? '—'}
📝 Описание: ${data.description ?? '—'}

Выберите, что редактировать:`;

    return ctx.reply(text, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '✏️ Название', callback_data: 'edit_title' }],
          [{ text: '✏️ Цена', callback_data: 'edit_price' }],
          [{ text: '✏️ Описание', callback_data: 'edit_description' }],
          [{ text: '🚀 Опубликовать', callback_data: 'publish' }]
        ]
      }
    });
  }

  async handleText(ctx) {
    const userId = ctx.from.id;
    const session = this._get(userId);

    if (!session || !session.editing) return;

    const text = ctx.message.text;
    session[session.editing] = text;
    session.editing = null;
    this._set(userId, session);

    return this.render(ctx);
  }

  async handleCallback(ctx) {
    const userId = ctx.from.id;
    const session = this._get(userId);

    if (!session) return;

    const action = ctx.callbackQuery.data;

    if (action === 'edit_title') session.editing = 'title';
    if (action === 'edit_price') session.editing = 'price';
    if (action === 'edit_description') session.editing = 'description';

    if (action === 'publish') {
      this._delete(userId);
      return ctx.editMessageText('✅ Аукцион опубликован');
    }

    this._set(userId, session);
    await ctx.answerCbQuery();
    return ctx.reply('✍️ Введите значение:');
  }
}

// Экспортируем и класс, и singleton-инстанс (router.js использует static-подобные вызовы)
const instance = new AuctionFSM();

module.exports = {
  AuctionFSM: {
    start: (ctx) => instance.start(ctx),
    render: (ctx) => instance.render(ctx),
    handleText: (ctx) => instance.handleText(ctx),
    handleCallback: (ctx) => instance.handleCallback(ctx)
  },
  instance
};
