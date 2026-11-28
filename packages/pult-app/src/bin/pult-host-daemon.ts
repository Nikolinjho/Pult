#!/usr/bin/env node
import { runPultHostDaemon, runLauncherEntry } from "../launcher.js";

runLauncherEntry(runPultHostDaemon);
