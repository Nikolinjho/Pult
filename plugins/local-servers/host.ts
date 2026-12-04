import { experimental_defineHostEntry } from "@pult/plugin-sdk/host";
import { hostContract } from "./contract.js";
import { discover, stopServer } from "./processes.js";

export default experimental_defineHostEntry({
  contract: hostContract,
  handlers: { list: (scope) => discover(scope), stop: stopServer },
});
