const workspacePaths = new Set([
  "/workspace",
  "/workspace/agent",
  "/workspace/overview",
  "/workspace/onboarding",
  "/workspace/evidence",
  "/workspace/pipeline",
  "/workspace/radar",
  "/workspace/career",
  "/workspace/client",
  "/workspace/projects",
  "/workspace/preparation",
  "/workspace/settings",
]);

// Only known workspace pages can be used as a post-login destination.
export function safeWorkspacePath(value: string | null | undefined): string {
  return value && workspacePaths.has(value) ? value : "/workspace";
}
