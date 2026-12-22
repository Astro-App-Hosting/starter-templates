// The bot's heartbeat: a line "bot-heartbeat <what>" in its output, at most once a minute, each time the bot has just
// heard back from Discord (the gateway's READY or its acknowledgement of a heartbeat; with the interactions endpoint,
// an interaction answered or the application read again).
//
// The hosting platform reads the newest heartbeat line in the bot's output to tell whether the bot is still
// answering, not only whether its process runs: the bot's page says "Not answering" when there has been none for a
// few minutes while the process runs. Only the time the line was written counts. The line holds one fixed word, never
// the token, a message or anything a user sent. Remove the calls to beat and the page says "No heartbeat reported".

export const HEARTBEAT_PREFIX = "bot-heartbeat";
// at most one line this often: enough for the platform to see the bot answering, little enough not to fill the log
export const HEARTBEAT_SECONDS = 60;

// beat(what) writes the line, unless it did less than everySeconds ago; it says whether it wrote one
export function createHeartbeat({
  everySeconds = HEARTBEAT_SECONDS,
  write = (line) => process.stdout.write(`${line}\n`),
  now = () => performance.now(),
} = {}) {
  let last = null;
  return (what) => {
    const at = now();
    if (last !== null && at - last < everySeconds * 1000) return false;
    last = at;
    write(`${HEARTBEAT_PREFIX} ${what}`);
    return true;
  };
}

// Every everySeconds: check(), and a beat when it resolves true. A check that fails only skips that beat. The timer
// does not keep the process alive; the returned function stops it.
export function every(check, beat, what, { everySeconds = HEARTBEAT_SECONDS, setTimer = setInterval, clearTimer = clearInterval } = {}) {
  const timer = setTimer(async () => {
    try {
      if (await check()) beat(what);
    } catch {
      // the next check tries again; a heartbeat missing for long enough is what shows
    }
  }, everySeconds * 1000);
  timer?.unref?.();
  return () => clearTimer(timer);
}
