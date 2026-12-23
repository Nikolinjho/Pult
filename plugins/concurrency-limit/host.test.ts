import { availableParallelism, totalmem } from "node:os";
import { experimental_createHostEntryHarness } from "@pult/plugin-sdk/testing/host";
import { describe, expect, it } from "vitest";
import hostEntry from "./host.js";

describe("Concurrency limit host entry", () => {
  it("reports the host's available parallelism and memory", async () => {
    const harness = experimental_createHostEntryHarness(hostEntry);

    await expect(
      harness.experimental_call("getCapacity", null),
    ).resolves.toEqual({
      availableParallelism: availableParallelism(),
      totalMemoryBytes: totalmem(),
    });
    await harness.experimental_dispose();
  });
});
