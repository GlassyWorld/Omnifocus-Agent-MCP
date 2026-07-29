ObjC.import("Foundation");

const PAYLOAD_PLACEHOLDER = "__OMNIFOCUS_MCP_FOLDER_FACTS_PAYLOAD__";
const MAX_BASE64_LENGTH = 4096;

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
    if (!exactKeys(payload, ["folderId"])
      || typeof payload.folderId !== "string"
      || payload.folderId.length < 1 || payload.folderId.length > 512
      || payload.folderId.trim() !== payload.folderId) throw new Error("invalid_payload");

    const folder = Folder.byIdentifier(payload.folderId);
    if (!folder) return JSON.stringify({
      success: true, exists: false, requestedFolderId: payload.folderId,
    });

    const id = canonicalId(folder);
    if (!id) throw new Error("invalid_folder_id");
    const status = folder.status === Folder.Status.Active ? "Active"
      : folder.status === Folder.Status.Dropped ? "Dropped" : null;
    if (status === null) throw new Error("unknown_folder_status");

    let ancestor = folder.parent;
    let ancestorDropped = false;
    const seen = new Set([id]);
    let depth = 0;
    while (ancestor) {
      if (depth >= 128) throw new Error("folder_chain_too_deep");
      const ancestorId = canonicalId(ancestor);
      if (!ancestorId || seen.has(ancestorId)) throw new Error("invalid_folder_chain");
      seen.add(ancestorId);
      if (ancestor.status === Folder.Status.Dropped) ancestorDropped = true;
      else if (ancestor.status !== Folder.Status.Active) throw new Error("unknown_folder_status");
      ancestor = ancestor.parent;
      depth += 1;
    }
    return JSON.stringify({
      success: true,
      exists: true,
      objectType: "folder",
      requestedFolderId: payload.folderId,
      id,
      name: typeof folder.name === "string" ? folder.name : "",
      status,
      active: status === "Active",
      ancestorDropped,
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
    || encoded.length > MAX_BASE64_LENGTH || !/^[A-Za-z0-9+/=]+$/.test(encoded)) {
    throw new Error("invalid_base64_payload");
  }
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
