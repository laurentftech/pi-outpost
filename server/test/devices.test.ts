/** Paired devices and pairing codes — see devices.ts. */
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { DEVICE_IDLE_MS, DEVICES_FILE, deviceName, DeviceStore, PAIRING_TTL_MS, PairingCodes } from "../src/devices.ts";

let dir: string;
let now: number;
const clock = () => now;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "pi-outpost-devices-"));
  now = Date.UTC(2026, 0, 1);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("CodeWorksOnce: a code is accepted once", () => {
  const codes = new PairingCodes(clock);
  const { code } = codes.issue();
  assert.equal(codes.redeem(code), true);
  assert.equal(codes.redeem(code), false);
});

test("CodeExpires: a code is refused from two minutes on, and accepted just before", () => {
  const codes = new PairingCodes(clock);
  const late = codes.issue().code;
  now += PAIRING_TTL_MS;
  assert.equal(codes.redeem(late), false);
  const intime = codes.issue().code;
  now += PAIRING_TTL_MS - 1;
  assert.equal(codes.redeem(intime), true);
});

test("NewCodeCancelsThePrevious", () => {
  const codes = new PairingCodes(clock);
  const first = codes.issue().code;
  const second = codes.issue().code;
  assert.equal(codes.redeem(first), false);
  assert.equal(codes.redeem(second), true, "the refused one did not spend the other");
});

test("TypedCodeIsForgiving: case, dash, spaces and look-alike letters", () => {
  const codes = new PairingCodes(clock);
  // Until one holds both digits that have look-alikes, or the test would prove less than it says.
  let code = codes.issue().code;
  while (!code.includes("0") || !code.includes("1")) code = codes.issue().code;
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
  const typed = ` ${code.toLowerCase().replace("-", " ").replaceAll("0", "o").replaceAll("1", "l")} `;
  assert.equal(codes.redeem(typed), true);
});

test("StoredListDoesNotGrantAccess: the file holds no token, and is its owner's alone", () => {
  const store = new DeviceStore(dir, clock);
  const { token, device } = store.add("iPhone, Safari");
  const text = readFileSync(path.join(dir, DEVICES_FILE), "utf8");
  assert.ok(text.includes(device.id));
  assert.ok(!text.includes(token));
  const hash = (JSON.parse(text) as { devices: { tokenHash: string }[] }).devices[0]!.tokenHash;
  assert.equal(store.check(hash), undefined, "what is stored is not what is accepted");
  if (process.platform !== "win32") assert.equal(statSync(store.file).mode & 0o777, 0o600);
});

test("a device is found by its token in a later process, and not once removed from another one", () => {
  const first = new DeviceStore(dir, clock);
  const { token, device } = first.add("iPhone");
  const second = new DeviceStore(dir, clock);
  assert.equal(second.check(token)?.id, device.id);
  assert.equal(first.remove(device.id), true);
  assert.equal(second.check(token), undefined);
  assert.equal(first.remove(device.id), false);
});

test("UnusedDeviceIsDropped: after 90 days without use, and not while it is used", () => {
  const store = new DeviceStore(dir, clock);
  const used = store.add("used").token;
  const idle = store.add("idle").token;
  now += DEVICE_IDLE_MS - 1;
  assert.ok(store.check(used));
  now += 1;
  assert.equal(store.check(idle), undefined);
  assert.deepEqual(store.list().map((device) => device.name), ["used"]);
  assert.ok(store.check(used));
});

test("the last use is written once a day, not at every request", () => {
  const store = new DeviceStore(dir, clock);
  const { token } = store.add("phone");
  const written = readFileSync(store.file, "utf8");
  now += 60_000;
  store.check(token);
  assert.equal(readFileSync(store.file, "utf8"), written);
  now += 24 * 60 * 60 * 1000;
  store.check(token);
  assert.equal(store.list()[0]!.lastUsedAt, now);
});

test("UnreadableListIsSaid: a broken list is named, refuses everyone, and is not overwritten", () => {
  const file = path.join(dir, DEVICES_FILE);
  for (const broken of ["{ not json", '{"version":2,"devices":[],"shares":[]}', '{"version":1,"devices":[{}],"shares":[]}', "null"]) {
    writeFileSync(file, broken);
    const store = new DeviceStore(dir, clock);
    assert.ok(store.error?.includes(file), broken);
    assert.deepEqual(store.list(), []);
    assert.throws(() => store.add("phone"));
    assert.equal(readFileSync(file, "utf8"), broken);
  }
});

test("a device's name comes from known words, never from what it sent", () => {
  const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  assert.equal(deviceName(iphone), "iPhone, Safari");
  assert.equal(deviceName("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36"), "Android, Chrome");
  assert.equal(deviceName("<script>alert(1)</script>"), "Device");
  assert.equal(deviceName(undefined), "Device");
});
