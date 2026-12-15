import { strict as assert } from "node:assert";
import { afterEach, describe, it } from "node:test";
import { config } from "../src/common/config";
import * as mail from "../src/common/email-templates";

const KEYS = ["SMTP_URL", "SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "EMAIL_VERIFICATION_REQUIRED"];
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
const set = (env: Record<string, string>) => { for (const k of KEYS) delete process.env[k]; Object.assign(process.env, env); };

describe("smtp config", () => {
  afterEach(() => { for (const k of KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; } });
  it("is off without SMTP settings, and verification is then not required", () => {
    set({});
    assert.equal(config.smtp, null);
    assert.equal(config.emailVerificationRequired, false);
    set({ EMAIL_VERIFICATION_REQUIRED: "true" });
    assert.equal(config.emailVerificationRequired, false, "never lock people out when mail can't be sent");
  });
  it("reads host/port/user/pass and infers TLS from port 465", () => {
    set({ SMTP_HOST: "smtp.example.com", SMTP_PORT: "465", SMTP_USER: "u", SMTP_PASS: "p" });
    assert.deepEqual(config.smtp, { host: "smtp.example.com", port: 465, secure: true, user: "u", pass: "p" });
    set({ SMTP_HOST: "smtp.example.com" });
    assert.deepEqual(config.smtp, { host: "smtp.example.com", port: 587, secure: false, user: undefined, pass: undefined });
    assert.equal(config.emailVerificationRequired, true);
    set({ SMTP_HOST: "smtp.example.com", EMAIL_VERIFICATION_REQUIRED: "false" });
    assert.equal(config.emailVerificationRequired, false);
  });
  it("SMTP_URL wins over host settings", () => {
    set({ SMTP_URL: "smtps://u:p@mail.example.com:465", SMTP_HOST: "ignored" });
    assert.deepEqual(config.smtp, { url: "smtps://u:p@mail.example.com:465" });
  });
});

describe("email templates", () => {
  it("escape user-controlled text in HTML and include a plain-text part", () => {
    const m = mail.verifyEmail("<b>eve</b>", "https://app.test/verify-email?token=abc", "https://app.test");
    assert.ok(!m.html.includes("<b>eve</b>"));
    assert.ok(m.html.includes("&lt;b&gt;eve&lt;/b&gt;"));
    assert.ok(m.text.includes("https://app.test/verify-email?token=abc"));
    assert.ok(m.html.includes('href="https://app.test/verify-email?token=abc"'));
  });
  it("every template has subject, text and html", () => {
    for (const m of [mail.welcome("a", "https://x"), mail.resetPassword("https://x/r", "https://x"), mail.passwordChanged("a", "https://x")]) {
      assert.ok(m.subject && m.text && m.html.startsWith("<!DOCTYPE html>"));
    }
  });
});
