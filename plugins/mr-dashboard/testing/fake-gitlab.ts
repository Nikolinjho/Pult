import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeUser {
  id: number;
  username: string;
  name: string;
}

export interface FakeToken {
  user: FakeUser;
  scope: "api" | "read_api";
}

export interface FakeJob {
  id: number;
  name: string;
  stage: string;
  status: string;
  duration: number | null;
  allowFailure?: boolean;
  environment?: string;
  variables?: { key: string; value: string }[];
}

export interface FakeDiff {
  oldPath: string;
  newPath: string;
  diff: string;
  newFile?: boolean;
  deletedFile?: boolean;
  renamedFile?: boolean;
  tooLarge?: boolean;
}

export interface FakeLineDiscussion {
  body: string;
  position: Record<string, unknown>;
}

export interface FakeNote {
  id: number;
  author: string;
  body: string;
  createdAt: string;
  system?: boolean;
  resolvable?: boolean;
  resolved?: boolean;
  position?: { path: string; line: number } | null;
}

export interface FakeDiscussion {
  id: string;
  notes: FakeNote[];
}

export interface FakeMergeRequest {
  projectPath: string;
  iid: number;
  title: string;
  description: string;
  author: string;
  state: "opened" | "merged" | "closed";
  draft: boolean;
  sourceBranch: string;
  targetBranch: string;
  updatedAt: string;
  reviewers: string[];
  assignees: string[];
  hasConflicts: boolean;
  pipeline: { id: number; status: string } | null;
  approvalsRequired: number;
  approvedBy: string[];
  discussions: FakeDiscussion[];
  headSha: string;
  diffs: FakeDiff[];
}

export interface FakeUpload {
  contentType: string;
  body: Uint8Array;
}

export interface FakeGitlabState {
  tokens: Record<string, FakeToken>;
  uploads: Record<string, FakeUpload>;
  mergeRequests: FakeMergeRequest[];
  jobs: Record<number, FakeJob[]>;
  traces: Record<number, string>;
  calls: { method: string; path: string; query: Record<string, string> }[];
  delayMs: number;
  nextNoteId: number;
  nextPipelineId: number;
  diffsEndpoint: "diffs" | "changes";
  forbidden: string[];
  lineDiscussions: FakeLineDiscussion[];
}

export interface FakeGitlab {
  url: string;
  state: FakeGitlabState;
  close(): Promise<void>;
}

export function fakeMergeRequest(
  overrides: Partial<FakeMergeRequest> &
    Pick<FakeMergeRequest, "projectPath" | "iid">,
): FakeMergeRequest {
  return {
    title: `Change ${overrides.iid}`,
    description: "",
    author: "dev-a",
    state: "opened",
    draft: false,
    sourceBranch: `feature/${overrides.iid}`,
    targetBranch: "main",
    updatedAt: "2026-11-30T10:00:00.000Z",
    reviewers: [],
    assignees: [],
    hasConflicts: false,
    pipeline: null,
    approvalsRequired: 0,
    approvedBy: [],
    discussions: [],
    headSha: `head${overrides.iid}`,
    diffs: [],
    ...overrides,
  };
}

function send(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    "content-type": "application/json",
    ...headers,
  });
  response.end(JSON.stringify(body));
}

async function readBody(
  request: IncomingMessage,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<
    string,
    unknown
  >;
}

