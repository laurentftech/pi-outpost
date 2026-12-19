/** What Vite gives for a file imported as text (a stylesheet) or as a `data:` URL (a font). */
declare module "*?inline" {
  const content: string;
  export default content;
}
