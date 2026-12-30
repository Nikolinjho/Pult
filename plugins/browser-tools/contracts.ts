import { defineRpcContract } from "@pult/plugin-sdk";
import { z } from "zod";

const id = z.string().min(1).max(160);
export const targetSchema = z
  .object({
    hostId: id,
    instanceId: id,
    generation: id,
    tabId: id,
  })
  .strict();
export type Target = z.infer<typeof targetSchema>;
export const depthSchema = z.number().int().min(1).max(40).default(12);
export const frameSchema = z
  .object({
    id,
    parentId: id.nullable(),
    name: z.string().max(500),
    url: z.string().max(4000),
  })
  .strict();
export type FrameInfo = z.infer<typeof frameSchema>;
export const snapshotSchema = z
  .object({
    snapshotId: z.string().uuid(),
    target: targetSchema,
    url: z.string().max(4000),
    title: z.string().max(500),
    tree: z.string().max(60000),
    frames: z.array(frameSchema).max(128),
    truncated: z.boolean(),
  })
  .strict();
export type Snapshot = z.infer<typeof snapshotSchema>;
export const inspectionSchema = z
  .object({
    snapshotId: z.string().uuid(),
    ref: z.string().min(1).max(80),
    tagName: z.string().max(100),
    aria: z.string().max(4000),
    text: z.string().max(4000),
    attributes: z.record(z.string().max(100), z.string().max(2000)),
    visible: z.boolean(),
    enabled: z.boolean(),
    editable: z.boolean(),
    bounds: z
      .object({
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type Inspection = z.infer<typeof inspectionSchema>;
export const framesSchema = z
  .object({
    snapshotId: z.string().uuid(),
    frames: z.array(frameSchema).max(128),
  })
  .strict();
export const pageErrorSchema = z
  .object({
    kind: z.enum(["console", "exception", "request"]),
    text: z.string().max(1000),
    url: z.string().max(500).nullable(),
    status: z.number().int().nullable(),
    count: z.number().int().min(1),
  })
  .strict();
export type PageError = z.infer<typeof pageErrorSchema>;
export const pageErrorsSchema = z
  .object({
    snapshotId: z.string().uuid(),
    url: z.string().max(500),
    errors: z.array(pageErrorSchema).max(100),
    truncated: z.boolean(),
  })
  .strict();
export type PageErrors = z.infer<typeof pageErrorsSchema>;
export const tabsSchema = z
  .object({
    tabs: z
      .array(
        z
          .object({
            target: targetSchema,
            url: z.string().max(4000),
            title: z.string().max(500),
            controlled: z.boolean(),
          })
          .strict(),
      )
      .max(256),
  })
  .strict();
const threadSchema = z.object({ threadId: id }).strict();
export const snapshotInputSchema = threadSchema.extend({
  target: targetSchema,
  depth: depthSchema,
});
export const ownedInputSchema = threadSchema.extend({
  snapshotId: z.string().uuid(),
});
export const refInputSchema = ownedInputSchema.extend({
  ref: z.string().min(1).max(80),
});
export const fillInputSchema = refInputSchema.extend({
  value: z.string().max(32000),
});
export const errorsInputSchema = ownedInputSchema.extend({
  reload: z.boolean().default(false),
});
const autoCheckProjectSchema = z
  .object({
    projectId: z.string(),
    enabled: z.boolean(),
    url: z.string().nullable(),
  })
  .strict();
export type AutoCheckProject = z.infer<typeof autoCheckProjectSchema>;
const autoCheckViewSchema = autoCheckProjectSchema
  .extend({ name: z.string() })
  .strict();
export type AutoCheckView = z.infer<typeof autoCheckViewSchema>;
const okSchema = z.object({ ok: z.literal(true) }).strict();
export const rpcContract = defineRpcContract({
  tabs: {
    input: threadSchema.extend({ hostId: id.optional() }),
    output: tabsSchema,
  },
  snapshot: { input: snapshotInputSchema, output: snapshotSchema },
  frames: { input: ownedInputSchema, output: framesSchema },
  inspect: { input: refInputSchema, output: inspectionSchema },
  click: { input: refInputSchema, output: snapshotSchema },
  fill: { input: fillInputSchema, output: snapshotSchema },
  errors: { input: errorsInputSchema, output: pageErrorsSchema },
  release: { input: ownedInputSchema, output: okSchema },
});
export const autoCheckContract = defineRpcContract({
  autoCheckGet: {
    input: z.object({ projectId: id }).strict(),
    output: autoCheckProjectSchema,
  },
  autoCheckList: {
    input: z.object({}).strict(),
    output: z.object({ projects: z.array(autoCheckViewSchema) }).strict(),
  },
  autoCheckSet: {
    input: z
      .object({
        projectId: id,
        enabled: z.boolean().optional(),
        url: z.string().max(4000).optional(),
      })
      .strict(),
    output: autoCheckProjectSchema,
  },
});
const sessionSchema = z.object({ sessionId: z.string().uuid() }).strict();
const hostOwnedSchema = sessionSchema.extend({ snapshotId: z.string().uuid() });
const hostRefSchema = hostOwnedSchema.extend({
  ref: z.string().min(1).max(80),
});
export const hostContract = defineRpcContract({
  open: {
    input: sessionSchema.extend({
      target: targetSchema,
      wsEndpoint: z.string().url(),
      expiresAt: z.number().int(),
      depth: depthSchema,
    }),
    output: snapshotSchema,
  },
  snapshot: {
    input: sessionSchema.extend({ depth: depthSchema }),
    output: snapshotSchema,
  },
  frames: { input: hostOwnedSchema, output: framesSchema },
  inspect: { input: hostRefSchema, output: inspectionSchema },
  click: { input: hostRefSchema, output: snapshotSchema },
  fill: {
    input: hostRefSchema.extend({ value: z.string().max(32000) }),
    output: snapshotSchema,
  },
  errors: {
    input: hostOwnedSchema.extend({ reload: z.boolean() }),
    output: pageErrorsSchema,
  },
  close: { input: sessionSchema, output: okSchema },
});
