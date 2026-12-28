export function requireNotPaused(sqlite: any, workspaceId: string): void {
  if (isPaused(sqlite, workspaceId)) throw new Error("Agent is paused");
}
import { isPaused } from "./index";
