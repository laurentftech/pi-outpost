const messageOf = (warning: unknown) =>
  typeof warning === "object" && warning !== null && "message" in warning ? String(warning.message) : String(warning);

/**
 * What `bpmn-js` could not read in a file, in words: it gives each as an object around its
 * message. Not its remark that a file declares another encoding than the UTF-8 it was read as.
 */
export function warningMessages(warnings: readonly unknown[]): string[] {
  return warnings.map(messageOf).filter((message) => !/^unsupported document encoding/.test(message));
}
