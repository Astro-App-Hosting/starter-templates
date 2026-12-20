// A small Telegram bot with grammY: it answers /start and /help and repeats any other text. Change the handlers to
// make it your own.
import { Bot, GrammyError, HttpError } from "grammy";

export const HELP_TEXT = "Send me any text and I will send it back. Commands: /start, /help.";

export function startText(firstName) {
  return firstName ? `Hello, ${firstName}! ${HELP_TEXT}` : `Hello! ${HELP_TEXT}`;
}

// What an error says, without the token: an HttpError's inner error can hold the request's address, and the
// address holds the token, so only grammY's own message is used (it leaves the address out by default).
export function describeError(err, token = "") {
  let text;
  if (err instanceof GrammyError) text = `${err.message}`;
  else if (err instanceof HttpError) text = `${err.message}`;
  else text = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  return token ? text.split(token).join("[token hidden]") : text;
}

export function createBot(token, BotClass = Bot) {
  const bot = new BotClass(token);
  bot.command("start", (ctx) => ctx.reply(startText(ctx.from?.first_name)));
  bot.command("help", (ctx) => ctx.reply(HELP_TEXT));
  bot.on("message:text", (ctx) => ctx.reply(ctx.message.text));
  bot.catch((err) => {
    console.error(`Error while handling update ${err.ctx?.update?.update_id ?? ""}: ${describeError(err.error, token)}`);
  });
  return bot;
}
