process.env.CLIENTS_METADATA_WRITE = "1";
process.env.HEEW_METADATA_KILL_SWITCH = "1";
await import("./clients-smoke.mjs");
