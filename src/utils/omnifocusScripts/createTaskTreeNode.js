ObjC.import("Foundation");

// Phase 2 only: this fixed source is copied into dist but has no production
// registration or default executor. Tests inject a fake executor and never run it.
const PAYLOAD_PLACEHOLDER = "__OMNIFOCUS_MCP_TREE_NODE_PAYLOAD__";
const MAX_BASE64_LENGTH = 128 * 1024;

const INNER_SOURCE_TEMPLATE = `(() => {
  let writeStarted = false;
  let created = false;
  let taskId = null;
  let failureCategory = "payload_validation_failed";
  let failureReason = "schema_drift";

  function reject(category, reason) {
    failureCategory = category;
    failureReason = reason;
    throw new Error(category + "." + reason);
  }

  function exactKeys(value, expected) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    return JSON.stringify(Object.keys(value).sort()) === JSON.stringify(expected.slice().sort());
  }

  function canonicalId(value) {
    try {
      const id = value.id.primaryKey;
      return typeof id === "string" && id.length > 0 && id.length <= 512 ? id : null;
    } catch (_error) {
      return null;
    }
  }

  function validEpoch(value) {
    return value === null || (Number.isInteger(value) && Number.isFinite(value));
  }

  function validatePlacement(placement) {
    if (!placement || typeof placement !== "object" || Array.isArray(placement)) {
      reject("payload_validation_failed", "schema_drift");
    }
    if (placement.kind === "externalInbox") {
      if (!exactKeys(placement, ["kind", "expectedProjectId"]) || placement.expectedProjectId !== null) {
        reject("payload_validation_failed", "schema_drift");
      }
      return;
    }
    if (placement.kind === "externalProject") {
      if (
        !exactKeys(placement, ["kind", "projectId", "expectedProjectId"])
        || typeof placement.projectId !== "string"
        || placement.projectId.length < 1
        || placement.projectId.length > 512
        || placement.expectedProjectId !== placement.projectId
      ) reject("payload_validation_failed", "schema_drift");
      return;
    }
    if (placement.kind === "externalParent") {
      if (
        !exactKeys(placement, ["kind", "parentTaskId", "expectedProjectId"])
        || typeof placement.parentTaskId !== "string"
        || placement.parentTaskId.length < 1
        || placement.parentTaskId.length > 512
        || (placement.expectedProjectId !== null && (
          typeof placement.expectedProjectId !== "string"
          || placement.expectedProjectId.length < 1
          || placement.expectedProjectId.length > 512
        ))
      ) reject("payload_validation_failed", "schema_drift");
      return;
    }
    if (placement.kind === "batchParent") {
      if (
        !exactKeys(placement, [
          "kind", "parentTaskId", "parentNodeOrdinal", "parentNodeSemanticHash", "expectedProjectId",
        ])
        || typeof placement.parentTaskId !== "string"
        || placement.parentTaskId.length < 1
        || placement.parentTaskId.length > 512
        || !Number.isInteger(placement.parentNodeOrdinal)
        || placement.parentNodeOrdinal < 0
        || typeof placement.parentNodeSemanticHash !== "string"
        || !/^[a-f0-9]{64}$/.test(placement.parentNodeSemanticHash)
        || (placement.expectedProjectId !== null && (
          typeof placement.expectedProjectId !== "string"
          || placement.expectedProjectId.length < 1
          || placement.expectedProjectId.length > 512
        ))
      ) reject("payload_validation_failed", "schema_drift");
      return;
    }
    reject("payload_validation_failed", "schema_drift");
  }

  function validatePayload(payload) {
    if (!exactKeys(payload, [
      "placement", "name", "note", "plannedDateEpochMs", "dueDateEpochMs",
      "deferDateEpochMs", "flagged", "estimatedMinutes", "tagIds",
    ])) reject("payload_validation_failed", "schema_drift");
    validatePlacement(payload.placement);
    if (
      typeof payload.name !== "string" || payload.name.length < 1 || payload.name.length > 500
      || typeof payload.note !== "string" || payload.note.length > 20000
      || typeof payload.flagged !== "boolean"
      || !validEpoch(payload.plannedDateEpochMs)
      || !validEpoch(payload.dueDateEpochMs)
      || !validEpoch(payload.deferDateEpochMs)
      || (payload.estimatedMinutes !== null && (
        !Number.isInteger(payload.estimatedMinutes)
        || payload.estimatedMinutes < 1
        || payload.estimatedMinutes > 10080
      ))
      || !Array.isArray(payload.tagIds)
      || payload.tagIds.length > 5
      || payload.tagIds.some(id => typeof id !== "string" || id.length < 1 || id.length > 512)
    ) reject("payload_validation_failed", "schema_drift");
    if (new Set(payload.tagIds).size !== payload.tagIds.length) {
      reject("tag_validation_failed", "duplicate_requested_id");
    }
  }

  function optionalDatePresent(value, reason) {
    if (value === null) return false;
    if (value && typeof value.getTime === "function" && Number.isFinite(value.getTime())) return true;
    reject("destination_validation_failed", reason);
  }

  function knownTaskStatus(task) {
    if (
      task.taskStatus === Task.Status.Available
      || task.taskStatus === Task.Status.Blocked
      || task.taskStatus === Task.Status.Completed
      || task.taskStatus === Task.Status.Dropped
      || task.taskStatus === Task.Status.DueSoon
      || task.taskStatus === Task.Status.Next
      || task.taskStatus === Task.Status.Overdue
    ) return task.taskStatus;
    reject("destination_validation_failed", "unknown_status");
  }

  function taskState(task) {
    if (typeof task.completed !== "boolean") reject("destination_validation_failed", "schema_drift");
    const completionDate = optionalDatePresent(task.completionDate, "schema_drift");
    const effectiveCompletionDate = optionalDatePresent(task.effectiveCompletedDate, "schema_drift");
    const dropDate = optionalDatePresent(task.dropDate, "schema_drift");
    const effectiveDropDate = optionalDatePresent(task.effectiveDropDate, "schema_drift");
    const status = knownTaskStatus(task);
    return {
      completed: task.completed || completionDate || effectiveCompletionDate
        || status === Task.Status.Completed,
      dropped: dropDate || effectiveDropDate || status === Task.Status.Dropped,
    };
  }

  function childrenOf(task) {
    let children;
    try { children = task.children; } catch (_error) {
      reject("destination_validation_failed", "schema_drift");
    }
    if (!children || !Number.isInteger(children.length) || typeof children.map !== "function") {
      reject("destination_validation_failed", "schema_drift");
    }
    return children;
  }

  function taskKind(task) {
    let project;
    try { project = task.project; } catch (_error) {
      reject("destination_validation_failed", "schema_drift");
    }
    if (project !== null) return "project_root";
    return childrenOf(task).length > 0 ? "action_group" : "action";
  }

  function parentOf(task) {
    let parent;
    try { parent = task.parent; } catch (_error) {
      reject("destination_validation_failed", "parent_chain_unreadable");
    }
    if (parent !== null && (!parent || typeof parent !== "object")) {
      reject("destination_validation_failed", "parent_chain_unreadable");
    }
    return parent;
  }

  function validateFolderChain(project) {
    let folder;
    try { folder = project.parentFolder; } catch (_error) {
      reject("destination_validation_failed", "ancestor_state_unknown");
    }
    const seen = new Set();
    let depth = 0;
    while (folder) {
      if (depth >= 128) reject("destination_validation_failed", "ancestor_state_unknown");
      const id = canonicalId(folder);
      if (!id) reject("destination_validation_failed", "malformed_id");
      if (seen.has(id)) reject("destination_validation_failed", "parent_chain_cycle");
      seen.add(id);
      if (folder.status === Folder.Status.Dropped) {
        reject("destination_not_active", "dropped_folder_ancestor");
      }
      if (folder.status !== Folder.Status.Active) {
        reject("destination_validation_failed", "ancestor_state_unknown");
      }
      try { folder = folder.parent; } catch (_error) {
        reject("destination_validation_failed", "ancestor_state_unknown");
      }
      depth += 1;
    }
  }

  function validateProject(project, expectedProjectId) {
    if (!project || typeof project !== "object") {
      reject("destination_validation_failed", "ancestor_state_unknown");
    }
    let rootTask;
    try { rootTask = project.task; } catch (_error) {
      reject("destination_validation_failed", "ancestor_state_unknown");
    }
    const projectId = canonicalId(rootTask);
    if (!projectId) reject("destination_validation_failed", "malformed_id");
    if (projectId !== expectedProjectId) {
      reject("destination_validation_failed", "project_context_drift");
    }
    if (project.status !== Project.Status.Active) {
      if (
        project.status === Project.Status.OnHold
        || project.status === Project.Status.Done
        || project.status === Project.Status.Dropped
      ) reject("destination_not_active", "project_not_active");
      reject("destination_validation_failed", "ancestor_state_unknown");
    }
    validateFolderChain(project);
    return projectId;
  }

  function resolveProject(projectId) {
    let project;
    try { project = Project.byIdentifier(projectId); } catch (_error) {
      reject("destination_validation_failed", "query_failed");
    }
    if (!project) reject("destination_not_found", "not_found");
    return { container: project, projectId: validateProject(project, projectId), parentId: projectId };
  }

  function resolveParent(placement) {
    let parent;
    try { parent = Task.byIdentifier(placement.parentTaskId); } catch (_error) {
      reject("destination_validation_failed", "query_failed");
    }
    if (!parent) reject("destination_not_found", "not_found");
    const resolvedId = canonicalId(parent);
    if (!resolvedId) reject("destination_validation_failed", "malformed_id");
    if (resolvedId !== placement.parentTaskId) {
      reject("destination_validation_failed", "canonical_id_mismatch");
    }
    const kind = taskKind(parent);
    if (kind === "project_root") reject("destination_not_allowed", "project_root_not_allowed");
    if (placement.kind === "externalParent" && kind !== "action_group") {
      reject("destination_not_allowed", "unsupported_parent_kind");
    }
    if (placement.kind === "batchParent" && kind !== "action" && kind !== "action_group") {
      reject("destination_not_allowed", "unsupported_parent_kind");
    }
    const state = taskState(parent);
    if (state.completed) reject("destination_not_active", "self_completed");
    if (state.dropped) reject("destination_not_active", "self_dropped");

    const seen = new Set([resolvedId]);
    let ancestor = parentOf(parent);
    let projectRootId = null;
    let depth = 0;
    while (ancestor) {
      if (depth >= 128) reject("destination_validation_failed", "parent_chain_unreadable");
      const ancestorId = canonicalId(ancestor);
      if (!ancestorId) reject("destination_validation_failed", "malformed_id");
      if (seen.has(ancestorId)) reject("destination_validation_failed", "parent_chain_cycle");
      seen.add(ancestorId);
      if (taskKind(ancestor) === "project_root") projectRootId = ancestorId;
      const ancestorState = taskState(ancestor);
      if (ancestorState.completed) reject("destination_not_active", "ancestor_completed");
      if (ancestorState.dropped) reject("destination_not_active", "ancestor_dropped");
      ancestor = parentOf(ancestor);
      depth += 1;
    }

    let project;
    try { project = parent.containingProject || parent.project; } catch (_error) {
      reject("destination_validation_failed", "ancestor_state_unknown");
    }
    let actualProjectId = null;
    if (project) {
      if (placement.expectedProjectId === null) {
        reject("destination_validation_failed", "project_context_drift");
      }
      actualProjectId = validateProject(project, placement.expectedProjectId);
      if (projectRootId !== null && projectRootId !== actualProjectId) {
        reject("destination_validation_failed", "orphan_parent");
      }
    } else if (placement.expectedProjectId !== null || projectRootId !== null) {
      reject("destination_validation_failed", "project_context_drift");
    }
    return { container: parent, projectId: actualProjectId, parentId: resolvedId };
  }

  function resolvePlacement(placement) {
    if (placement.kind === "externalInbox") {
      return { container: null, projectId: null, parentId: null, inInbox: true };
    }
    if (placement.kind === "externalProject") {
      const value = resolveProject(placement.projectId);
      return { ...value, inInbox: false };
    }
    return { ...resolveParent(placement), inInbox: false };
  }

  function nativeTagStatus(tag) {
    if (tag.status === Tag.Status.Active) return "Active";
    if (tag.status === Tag.Status.OnHold) return "OnHold";
    if (tag.status === Tag.Status.Dropped) return "Dropped";
    return null;
  }

  function resolveTags(requestedIds) {
    const tags = [];
    const exclusiveGroups = new Set();
    for (const requestedId of requestedIds) {
      let tag;
      try { tag = Tag.byIdentifier(requestedId); } catch (_error) {
        reject("tag_validation_failed", "lookup_failed");
      }
      if (!tag) reject("tag_not_found", "not_found");
      if (canonicalId(tag) !== requestedId) {
        reject("tag_validation_failed", "canonical_id_mismatch");
      }
      let cursor = tag;
      const seen = new Set();
      let depth = 0;
      let exclusiveGroupId = null;
      while (cursor) {
        const id = canonicalId(cursor);
        if (!id) reject("tag_validation_failed", "malformed_id");
        if (seen.has(id)) reject("tag_validation_failed", "parent_cycle");
        seen.add(id);
        const status = nativeTagStatus(cursor);
        if (!status) reject("tag_validation_failed", "unknown_status");
        if (status !== "Active") {
          const prefix = depth === 0 ? "self_" : "ancestor_";
          reject("tag_not_allowed", prefix + (status === "OnHold" ? "on_hold" : "dropped"));
        }
        let next;
        try { next = cursor.parent; } catch (_error) {
          reject("tag_validation_failed", "parent_unreadable");
        }
        if (depth === 0 && next) {
          if (typeof next.childrenAreMutuallyExclusive !== "boolean") {
            reject("tag_validation_failed", "property_unreadable");
          }
          if (next.childrenAreMutuallyExclusive) {
            exclusiveGroupId = canonicalId(next);
            if (!exclusiveGroupId) reject("tag_validation_failed", "malformed_id");
          }
        }
        cursor = next;
        depth += 1;
      }
      if (exclusiveGroupId !== null) {
        if (exclusiveGroups.has(exclusiveGroupId)) {
          reject("mutually_exclusive_tags", "mutually_exclusive");
        }
        exclusiveGroups.add(exclusiveGroupId);
      }
      tags.push(tag);
    }
    return tags;
  }

  try {
    const payload = JSON.parse(Data.fromBase64("${PAYLOAD_PLACEHOLDER}").toString());
    validatePayload(payload);
    const target = resolvePlacement(payload.placement);
    const tags = resolveTags(payload.tagIds);

    writeStarted = true;
    const task = target.container ? new Task(payload.name, target.container) : new Task(payload.name);
    created = true;
    taskId = canonicalId(task);
    if (!taskId) throw new Error("missing_task_id");
    task.note = payload.note;
    task.flagged = payload.flagged;
    if (payload.estimatedMinutes !== null) task.estimatedMinutes = payload.estimatedMinutes;
    if (payload.plannedDateEpochMs !== null) task.plannedDate = new Date(payload.plannedDateEpochMs);
    if (payload.dueDateEpochMs !== null) task.dueDate = new Date(payload.dueDateEpochMs);
    if (payload.deferDateEpochMs !== null) task.deferDate = new Date(payload.deferDateEpochMs);
    if (tags.length > 0) task.addTags(tags);
    const actualTagIds = task.tags.map(tag => canonicalId(tag));
    if (actualTagIds.some(id => id === null)) throw new Error("malformed_actual_tag_id");
    return JSON.stringify({
      success: true,
      taskId,
      placement: {
        inInbox: target.inInbox,
        projectId: target.projectId,
        parentId: target.parentId,
      },
      tagIds: actualTagIds,
    });
  } catch (_error) {
    const phase = created ? "postcreate" : (writeStarted ? "unknown" : "prewrite");
    return JSON.stringify({
      success: false,
      phase,
      taskId,
      errorCategory: phase === "postcreate"
        ? "postcreate_failure"
        : (phase === "unknown" ? "unknown" : failureCategory),
      reason: phase === "prewrite" ? failureReason : null,
    });
  }
})()`;

