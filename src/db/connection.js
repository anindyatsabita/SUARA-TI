const mysql = require("mysql2/promise");

function tlsOptions() {
  const flag = String(process.env.DB_SSL ?? "true").trim().toLowerCase();
  if (flag === "0" || flag === "false" || flag === "off" || flag === "no") return undefined;
  return {
    minVersion: "TLSv1.2",
    rejectUnauthorized: true,
  };
}

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 4000,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: tlsOptions(),
  waitForConnections: true,
  connectionLimit: 2,
  maxIdle: 2,
  idleTimeout: 20000,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

module.exports = pool;
