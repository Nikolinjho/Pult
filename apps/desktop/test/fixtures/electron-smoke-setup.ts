import { app } from "electron";

function fail(error: unknown): void {
  console.error(error);
  app.exit(1);
}

process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
app.dock?.hide();
