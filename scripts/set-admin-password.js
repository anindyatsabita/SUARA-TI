require("dotenv").config();

const crypto = require("node:crypto");
const readline = require("node:readline");
const pool = require("../src/db/connection");

function hashPassword(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (error, hash) => {
      if (error) reject(error);
      else resolve(hash.toString("hex"));
    });
  });
}

function promptHidden(message) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY || !process.stdin.setRawMode) {
      reject(new Error("Jalankan perintah ini pada terminal interaktif agar password tidak ditampilkan."));
      return;
    }

    process.stdout.write(message);
    process.stdin.setRawMode(true);
    process.stdin.setEncoding("utf8");
    process.stdin.resume();
    let value = "";
    const cleanup = () => {
      process.stdin.off("data", onData);
      process.stdin.setRawMode(false);
    };
    const onData = (key) => {
      if (key === "\u0003") {
        cleanup();
        reject(new Error("Pengaturan password dibatalkan."));
      } else if (key === "\r" || key === "\n") {
        cleanup();
        process.stdout.write("\n");
        resolve(value);
      } else if (key === "\u007f" || key === "\b") {
        value = value.slice(0, -1);
      } else {
        value += key;
      }
    };
    process.stdin.on("data", onData);
  });
}

async function main() {
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const email = await new Promise((resolve) => prompt.question("Email admin terdaftar: ", resolve));
  prompt.close();

  const password = await promptHidden("Password admin baru (minimal 8 karakter): ");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || password.length < 8) {
    throw new Error("Masukkan email valid dan password minimal 8 karakter.");
  }

  const salt = crypto.randomBytes(16).toString("hex");
  const passwordHash = await hashPassword(password, salt);
  const [result] = await pool.query(
    "UPDATE administrator SET password_salt = ?, password_hash = ? WHERE LOWER(email_admin) = ?",
    [salt, passwordHash, email.trim().toLowerCase()],
  );
  if (!result.affectedRows) throw new Error("Email admin tidak terdaftar di database.");
  console.log("Password admin berhasil diperbarui.");
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
