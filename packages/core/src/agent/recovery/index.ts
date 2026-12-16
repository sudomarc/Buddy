export {
  InMemoryOperationStore,
  RecoveryManager,
  createRecoveryManager,
} from "./manager.js";

export {
  FileOperationStore,
  createFileOperationStore,
} from "./file-store.js";

export {
  ElectronOperationStore,
  createElectronOperationStore,
} from "./electron-store.js";

export type {
  OperationState,
  OperationCheckpoint,
  RecoveryConfig,
  RecoveryResult,
  OperationEvent,
  OperationEventType,
  OperationStore,
  OperationType,
} from "./types.js";