export async function startFakeGitlab(
  initial: Partial<FakeGitlabState> = {},
): Promise<FakeGitlab> {
  const state: FakeGitlabState = {
    tokens: {},
    uploads: {},
    mergeRequests: [],
    jobs: {},
    traces: {},
    calls: [],
    delayMs: 0,
    nextNoteId: 9000,
    nextPipelineId: 5000,
    diffsEndpoint: "diffs",
    forbidden: [],
    lineDiscussions: [],
    ...initial,
  };
  let base = "";

  function user(username: string) {
    return { username, name: `${username.toUpperCase()} Name` };
  }

  function webUrl(mr: FakeMergeRequest): string {
    return `${base}/${mr.projectPath}/-/merge_requests/${mr.iid}`;
  }

  function listShape(mr: FakeMergeRequest) {
    return {
      iid: mr.iid,
      title: mr.title,
      description: mr.description,
      state: mr.state,
      draft: mr.draft,
      source_branch: mr.sourceBranch,
      target_branch: mr.targetBranch,
      updated_at: mr.updatedAt,
      web_url: webUrl(mr),
      author: user(mr.author),
      has_conflicts: mr.hasConflicts,
      references: { full: `${mr.projectPath}!${mr.iid}` },
    };
  }

  function paginate(
    response: ServerResponse,
    items: unknown[],
    query: URLSearchParams,
  ): void {
    const perPage = Number(query.get("per_page") ?? "20");
    const page = Number(query.get("page") ?? "1");
    const slice = items.slice((page - 1) * perPage, page * perPage);
    const hasNext = page * perPage < items.length;
    send(response, 200, slice, {
      "x-next-page": hasNext ? String(page + 1) : "",
    });
  }

  function findMergeRequest(projectPath: string, iid: number) {
    return state.mergeRequests.find(
      (mr) => mr.projectPath === projectPath && mr.iid === iid,
    );
  }

  function allJobs(): {
    pipelineId: number;
    job: FakeJob;
    mr: FakeMergeRequest | undefined;
  }[] {
    return Object.entries(state.jobs).flatMap(([pipelineId, jobs]) =>
      jobs.map((job) => ({
        pipelineId: Number(pipelineId),
        job,
        mr: state.mergeRequests.find(
          (mr) => mr.pipeline?.id === Number(pipelineId),
        ),
      })),
    );
  }

  function jobShape(job: FakeJob, projectPath: string) {
    return {
      id: job.id,
      name: job.name,
      stage: job.stage,
      status: job.status,
      duration: job.duration,
      allow_failure: job.allowFailure ?? false,
      web_url: `${base}/${projectPath}/-/jobs/${job.id}`,
      environment:
        job.environment === undefined ? null : { name: job.environment },
    };
  }

  function diffShape(diff: FakeDiff) {
    return {
      old_path: diff.oldPath,
      new_path: diff.newPath,
      diff: diff.tooLarge === true ? "" : diff.diff,
      new_file: diff.newFile ?? false,
      deleted_file: diff.deletedFile ?? false,
      renamed_file: diff.renamedFile ?? false,
      too_large: diff.tooLarge ?? false,
      collapsed: diff.tooLarge ?? false,
    };
  }

  function pipelineShape(id: number, status: string, projectPath: string) {
    return {
      id,
      status,
      web_url: `${base}/${projectPath}/-/pipelines/${id}`,
    };
  }

  const server = createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", base);
      const query = url.searchParams;
      state.calls.push({
        method: request.method ?? "GET",
        path: url.pathname,
        query: Object.fromEntries(query),
      });
      if (state.delayMs > 0)
        await new Promise((resolve) => setTimeout(resolve, state.delayMs));
      const token =
        state.tokens[String(request.headers["private-token"] ?? "")];
      if (token === undefined) {
        send(response, 401, { message: "401 Unauthorized" });
        return;
      }
      const viewer = token.user;
      const needsApi = request.method !== "GET";
      if (needsApi && token.scope !== "api") {
        send(response, 403, {
          error: "insufficient_scope",
          error_description:
            "The request requires higher privileges than provided by the access token.",
          scope: "api",
        });
        return;
      }
      const path = url.pathname.replace(/^\/api\/v4/, "");
      if (
        request.method !== "GET" &&
        state.forbidden.some((prefix) => path.includes(prefix))
      ) {
        send(response, 403, { message: "403 Forbidden - Protected environment" });
        return;
      }
      if (path === "/user") {
        send(response, 200, {
          id: viewer.id,
          username: viewer.username,
          name: viewer.name,
        });
        return;
      }
      if (path === "/merge_requests") {
        const scope = query.get("scope");
        const stateFilter = query.get("state");
        const reviewer = query.get("reviewer_id");
        const updatedAfter = query.get("updated_after");
        const items = state.mergeRequests
          .filter((mr) =>
            stateFilter === null ? true : mr.state === stateFilter,
          )
          .filter((mr) =>
            updatedAfter === null
              ? true
              : Date.parse(mr.updatedAt) >= Date.parse(updatedAfter),
          )
          .filter((mr) => {
            if (scope === "created_by_me") return mr.author === viewer.username;
            if (scope === "assigned_to_me")
              return mr.assignees.includes(viewer.username);
            if (reviewer !== null)
              return (
                String(viewer.id) === reviewer &&
                mr.reviewers.includes(viewer.username)
              );
            return true;
          })
          .map(listShape);
        paginate(response, items, query);
        return;
      }
      const project = path.match(/^\/projects\/([^/]+)(\/.*)$/);
      if (project === null) {
        send(response, 404, { message: "404 Not Found" });
        return;
      }
      const projectPath = decodeURIComponent(project[1]!);
      const rest = project[2]!;
      const uploadMatch = rest.match(/^\/uploads\/([^/]+)\/([^/]+)$/);
      if (uploadMatch !== null) {
        const upload =
          state.uploads[
            `${projectPath}/${uploadMatch[1]!}/${decodeURIComponent(uploadMatch[2]!)}`
          ];
        if (upload === undefined) {
          send(response, 404, { message: "404 Not Found" });
          return;
        }
        response.writeHead(200, {
          "content-type": upload.contentType,
          "content-length": String(upload.body.byteLength),
        });
        response.end(Buffer.from(upload.body));
        return;
      }
      const mrMatch = rest.match(/^\/merge_requests\/(\d+)(\/.*)?$/);
      if (mrMatch !== null) {
        const mr = findMergeRequest(projectPath, Number(mrMatch[1]));
        if (mr === undefined) {
          send(response, 404, { message: "404 Not found" });
          return;
        }
        const tail = mrMatch[2] ?? "";
        if (tail === "") {
          send(response, 200, {
            ...listShape(mr),
            sha: mr.headSha,
            diff_refs: {
              base_sha: `base${mr.iid}`,
              start_sha: `start${mr.iid}`,
              head_sha: mr.headSha,
            },
            head_pipeline:
              mr.pipeline === null
                ? null
                : {
                    id: mr.pipeline.id,
                    status: mr.pipeline.status,
                    web_url: `${base}/${mr.projectPath}/-/pipelines/${mr.pipeline.id}`,
                  },
          });
          return;
        }
        if (tail === "/approvals") {
          send(response, 200, {
            approvals_required: mr.approvalsRequired,
            approvals_left: Math.max(
              0,
              mr.approvalsRequired - mr.approvedBy.length,
            ),
            approved_by: mr.approvedBy.map((name) => ({ user: user(name) })),
          });
          return;
        }
        if (tail === "/approve" && request.method === "POST") {
          if (!mr.approvedBy.includes(viewer.username))
            mr.approvedBy.push(viewer.username);
          send(response, 201, { id: 1 });
          return;
        }
        if (tail === "/diffs" && state.diffsEndpoint === "diffs") {
          paginate(response, mr.diffs.map(diffShape), query);
          return;
        }
        if (tail === "/changes" && state.diffsEndpoint === "changes") {
          send(response, 200, { changes: mr.diffs.map(diffShape) });
          return;
        }
        if (tail === "/pipelines" && request.method === "POST") {
          const id = state.nextPipelineId++;
          mr.pipeline = { id, status: "created" };
          state.jobs[id] = [];
          send(response, 201, pipelineShape(id, "created", projectPath));
          return;
        }
        if (tail === "/discussions" && request.method === "POST") {
          const body = await readBody(request);
          const position = body.position as Record<string, unknown>;
          if (
            position.head_sha !== mr.headSha ||
            position.base_sha !== `base${mr.iid}`
          ) {
            send(response, 400, {
              message: { line_code: ["must be a valid line code"] },
            });
            return;
          }
          const id = state.nextNoteId++;
          state.lineDiscussions.push({ body: String(body.body), position });
          send(response, 201, {
            id: `line-${id}`,
            notes: [{ id, body: body.body }],
          });
          return;
        }
        if (tail === "/discussions") {
          paginate(
            response,
            mr.discussions.map((discussion) => ({
              id: discussion.id,
              notes: discussion.notes.map((note) => ({
                id: note.id,
                body: note.body,
                author: user(note.author),
                created_at: note.createdAt,
                system: note.system ?? false,
                resolvable: note.resolvable ?? false,
                resolved: note.resolved ?? false,
                position:
                  note.position === undefined || note.position === null
                    ? null
                    : {
                        new_path: note.position.path,
                        new_line: note.position.line,
                      },
              })),
            })),
            query,
          );
          return;
        }
        const notes = tail.match(/^\/discussions\/([^/]+)(\/notes)?$/);
        if (notes !== null) {
          const discussion = mr.discussions.find(
            (entry) => entry.id === decodeURIComponent(notes[1]!),
          );
          if (discussion === undefined) {
            send(response, 404, { message: "404 Discussion Not Found" });
            return;
          }
          if (notes[2] === "/notes" && request.method === "POST") {
            const body = await readBody(request);
            const id = state.nextNoteId++;
            discussion.notes.push({
              id,
              author: viewer.username,
              body: String(body.body ?? ""),
              createdAt: "2026-12-01T00:00:00.000Z",
              resolvable: true,
            });
            send(response, 201, { id });
            return;
          }
          if (request.method === "PUT") {
            const resolved = query.get("resolved") === "true";
            for (const note of discussion.notes)
              if (note.resolvable === true) note.resolved = resolved;
            send(response, 200, { id: discussion.id });
            return;
          }
        }
        send(response, 404, { message: "404 Not Found" });
        return;
      }
      const pipelineMatch = rest.match(/^\/pipelines\/(\d+)\/(retry|cancel)$/);
      if (pipelineMatch !== null && request.method === "POST") {
        const id = Number(pipelineMatch[1]);
        const jobs = state.jobs[id] ?? [];
        for (const job of jobs) {
          if (
            pipelineMatch[2] === "retry" &&
            (job.status === "failed" || job.status === "canceled")
          )
            job.status = "pending";
          if (
            pipelineMatch[2] === "cancel" &&
            ["running", "pending", "created"].includes(job.status)
          )
            job.status = "canceled";
        }
        const status = pipelineMatch[2] === "retry" ? "running" : "canceled";
        for (const mr of state.mergeRequests)
          if (mr.pipeline?.id === id) mr.pipeline.status = status;
        send(response, 201, pipelineShape(id, status, projectPath));
        return;
      }
      const jobsMatch = rest.match(/^\/pipelines\/(\d+)\/jobs$/);
      if (jobsMatch !== null) {
        paginate(
          response,
          (state.jobs[Number(jobsMatch[1])] ?? []).map((job) =>
            jobShape(job, projectPath),
          ),
          query,
        );
        return;
      }
      const jobMatch = rest.match(
        /^\/jobs\/(\d+)(\/trace|\/retry|\/play|\/cancel)?$/,
      );
      if (jobMatch !== null) {
        const found = allJobs().find(
          (entry) => entry.job.id === Number(jobMatch[1]),
        );
        if (found === undefined) {
          send(response, 404, { message: "404 Not found" });
          return;
        }
        if (jobMatch[2] === "/trace") {
          response.writeHead(200, { "content-type": "text/plain" });
          response.end(state.traces[found.job.id] ?? "");
          return;
        }
        if (jobMatch[2] === "/retry") {
          const retried: FakeJob = {
            ...found.job,
            id: found.job.id + 1000,
            status: "pending",
            duration: null,
          };
          state.jobs[found.pipelineId]!.push(retried);
          send(response, 201, jobShape(retried, projectPath));
          return;
        }
        if (jobMatch[2] === "/play") {
          if (found.job.status !== "manual") {
            send(response, 400, { message: "400 Unplayable Job" });
            return;
          }
          const body = await readBody(request);
          const variables = body.job_variables_attributes;
          found.job.status = "pending";
          found.job.variables = Array.isArray(variables)
            ? (variables as { key: string; value: string }[])
            : [];
          send(response, 200, jobShape(found.job, projectPath));
          return;
        }
        if (jobMatch[2] === "/cancel") {
          found.job.status = "canceled";
          send(response, 201, jobShape(found.job, projectPath));
          return;
        }
        send(response, 200, jobShape(found.job, projectPath));
        return;
      }
      send(response, 404, { message: "404 Not Found" });
    })().catch((error: unknown) => {
      send(response, 500, { message: String(error) });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  base = `http://127.0.0.1:${address.port}`;
  return {
    url: base,
    state,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
