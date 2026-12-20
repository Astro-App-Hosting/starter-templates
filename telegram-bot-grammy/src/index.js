// Starts the bot. A missing or rejected token, or a wrong setting, ends the process with code 1 and a message.
import { main } from "./app.js";

const code = await main();
if (code) process.exitCode = code;
