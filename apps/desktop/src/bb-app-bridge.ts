process.argv.push("--no-in-app-updates");
delete process.env.BB_APP_UPDATE_MODE;
delete process.env.BB_APP_UPDATE_SHIM_PROTOCOL;
void import("bb-app/dist/bb-app.js");
