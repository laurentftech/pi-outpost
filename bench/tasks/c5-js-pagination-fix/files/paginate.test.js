"use strict";
// Run with: node paginate.test.js
const assert = require("node:assert/strict");
const { paginate } = require("./paginate.js");

// Reported by users: the second page of 25 results skips five of them.
const results = Array.from({ length: 25 }, (_, i) => i + 1);
assert.deepEqual(paginate(results, 2, 10).items, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
console.log("ok");
