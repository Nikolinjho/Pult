import { expect, it } from "vitest";
import { matchWorkspaceFolders } from "./thread-workspace-folders.js";

const folders = [
  {
    projectId: "legacy",
    name: "storefront",
    path: "/work/storefront",
    hostId: "mac",
  },
  {
    projectId: "next",
    name: "storefront-next",
    path: "/work/storefront-next",
    hostId: "mac",
  },
  {
    projectId: "gateway",
    name: "Gateway",
    path: "/work/orders-gateway",
    hostId: "mac",
  },
];

it("adds folders mentioned across turns and matches the checkout name", () => {
  expect(
    matchWorkspaceFolders(folders, [
      "Смотрим storefront",
      "Затем orders-gateway",
      "Ещё раз storefront",
    ]),
  ).toEqual([folders[0], folders[2]]);
});

it("does not match a shorter repository name inside a longer name", () => {
  expect(
    matchWorkspaceFolders(folders, [
      "Посмотри storefront next и storefront-experimental",
    ]),
  ).toEqual([folders[1]]);
});
