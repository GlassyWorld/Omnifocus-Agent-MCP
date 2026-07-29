ObjC.import("Foundation");

const PAYLOAD_PLACEHOLDER = "__OMNIFOCUS_MCP_STARTER_CANDIDATE_PAYLOAD__";
const MAX_BASE64_LENGTH = 8192;

const INNER_SOURCE_TEMPLATE = `(() => {
  let writeStarted = false;
  let created = false;
  let taskId = null;
  let failureCategory = "candidate_validation_failed";
  let failureReason = "schema_drift";

  function reject(category, reason) {
    failureCategory = category;
    failureReason = reason;
    throw new Error(category + "." + reason);
  }
  function exactKeys(value, expected) {
    return value && typeof value === "object" && !Array.isArray(value)
      && JSON.stringify(Object.keys(value).sort()) === JSON.stringify(expected.slice().sort());
  }
  function canonicalId(value) {
    try {
      const id = value.id.primaryKey;
      return typeof id === "string" && id.length > 0 && id.length <= 512 ? id : null;
    } catch (_error) { return null; }
  }
  function childrenOf(task) {
    const children = task.children;
    if (!children || typeof children !== "object" || !Number.isInteger(children.length)) {
      reject("candidate_validation_failed", "schema_drift");
    }
    return children;
  }
  function stateDisallowsWrite(task) {
    return task.completed === true
      || task.taskStatus === Task.Status.Completed
      || task.taskStatus === Task.Status.Dropped
      || task.completionDate !== null
      || task.effectiveCompletedDate !== null
      || task.dropDate !== null
      || task.effectiveDropDate !== null;
  }
  try {
    const payload = JSON.parse(Data.fromBase64("${PAYLOAD_PLACEHOLDER}").toString());
    if (!exactKeys(payload, ["candidateTaskId", "name", "projectId"])
      || typeof payload.candidateTaskId !== "string" || payload.candidateTaskId.length < 1 || payload.candidateTaskId.length > 512
      || payload.candidateTaskId.trim() !== payload.candidateTaskId
      || typeof payload.projectId !== "string" || payload.projectId.length < 1 || payload.projectId.length > 512
      || payload.projectId.trim() !== payload.projectId
      || typeof payload.name !== "string" || payload.name.length < 1 || payload.name.length > 500
      || payload.name.trim() !== payload.name) {
      reject("candidate_validation_failed", "invalid_payload");
    }

    const candidate = Task.byIdentifier(payload.candidateTaskId);
    if (!candidate) reject("candidate_not_found", "not_found");
    if (canonicalId(candidate) !== payload.candidateTaskId) {
      reject("candidate_validation_failed", "canonical_id_mismatch");
    }
    if (candidate.project !== null) reject("candidate_not_eligible", "project_root_not_allowed");
    if (childrenOf(candidate).length !== 0) reject("candidate_not_eligible", "candidate_not_leaf");
    if (stateDisallowsWrite(candidate)) reject("candidate_not_eligible", "candidate_not_active");

    const project = candidate.containingProject;
    if (!project || canonicalId(project.task) !== payload.projectId) {
      reject("candidate_validation_failed", "wrong_project");
    }
    if (project.status !== Project.Status.Active) {
      reject("candidate_not_eligible", "project_not_active");
    }
    const parent = candidate.parent;
    if (!parent || canonicalId(parent) !== payload.projectId) {
      reject("candidate_validation_failed", "candidate_not_top_level");
    }
    let folder = project.parentFolder;
    const seenFolders = new Set();
    let depth = 0;
    while (folder) {
      if (depth >= 128) reject("candidate_validation_failed", "folder_chain_unreadable");
      const folderId = canonicalId(folder);
      if (!folderId || seenFolders.has(folderId)) {
        reject("candidate_validation_failed", "folder_chain_unreadable");
      }
      seenFolders.add(folderId);
      if (folder.status !== Folder.Status.Active) {
        reject("candidate_not_eligible", "folder_not_active");
      }
      folder = folder.parent;
      depth += 1;
    }

    writeStarted = true;
    const starter = new Task(payload.name, candidate);
    created = true;
    taskId = canonicalId(starter);
    if (!taskId) throw new Error("missing_task_id");
    candidate.sequential = false;

    return JSON.stringify({
      success: true,
      taskId,
      candidateTaskId: canonicalId(candidate),
      projectId: canonicalId(candidate.containingProject.task),
    });
  } catch (_error) {
    const phase = created ? "postcreate" : (writeStarted ? "unknown" : "prewrite");
    return JSON.stringify({
      success: false,
      phase,
      taskId,
      errorCategory: phase === "postcreate" ? "postcreate_failure"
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
  if (typeof encoded !== "string" || encoded.length === 0
    || encoded.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/=]+$/.test(encoded)) throw new Error("invalid_base64_payload");
  return encoded;
}
function run(argv) {
  try {
    if (!Array.isArray(argv) || argv.length !== 1) throw new Error("invalid_arguments");
    const payload = readPayload(argv[0]);
    const parts = INNER_SOURCE_TEMPLATE.split(PAYLOAD_PLACEHOLDER);
    if (parts.length !== 2) throw new Error("invalid_payload_placeholder");
    return Application("OmniFocus").evaluateJavascript(parts[0] + encodePayload(payload) + parts[1]);
  } catch (_error) {
    return JSON.stringify({ success: false, phase: "prewrite", taskId: null,
      errorCategory: "candidate_validation_failed", reason: "payload_unavailable" });
  }
}
