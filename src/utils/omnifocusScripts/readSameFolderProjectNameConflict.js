ObjC.import("Foundation");

const PAYLOAD_PLACEHOLDER = "__OMNIFOCUS_MCP_PROJECT_CONFLICT_PAYLOAD__";
const MAX_BASE64_LENGTH = 8192;

const INNER_SOURCE_TEMPLATE = `(() => {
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
    if (!exactKeys(payload, ["folderId", "projectName"])
      || typeof payload.folderId !== "string" || payload.folderId.length < 1 || payload.folderId.length > 512
      || payload.folderId.trim() !== payload.folderId
      || typeof payload.projectName !== "string" || payload.projectName.length < 1 || payload.projectName.length > 500
      || payload.projectName.trim() !== payload.projectName) throw new Error("invalid_payload");

    const folder = Folder.byIdentifier(payload.folderId);
    if (!folder) return JSON.stringify({ success: false, reason: "folder_not_found" });
    if (canonicalId(folder) !== payload.folderId) throw new Error("canonical_id_mismatch");
    const directProjects = folder.projects;
    if (!directProjects || typeof directProjects[Symbol.iterator] !== "function") throw new Error("schema_drift");
    const normalizedProjects = Array.from(directProjects);
    const matchingCount = normalizedProjects.filter(project => project.name === payload.projectName).length;
    return JSON.stringify({
      success: true,
      folderId: payload.folderId,
      projectName: payload.projectName,
      matchingCount,
    });
  } catch (_error) {
    return JSON.stringify({ success: false, reason: "reader_failed" });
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
    return JSON.stringify({ success: false, reason: "reader_failed" });
  }
}
