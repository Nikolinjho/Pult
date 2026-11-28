process.argv.push("--no-in-app-updates");
delete process.env.PULT_APP_UPDATE_MODE;
delete process.env.PULT_APP_UPDATE_SHIM_PROTOCOL;
void import("pult-app/dist/pult-app.js");
