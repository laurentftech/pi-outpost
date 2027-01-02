/** The tool that draws an interactive page in the conversation: its name, for the server that offers it and the browser that draws it. */
export const INTERACTIVE_PAGE_TOOL = "present_page";

/** The longest page accepted: it stays in the conversation, and the model reads it again at each request. */
export const MAX_INTERACTIVE_PAGE_CHARS = 200_000;