function readPayload(path) {
  const data = $.NSData.dataWithContentsOfFile(path);
  if (!data) throw new Error("payload_unavailable");
  const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding);
  return JSON.parse(ObjC.unwrap(text));
}

function encodePayload(payload) {
  const text = $.NSString.alloc.initWithUTF8String(JSON.stringify(payload));
  const data = text.dataUsingEncoding($.NSUTF8StringEncoding);
  const encoded = ObjC.unwrap(data.base64EncodedStringWithOptions(0));
  if (
    typeof encoded !== "string"
    || encoded.length === 0
    || encoded.length > MAX_BASE64_LENGTH
    || !/^[A-Za-z0-9+/=]+$/.test(encoded)
  ) throw new Error("invalid_base64_payload");
  return encoded;
}

function buildInnerSource(encoded) {
  const parts = INNER_SOURCE_TEMPLATE.split(PAYLOAD_PLACEHOLDER);
  if (parts.length !== 2) throw new Error("invalid_payload_placeholder");
  return parts[0] + encoded + parts[1];
}

function run(argv) {
  let evaluationStarted = false;
  try {
    if (!Array.isArray(argv) || argv.length !== 1) throw new Error("invalid_arguments");
    const payload = readPayload(argv[0]);
    const source = buildInnerSource(encodePayload(payload));
    const app = Application("OmniFocus");
    evaluationStarted = true;
    return app.evaluateJavascript(source);
  } catch (_error) {
    return JSON.stringify({
      success: false,
      phase: evaluationStarted ? "unknown" : "prewrite",
      taskId: null,
      errorCategory: evaluationStarted ? "unknown" : "payload_validation_failed",
      reason: evaluationStarted ? null : "schema_drift",
    });
  }
}
