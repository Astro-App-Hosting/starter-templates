import { createApp } from "./app.js";
import { positiveInt } from "./env.js";

// An empty PORT means the default
const port = positiveInt("PORT", 3000, { max: 65535 });
const server = createApp().listen(port, "0.0.0.0", () => {
  console.log(`Listening on port ${port}`);
});

// Finish open requests before stopping, so a redeploy does not cut visitors off.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
