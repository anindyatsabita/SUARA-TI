// generate-secret.js
const crypto = require("crypto");
const fs = require("fs");

const secret = crypto.randomBytes(64).toString("hex");
const env = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "";

if (/^JWT_SECRET=/m.test(env)) {
  console.log("JWT_SECRET sudah ada di .env, tidak diubah.");
} else {
  const newline = env && !env.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(".env", `${newline}JWT_SECRET=${secret}\n`);
  console.log("JWT_SECRET berhasil ditambahkan ke .env");
}
