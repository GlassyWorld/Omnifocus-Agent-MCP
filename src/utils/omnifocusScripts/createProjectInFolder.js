ObjC.import("Foundation");

const PAYLOAD_PLACEHOLDER = "__OMNIFOCUS_MCP_CREATE_PROJECT_PAYLOAD__";
const MAX_BASE64_LENGTH = 8192;

const INNER_SOURCE_TEMPLATE = `(() => {
  let writeStarted = false;
  let created = false;
  let projectId = null;
  let failureCategory = "folder_validation_failed";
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
  try {
    const payload = JSON.parse(Data.fromBase64("${PAYLOAD_PLACEHOLDER}").toString());
    if (!exactKeys(payload, ["folderId", "name", "projectType"])
      || typeof payload.folderId !== "string" || payload.folderId.length < 1 || payload.folderId.length > 512
      || payload.folderId.trim() !== payload.folderId
      || typeof payload.name !== "string" || payload.name.length < 1 || payload.name.length > 500
      || payload.name.trim() !== payload.name
      || (payload.projectType !== "parallel" && payload.projectType !== "sequential")) {
      reject("folder_validation_failed", "invalid_payload");
    }

    const folder = Folder.byIdentifier(payload.folderId);
    if (!folder) reject("folder_not_found", "not_found");
    if (canonicalId(folder) !== payload.folderId) reject("folder_validation_failed", "canonical_id_mismatch");
    if (folder.status === Folder.Status.Dropped) reject("folder_not_active", "self_dropped");
    if (folder.status !== Folder.Status.Active) reject("folder_validation_failed", "unknown_status");

    let ancestor = folder.parent;
    const seen = new Set([payload.folderId]);
    let depth = 0;
    while (ancestor) {
      if (depth >= 128) reject("folder_validation_failed", "ancestor_state_unknown");
      const ancestorId = canonicalId(ancestor);
      if (!ancestorId || seen.has(ancestorId)) reject("folder_validation_failed", "invalid_folder_chain");
      seen.add(ancestorId);
      if (ancestor.status === Folder.Status.Dropped) reject("folder_not_active", "dropped_ancestor");
      if (ancestor.status !== Folder.Status.Active) reject("folder_validation_failed", "ancestor_state_unknown");
      ancestor = ancestor.parent;
      depth += 1;
    }

    writeStarted = true;
    const project = new Project(payload.name, folder);
    created = true;
    projectId = canonicalId(project.task);
    if (!projectId) throw new Error("missing_project_id");
    project.sequential = payload.projectType === "sequential";
    project.status = Project.Status.Active;

    return JSON.stringify({
      success: true,
      project: {
        id: projectId,
        name: project.name,
        folderId: canonicalId(project.parentFolder),
        projectType: project.sequential ? "sequential" : "parallel",
        status: project.status === Project.Status.Active ? "active" : "unknown",
      },
    });
  } catch (_error) {
    const phase = created ? "postcreate" : (writeStarted ? "unknown" : "prewrite");
    return JSON.stringify({
      success: false,
      phase,
      projectId,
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
    return JSON.stringify({ success: false, phase: "prewrite", projectId: null,
      errorCategory: "folder_validation_failed", reason: "payload_unavailable" });
  }
}
