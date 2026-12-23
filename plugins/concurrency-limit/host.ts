import { availableParallelism, totalmem } from "node:os";
import { experimental_defineHostEntry } from "@pult/plugin-sdk/host";
import { concurrencyLimitHostContract } from "./contract.js";

export default experimental_defineHostEntry({
  contract: concurrencyLimitHostContract,
  handlers: {
    getCapacity() {
      return {
        availableParallelism: availableParallelism(),
        totalMemoryBytes: totalmem(),
      };
    },
  },
});
