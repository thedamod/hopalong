import assert from "node:assert/strict";
import test from "node:test";
import { isAllowedAdmin } from "../src/lib/admin-access.ts";

const address = "f20260000@hyderabad.bits-pilani.ac.in";
const identity = { email: address, emailVerified: true };

test("allowlists exact verified campus addresses, case insensitive and comma separated", () => {
  assert.equal(isAllowedAdmin(identity, `other@hyderabad.bits-pilani.ac.in, ${address.toUpperCase()}  `), true);
});

test("fails closed when logged out or no allowlist is configured", () => {
  assert.equal(isAllowedAdmin(null, address), false);
  assert.equal(isAllowedAdmin(identity, undefined), false);
  assert.equal(isAllowedAdmin(identity, ""), false);
});

test("denies users absent from the allowlist and unverified accounts", () => {
  assert.equal(isAllowedAdmin(identity, "other@hyderabad.bits-pilani.ac.in"), false);
  assert.equal(isAllowedAdmin({ ...identity, emailVerified: false }, address), false);
});

test("denies non-campus addresses and lookalike domains even if allowlisted", () => {
  for (const email of ["someone@gmail.com", "fake@hyderabad.bits-pilani.ac.in.evil.com", "fake@other.bits-pilani.ac.in"]) {
    assert.equal(isAllowedAdmin({ email, emailVerified: true }, email), false);
  }
});
