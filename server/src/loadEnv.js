import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

// Import this FIRST in any entrypoint (index.js, seed.js) before importing
// db.js or anything that reads process.env at module-load time.
//
// We load server/.env by its exact path instead of using "dotenv/config",
// which only looks in process.cwd(). That matters here because
// "npm run dev:all" invokes this via "npm run dev --prefix server" from
// the repo root, and --prefix doesn't reliably set the child process's
// working directory to server/ on every OS/npm version — so a cwd-relative
// .env lookup can silently fail, leaving DATABASE_URL etc. undefined.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, "../.env") });
