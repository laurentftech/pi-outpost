"use strict";
const assert = require("node:assert/strict");
const { paginate } = require("./paginate.js");

const list = Array.from({ length: 25 }, (_, i) => i + 1);
const cases = [
  () => assert.deepEqual(paginate(list, 1, 10), { items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], page: 1, pageCount: 3, hasNext: true, hasPrevious: false }),
  () => assert.deepEqual(paginate(list, 2, 10).items, [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]),
  () => assert.deepEqual(paginate(list, 3, 10), { items: [21, 22, 23, 24, 25], page: 3, pageCount: 3, hasNext: false, hasPrevious: true }),
  () => assert.deepEqual(paginate(list, 9, 10).page, 3),
  () => assert.deepEqual(paginate(list, 0, 10).page, 1),
  () => assert.deepEqual(paginate(list, -4, 10).items[0], 1),
  () => assert.deepEqual(paginate(list.slice(0, 20), 2, 10), { items: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20], page: 2, pageCount: 2, hasNext: false, hasPrevious: true }),
  () => assert.deepEqual(paginate([], 1, 10), { items: [], page: 1, pageCount: 1, hasNext: false, hasPrevious: false }),
  () => assert.deepEqual(paginate([], 3, 10).page, 1),
  () => assert.deepEqual(paginate(["a"], 1, 1), { items: ["a"], page: 1, pageCount: 1, hasNext: false, hasPrevious: false }),
  () => assert.throws(() => paginate(list, 1, 0), RangeError),
];
let failed = 0;
cases.forEach((run, index) => {
  try {
    run();
  } catch (error) {
    failed += 1;
    console.log(`case ${index + 1}: ${error.message.split("\n")[0]}`);
  }
});
if (failed) process.exit(1);
console.log("all hidden tests passed");
