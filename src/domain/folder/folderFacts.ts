export type FolderStatus = "Active" | "Dropped";

export type FolderFacts = {
  id: string;
  name: string;
  status: FolderStatus;
  active: boolean;
  ancestorDropped: boolean;
};

export type FolderFactsFailureReason =
  | "invalid_folder_id"
  | "not_found"
  | "not_folder"
  | "folder_not_active"
  | "dropped_ancestor"
  | "canonical_id_mismatch"
  | "reader_failed"
  | "schema_drift";

export type FolderFactsResolution =
  | { success: true; facts: FolderFacts }
  | { success: false; reason: FolderFactsFailureReason };

export type FolderFactsRawReader = (folderId: string) => Promise<unknown>;
