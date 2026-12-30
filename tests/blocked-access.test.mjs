import assert from "node:assert/strict";
import test from "node:test";
import { blockedEmails, isBlockedEmail, canUseCampusAccount } from "../src/lib/blocked-access.ts";

const blocked = "f20260000@hyderabad.bits-pilani.ac.in";
const normal = "f20260001@hyderabad.bits-pilani.ac.in";
test("blocklist is exact, case-insensitive, deduplicated and campus-only", () => {
  const config = ` ${blocked.toUpperCase()}, ${blocked}, *@hyderabad.bits-pilani.ac.in.evil.test, someone@gmail.com `;
  assert.deepEqual(blockedEmails(config), [blocked]);
  assert.equal(isBlockedEmail(blocked.toUpperCase(), config), true);
  assert.equal(isBlockedEmail(normal, config), false);
  assert.equal(isBlockedEmail("x"+blocked, config), false);
});
test("both new and pre-existing verified blocked accounts fail access check", () => {
  assert.equal(canUseCampusAccount({email:blocked,emailVerified:true},blocked),false);
  assert.equal(canUseCampusAccount({email:normal,emailVerified:true},blocked),true);
  assert.equal(canUseCampusAccount({email:normal,emailVerified:false},blocked),false);
  assert.equal(canUseCampusAccount({email:"test@gmail.com",emailVerified:true},blocked),false);
  assert.equal(canUseCampusAccount(null,blocked),false);
  assert.equal(canUseCampusAccount({email:normal,emailVerified:true},undefined),true);
});
