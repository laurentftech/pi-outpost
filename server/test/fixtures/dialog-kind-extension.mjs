/**
 * `/ask-permission` opens a confirm that says what it waits for (`blockedKind`), and reports the
 * answer as a notification, so a test can answer it and see that the answer came back.
 */
export default (pi) => {
  pi.registerCommand("ask-permission", {
    description: "Ask for a permission, saying so",
    handler: async (_args, ctx) => {
      const allowed = await ctx.ui.confirm("Run the deploy script?", "It pushes to production.", { blockedKind: "permission" });
      ctx.ui.notify(`answered: ${allowed}`, "info");
    },
  });
};
