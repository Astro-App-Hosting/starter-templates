// Optional whole-number variables. Unset or empty means the default, so a name listed in the app's variables
// without a value changes nothing; a value that is set but wrong stops the server with the variable's name
// instead of a silent NaN.
export function positiveInt(name, fallback, { max = Number.MAX_SAFE_INTEGER, env = process.env } = {}) {
  const raw = String(env[name] ?? "").trim();
  if (raw === "") return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(value >= 1 && value <= max)) {
    throw new Error(`${name} must be a whole number from 1 to ${max}, such as ${fallback}`);
  }
  return value;
}
