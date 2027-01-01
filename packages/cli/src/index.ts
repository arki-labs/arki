/**
 * Typed command-line programs from one `defineCommand`: flags from the input schema, a JSON envelope when piped, stable exit codes.
 */
export type { Cli, Io, Program } from './cli.js';
export { defineCli } from './cli.js';
export type {
  AnyCommand,
  AnyRunContext,
  Command,
  Effects,
  InputKeys,
  InputOf,
  Mode,
  NoInput,
  NoServices,
  OutputOf,
  RunContext,
  ServicesOf,
  Success,
} from './command.js';
export { defineCommand } from './command.js';
/** Stable codes of what a CLI definition throws; each has `@fix` and `@verify` in its JSDoc. */
export { CLI_ERROR_CODES, CliTypeError } from './errors.js';
/** The code of a `CliTypeError`. */
export type { CliErrorCode } from './errors.js';
export type { Envelope, EnvelopeError, EnvelopeMeta, FailureEnvelope, OkEnvelope, Outcome } from './envelope.js';
export type { ExitCodeValue, InputIssue } from './failures.js';
export {
  Cancelled,
  ConfirmationRequired,
  ExitCode,
  InputRequired,
  InvalidInput,
  PreviewUnsupported,
  UnknownCommand,
} from './failures.js';
export { run } from './run.js';
export type { CommandTree, Group, TreeEntry, TreeNode } from './tree.js';
export { group } from './tree.js';
export type { Ui } from './ui.js';
export type { AddedBy, AroundFn, CtxAfter, StepFn, WithFn } from './with.js';
