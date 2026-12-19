/** What `bpmn-js` could not read in a file, in words: it gives each as an object around its message. */
export function warningText(warnings: readonly unknown[]): string {
  return warnings
    .map((warning) => (typeof warning === "object" && warning !== null && "message" in warning ? String(warning.message) : String(warning)))
    .join("; ");
}
