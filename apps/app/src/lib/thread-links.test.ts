import { describe, expect, it } from "vitest";
import { PERSONAL_PROJECT_ID } from "@pult/domain";
import { parseThreadLink } from "./thread-links";

const origin = "https://pult.test";
const threadId = "thr_86mb5jjzi9";
const projectId = "proj_khiw2za95v";
const projectLink = `${origin}/projects/${projectId}/threads/${threadId}`;

describe("parseThreadLink", () => {
  it("names the link's project, or the personal project for a link without one", () => {
    expect(parseThreadLink(projectLink, origin)).toEqual({
      threadId,
      projectId,
    });
    expect(parseThreadLink(`${origin}/threads/${threadId}/`, origin)).toEqual({
      threadId,
      projectId: PERSONAL_PROJECT_ID,
    });
  });

  it.each([
    `https://pult.test.example/threads/${threadId}`,
    `https://other.pult.test/threads/${threadId}`,
    `http://pult.test/threads/${threadId}`,
    `https://pult.test:444/threads/${threadId}`,
    `https://user:password@pult.test/threads/${threadId}`,
    `https://@pult.test/threads/${threadId}`,
    `ftp://pult.test/threads/${threadId}`,
    `/projects/${projectId}/threads/${threadId}`,
    `${projectLink}?view=detail`,
    `${projectLink}?`,
    `${projectLink}#message`,
    `${projectLink}#`,
    `${projectLink}/messages`,
    `${projectLink}//`,
    `${projectLink}x`,
    `${projectLink}_`,
    `${origin}/threads/thr_0123456789`,
    `${origin}/threads/thr_86mb5jjzi`,
    `${origin}/threads/%74hr_86mb5jjzi9`,
    `${origin}/projects/proj_0123456789/threads/${threadId}`,
    `${origin}/projects/../threads/${threadId}`,
    `${origin}/threads/./${threadId}`,
  ])("is not a thread link of this Pult: %s", (url) => {
    expect(parseThreadLink(url, origin)).toBeNull();
  });

  it("accepts the active HTTP development origin while keeping other ports literal", () => {
    const localOrigin = "http://localhost:3100";
    expect(
      parseThreadLink(`${localOrigin}/threads/${threadId}`, localOrigin),
    ).toEqual({ threadId, projectId: PERSONAL_PROJECT_ID });
    expect(
      parseThreadLink(`http://localhost:3101/threads/${threadId}`, localOrigin),
    ).toBeNull();
  });
});
