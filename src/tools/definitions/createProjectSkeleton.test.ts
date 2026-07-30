import { describe, expect, it, vi } from "vitest";
import {
  type CreateProjectSkeletonAuditRecord,
  type CreateProjectSkeletonHandlerService,
  handler,
  inputSchema,
  schema,
} from "./createProjectSkeleton.js";

const key = "123e4567-e89b-42d3-a456-426614174000";
const enabledEnv = {
  OMNIFOCUS_CREATE_TASK_ENABLED: "true",
  OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED: "true",
};
const input = {
  name: "Project",
  destination: { kind: "folder" as const, folderId: "folder-1" },
  projectType: "parallel" as const,
  groups: [{
    name: "Group",
    starterAction: { name: "Start" },
  }],
  idempotencyKey: key,
};
const success = {
  success: true as const,
  operation: { idempotencyKey: key, replayed: false },
  project: {
    id: "project-1",
    name: "Project",
    folderId: "folder-1",
    projectType: "parallel" as const,
    verified: true as const,
  },
  groups: [{
    index: 0,
    id: "group-1",
    name: "Group",
    verified: true as const,
    starterAction: {
      id: "starter-1",
      name: "Start",
      verified: true as const,
    },
  }],
  partial: false as const,
};

function extra(requestId: string | number = 1) {
  return { requestId } as Parameters<typeof handler>[1];
}

describe("create_project_skeleton adapter", () => {
  it("publishes only the fixed strict public shape and preserves the 1-5 capacity", () => {
    expect(Object.keys(schema.shape).sort()).toEqual([
      "destination",
      "groups",
      "idempotencyKey",
      "name",
      "projectType",
    ]);
    expect(inputSchema.safeParse(input).success).toBe(true);
    expect(inputSchema.safeParse({ ...input, groups: [] }).success).toBe(false);
    expect(inputSchema.safeParse({
      ...input,
      groups: Array.from({ length: 5 }, (_, index) => ({
        name: `Group ${index}`,
        starterAction: { name: `Start ${index}` },
      })),
    }).success).toBe(true);
    expect(inputSchema.safeParse({
      ...input,
      groups: Array.from({ length: 6 }, (_, index) => ({
        name: `Group ${index}`,
        starterAction: { name: `Start ${index}` },
      })),
    }).success).toBe(false);
    expect(inputSchema.safeParse({ ...input, additionalActions: [] }).success).toBe(false);
    expect(inputSchema.safeParse({
      ...input,
      destination: { kind: "folder", folderId: "folder-1", path: "Work" },
    }).success).toBe(false);
  });

  it("dispatches one valid request through the injected Service and maps success unchanged", async () => {
    const service: CreateProjectSkeletonHandlerService = {
      execute: vi.fn(async () => success),
    };
    const records: CreateProjectSkeletonAuditRecord[] = [];

    const result = await handler(input, extra(), service, enabledEnv, record => {
      records.push(record);
    });

    expect(service.execute).toHaveBeenCalledOnce();
    expect(service.execute).toHaveBeenCalledWith(input);
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual(success);
    expect(JSON.parse(result.content[0].text)).toEqual(success);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ resultCode: "success" });
    expect(JSON.stringify(records)).not.toContain("project-1");
    expect(JSON.stringify(records)).not.toContain("folder-1");
  });

  it("preserves a domain failure union including verified progress", async () => {
    const failure = {
      success: false as const,
      code: "partial_success",
      message: "The second Group could not be completed.",
      mayHaveWritten: true,
      retrySafe: false,
      progress: {
        project: success.project,
        groups: success.groups,
      },
    };
    const service: CreateProjectSkeletonHandlerService = {
      execute: vi.fn(async () => failure),
    };

    const result = await handler(input, extra(), service, enabledEnv, vi.fn());

    expect(result.isError).toBe(true);
    expect(result.structuredContent).toEqual(failure);
    expect(JSON.parse(result.content[0].text)).toEqual(failure);
  });

  it("rejects relation-invalid input before Service dispatch", async () => {
    const service: CreateProjectSkeletonHandlerService = { execute: vi.fn() };
    const duplicateGroups = {
      ...input,
      groups: [input.groups[0], input.groups[0]],
    };

    const result = await handler(
      duplicateGroups,
      extra(),
      service,
      enabledEnv,
      vi.fn(),
    );

    expect(service.execute).not.toHaveBeenCalled();
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({
      success: false,
      code: "invalid_arguments",
      mayHaveWritten: false,
      retrySafe: true,
    });
  });

  it("cannot bypass either default-off mutation gate by calling the adapter directly", async () => {
    const service: CreateProjectSkeletonHandlerService = { execute: vi.fn() };

    for (const env of [
      {},
      { OMNIFOCUS_CREATE_PROJECT_SKELETON_ENABLED: "true" },
      { OMNIFOCUS_CREATE_TASK_ENABLED: "true" },
    ]) {
      const result = await handler(input, extra(), service, env, vi.fn());
      expect(result.structuredContent).toMatchObject({
        success: false,
        code: "write_disabled",
        mayHaveWritten: false,
        retrySafe: false,
      });
    }
    expect(service.execute).not.toHaveBeenCalled();
  });

  it("fails closed when Service execution does not yield a trustworthy result", async () => {
    const service: CreateProjectSkeletonHandlerService = {
      execute: vi.fn(async () => {
        throw new Error("private executor detail");
      }),
    };

    const result = await handler(input, extra(), service, enabledEnv, vi.fn());

    expect(result.structuredContent).toMatchObject({
      success: false,
      code: "outcome_uncertain",
      mayHaveWritten: true,
      retrySafe: false,
    });
    expect(result.content[0].text).not.toContain("private executor detail");
  });
});
