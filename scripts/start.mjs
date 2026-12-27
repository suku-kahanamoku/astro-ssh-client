// Keep the console on loopback, including when a shell exports HOST.
process.env.HOST = process.env.HOST === "::1" ? "::1" : "127.0.0.1";
process.env.PORT = "4321";
await import("../dist/server/entry.mjs");
