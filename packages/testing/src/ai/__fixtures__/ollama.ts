/**
 * Whether an Ollama daemon answers at the default address, probed once per test file.
 *
 * Why: the AI kit tests run the real local model, and a runner without Ollama (CI) cannot. Those
 * tests skip there, and the skip says why in the test name. A daemon that runs without the model
 * still runs them, so they fail with the `ollama pull` command instead of passing quietly.
 */
export const OLLAMA_URL = 'http://127.0.0.1:11434';

export const ollamaRunning = await fetch(`${OLLAMA_URL}/api/version`, { signal: AbortSignal.timeout(3000) }).then(
  response => response.ok,
  () => false,
);

/** The suffix a skipped describe carries, so the report names what is missing. */
export const NEEDS_OLLAMA = `(needs \`ollama serve\` at ${OLLAMA_URL})`;
