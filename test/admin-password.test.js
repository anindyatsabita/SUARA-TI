const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const jwt = require("jsonwebtoken");
const { after, before, test } = require("node:test");
const { createAuthRouter, derivePasswordHash } = require("../src/routes/auth");

const password = "test-admin-password";
const salt = crypto.randomBytes(16).toString("hex");
const admin = {
  id_admin: 7,
  nama_admin: "Test Admin",
  password_salt: salt,
};
let server;
let baseUrl;
let previousSecret;

before(async () => {
  previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "admin-password-test-secret";
  admin.password_hash = (await derivePasswordHash(password, salt)).toString("hex");

  const database = {
    query: async (_sql, parameters) => {
      assert.deepEqual(parameters, ["admin@example.edu"]);
      return [[admin], []];
    },
  };
  const app = express();
  app.use(express.json());
  app.use("/auth", createAuthRouter(database));
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  if (previousSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = previousSecret;
});

test("admin login verifies the password and returns an admin token", async () => {
  const response = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: " ADMIN@example.edu ", password }),
  });

  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.nama, admin.nama_admin);
  assert.equal(jwt.verify(result.token, process.env.JWT_SECRET).role, "admin");
});

test("admin login rejects missing and incorrect passwords", async () => {
  const missing = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@example.edu" }),
  });
  assert.equal(missing.status, 400);

  const incorrect = await fetch(`${baseUrl}/auth/admin/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@example.edu", password: "wrong-password" }),
  });
  assert.equal(incorrect.status, 401);
});
