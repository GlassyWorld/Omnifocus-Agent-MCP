/** Shared Tree limits; only TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT is public in Phase 3. */
export const TREE_ABSOLUTE_DESIGN_NODE_LIMIT = 20;
export const TREE_PHASE0_CANDIDATE_CANARY_NODE_LIMIT = 5;
/** Phase 3 wire-only ceiling. This is not the Phase 5 production mutation limit. */
export const TREE_PUBLIC_DISABLED_CONTRACT_NODE_LIMIT = 5;
export const TREE_MAX_DEPTH = 5;
export const TREE_MAX_TAGS_PER_NODE = 5;
export const TREE_MAX_UNIQUE_TAG_IDS = 20;
export const TREE_MAX_TAG_REFERENCES = 50;
export const TREE_MAX_NOTE_CHARACTERS = 50_000;
export const TREE_MAX_CANONICAL_JSON_BYTES = 96 * 1024;
export const TREE_FINGERPRINT_NAMESPACE = "create_task:v5:tree:1";
export const TREE_NODE_ID_HASH_NAMESPACE = "create_task:v5:tree:node-id:1";
export const TREE_NODE_SEMANTIC_HASH_NAMESPACE = "create_task:v5:tree:node-semantic:1";
