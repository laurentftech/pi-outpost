/**
 * Why a question's signal aborts when what asked it ended — its command, or its git — rather than
 * the turn (`sandboxGrantBroker.ts`).
 *
 * In a file of its own, importing nothing: the broker reaches `sandbox.ts` and the agent's tools,
 * and the relay importing it from there closed a cycle that stopped pi's RPC child from starting.
 */
export const COMMAND_ENDED = Symbol("the command ended");
