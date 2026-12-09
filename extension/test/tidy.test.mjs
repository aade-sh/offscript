import assert from "node:assert/strict";
import { test } from "node:test";
import { calmTitle } from "../lib/tidy.js";

test("shouting words become normal", () => {
  assert.equal(calmTitle("FOOTBALL IMPOSTER: CHRISTMAS SPECIAL"), "Football imposter: Christmas special");
  assert.equal(calmTitle("This $70,000 Chinese Car DOES Everything"), "This $70,000 Chinese Car does Everything");
});
test("acronyms and short words stay", () => {
  assert.equal(calmTitle("AJ HAS to Knock Him Out!"), "AJ has to Knock Him Out!");
  assert.equal(calmTitle("Why NASA went to the ISS"), "Why NASA went to the ISS");
});
test("words with digits stay", () => {
  assert.equal(calmTitle("Open Source 4G Phone: ESP32-S3, LTE, GPS and a KEYPAD"),
    "Open Source 4G Phone: ESP32-S3, LTE, GPS and a keypad");
});
test("a title without shouting is unchanged", () => {
  assert.equal(calmTitle("there is no GOAT"), "there is no GOAT");
  assert.equal(calmTitle("光復이 밀키"), "光復이 밀키");
});
