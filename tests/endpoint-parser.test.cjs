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
