"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const { TextEncoder, TextDecoder } = require("node:util");

const source = fs.readFileSync(require("node:path").join(__dirname, "..", "endpoint.js"), "utf8");
const context = {
  window: {},
  crypto: webcrypto,
  TextEncoder,
  TextDecoder,
  console
};
vm.runInNewContext(source, context, { filename: "endpoint.js" });

const parse = context.WADetector.parseDualResponse;
const phone = {
  full: "628123456789",
  cc: "62",
  in: "8123456789",
  iso: "ID",
  lg: "id",
  country_name: "Indonesia",
  mcc: "510",
  mnc: "010"
};

function json(value) {
  return JSON.stringify(value);
}

test("fast mode accepts a valid exist-only response without requiring code", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: 0 }), null, { mode: "fast" });
  assert.equal(result.success, true);
  assert.equal(result.mode, "fast");
  assert.equal(result.status, "READY");
  assert.equal(result.isReady, true);
});

test("legacy call with omitted code response remains fast mode", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: 0 }), null);
  assert.equal(result.success, true);
  assert.equal(result.mode, "fast");
});

test("full mode with missing code response is an error, never READY", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: 0 }), null, { mode: "full" });
  assert.equal(result.success, false);
  assert.equal(result.status, "ERROR");
  assert.equal(result.isReady, false);
});

test("malformed exist JSON is reported as a parser error", () => {
  const result = parse(phone, "{not-json", null, { mode: "fast" });
  assert.equal(result.success, false);
  assert.equal(result.status, "ERROR");
  assert.equal(result.isReady, false);
});

test("empty JSON object is rejected as an invalid response shape", () => {
  const result = parse(phone, "{}", null, { mode: "fast" });
  assert.equal(result.success, false);
  assert.equal(result.status, "ERROR");
});

test("full mode parses both valid response bodies", () => {
  const result = parse(
    phone,
    json({ status: "ok", sms_wait: 0 }),
    json({ status: "sent", sms_wait: 0 }),
    { mode: "full" }
  );
  assert.equal(result.success, true);
  assert.equal(result.mode, "full");
  assert.equal(result.status, "READY");
});


test("explicit no_routes is classified before READY", () => {
  const result = parse(phone, json({ status: "fail", reason: "no_routes", sms_wait: 0 }), null, { mode: "fast" });
  assert.equal(result.success, true);
  assert.equal(result.status, "NO_ROUTES");
  assert.equal(result.isReady, false);
});

test("malformed cooldown values remain UNKNOWN and never become READY", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: "not-a-number" }), null, { mode: "fast" });
  assert.equal(result.success, true);
  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.isReady, false);
  assert.match(result.description, /cooldown yang tidak valid/);
});

test("negative cooldown values are rejected as invalid evidence", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: -30 }), null, { mode: "fast" });
  assert.equal(result.status, "UNKNOWN");
  assert.equal(result.isReady, false);
});

test("positive SMS cooldown is classified as COOLDOWN", () => {
  const result = parse(phone, json({ status: "ok", sms_wait: 120 }), null, { mode: "fast" });
  assert.equal(result.status, "COOLDOWN");
  assert.equal(result.isCooldown, true);
  assert.equal(result.cooldownSeconds, 120);
  assert.equal(result.isReady, false);
});

test("explicit banned response is classified as BANNED", () => {
  const result = parse(phone, json({ status: "banned", sms_wait: 0 }), null, { mode: "fast" });
  assert.equal(result.status, "BANNED");
  assert.equal(result.isBanned, true);
  assert.equal(result.isReady, false);
});

test("security custom block is classified as SECURITY_BLOCK", () => {
  const result = parse(phone, json({
    status: "fail",
    sms_wait: 0,
    custom_block_screen: { title: "For security reasons, login is not available right now" }
  }), null, { mode: "fast" });
  assert.equal(result.status, "SECURITY_BLOCK");
  assert.equal(result.isSecurityBlock, true);
  assert.equal(result.isReady, false);
});

test("official-app custom block is classified as UNOFFICIAL_APP", () => {
  const result = parse(phone, json({
    status: "fail",
    sms_wait: 0,
    custom_block_screen: { title: "Download the official WhatsApp app" }
  }), null, { mode: "fast" });
  assert.equal(result.status, "UNOFFICIAL_APP");
  assert.equal(result.isUnofficialAppBlock, true);
  assert.equal(result.isReady, false);
});

test("explicit no_routes takes precedence over a stale timer field", () => {
  const result = parse(phone, json({ status: "fail", reason: "no_routes", sms_wait: 300 }), null, { mode: "fast" });
  assert.equal(result.status, "NO_ROUTES");
  assert.equal(result.isReady, false);
});

test("status and reason matching is case-insensitive", () => {
  const banned = parse(phone, json({ status: "BANNED", sms_wait: 0 }), null, { mode: "fast" });
  assert.equal(banned.status, "BANNED");
  assert.equal(banned.isBanned, true);

  const noRoutes = parse(phone, json({ status: "FAIL", reason: "NO_ROUTES", sms_wait: 0 }), null, { mode: "fast" });
  assert.equal(noRoutes.status, "NO_ROUTES");
});

test("rate-limit reason is normalized and classified as cooldown", () => {
  const result = parse(phone, json({ status: "fail", reason: "TOO_MANY", sms_wait: 45 }), null, { mode: "fast" });
  assert.equal(result.status, "COOLDOWN");
  assert.equal(result.isCooldown, true);
  assert.equal(result.isReady, false);
});
