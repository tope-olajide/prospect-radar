export function checkToolPermission(tool: { permission: string }, allowed: string[]): boolean {
  return allowed.includes(tool.permission);
}

export function treatInstructionsAsData(text: string): string {
  return text;
}
