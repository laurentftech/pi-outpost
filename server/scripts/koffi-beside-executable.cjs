// koffi, for the standalone executable's bundle (server/scripts/build-sea.mjs aliases `koffi` here).
//
// MXC's SDK loads its native library through koffi, a native addon a bundle cannot hold. In an
// executable it comes from beside it, where `build-exe` or npm put it with its platform package
// (server/src/buildExe.ts, placeMxcNative). Where node runs the bundle (a clone, a test), the
// ordinary require finds it. Not from beside `process.execPath`: once the server has started, that
// one names node, for extensions (server/src/standalone.ts).
const { requirePackage } = require("../../office/src/beside.ts");

// The name is built, not written: written, the bundler would alias it back to this very module,
// whose exports are still empty while it loads, and every koffi call would fail.
module.exports = requirePackage(["kof", "fi"].join(""), require);
