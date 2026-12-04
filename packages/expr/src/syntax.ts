/**
 * Input syntax (RFC §5) is explicit, never sniffed. Two presets cover every
 * locale: `canonical` (`0.5`, `log(x, 2)`) and `decimalComma` (`0,5`,
 * `log(x; 2)`). Two optional operator marks read calculator-style input:
 * `times: 'x'` (`19.99x3`) and `divide: ':'` (`10:4`). Storage is always
 * canonical (`*` and `/`); see `print`.
 */
import { isFailure } from '@arki/failure';
import { InvalidArgumentError } from '@arki/math/errors';
import type { StandardSchemaV1 } from '@arki/schema';

import { InvalidLocale, InvalidSyntax } from './errors.js';

/**
 * Extra operator marks, read on input only; `print` still writes `*` and `/`.
 * `times: 'x'` reads `x` and `X` at the start of a word as `*` (`2x3`,
 * `2xsqrt(9)`), while an `x` inside a word stays part of it (`exp`, `max`);
 * with it on, `x` is never a name. `divide: ':'` reads `:` as `/`.
 */
type OperatorMarks = { readonly times?: 'x'; readonly divide?: ':' };

/** A valid syntax. A decimal comma always pairs with the `;` separator, so `f(1,5; 2)` is unambiguous. */
export type Syntax = OperatorMarks &
  ({ readonly decimal: '.'; readonly separator: ',' | ';' } | { readonly decimal: ','; readonly separator: ';' });

/** What `defineSyntax` accepts; it rejects `{ decimal: ',', separator: ',' }`. */
export type SyntaxDefinition = OperatorMarks & { readonly decimal: '.' | ','; readonly separator: ',' | ';' };

/** `.` decimals, `,` between arguments. The default, and the only storage syntax. */
export const canonical: Syntax = Object.freeze({ decimal: '.', separator: ',' });

/** `,` decimals, `;` between arguments (the spreadsheet convention of de, fr, ro, …). */
export const decimalComma: Syntax = Object.freeze({ decimal: ',', separator: ';' });

const SYNTAX_ISSUE = [{ message: 'Not a syntax: see defineSyntax' }] as const;

/** Reads one field of an object, or `undefined`. */
function field(value: object, key: string): unknown {
  return Object.hasOwn(value, key) ? Reflect.get(value, key) : undefined;
}

/**
 * The Standard Schema of a {@link Syntax}: it accepts a decimal mark, a
 * separator that pairs with it and the optional operator marks, and outputs
 * the frozen syntax with only those fields. {@link parseSyntax} runs it.
 */
export const syntaxSchema: StandardSchemaV1<unknown, Syntax> = {
  '~standard': {
    version: 1,
    vendor: 'arki',
    validate: value => {
      if (typeof value !== 'object' || value === null) return { issues: SYNTAX_ISSUE };
      const decimal = field(value, 'decimal');
      const separator = field(value, 'separator');
      const times = field(value, 'times');
      const divide = field(value, 'divide');
      const marksValid = (times === undefined || times === 'x') && (divide === undefined || divide === ':');
      if (!marksValid || (separator !== ',' && separator !== ';')) return { issues: SYNTAX_ISSUE };
      const marks: OperatorMarks = {
        ...(times === 'x' ? { times } : {}),
        ...(divide === ':' ? { divide } : {}),
      };
      if (decimal === '.') return { value: Object.freeze({ ...marks, decimal, separator }) };
      if (decimal === ',' && separator === ';') return { value: Object.freeze({ ...marks, decimal, separator }) };
      return { issues: SYNTAX_ISSUE };
    },
  },
};

/**
 * Reads a syntax from a stored or untyped value (a user setting, JSON) with
 * {@link syntaxSchema}. Returns the frozen syntax, or `InvalidSyntax` for an
 * unknown mark or a decimal comma with a `,` separator. `times` and `divide` are optional; an absent one stays
 * absent in the result.
 */
export function parseSyntax(value: unknown) {
  // The schema is synchronous; it is run directly so `parse` costs no schema runner in the root bundle.
  const result = syntaxSchema['~standard'].validate(value);
  return result instanceof Promise || result.issues !== undefined ? InvalidSyntax() : result.value;
}

/**
 * Validates a syntax written in code and returns it frozen. The builder: it
 * throws `InvalidArgumentError` for a decimal comma with a `,` separator, or
 * for an unknown mark from an untyped caller. Stored settings go through
 * {@link parseSyntax}, which returns a failure instead.
 */
export function defineSyntax(definition: SyntaxDefinition): Syntax {
  const syntax = parseSyntax(definition);
  if (isFailure(syntax)) {
    throw new InvalidArgumentError(
      `${JSON.stringify(definition)} is not a syntax: use "." or "," as the decimal mark and "," or ";" between arguments; a decimal comma needs ";"; times is "x" and divide is ":" when set`,
    );
  }
  return syntax;
}

/**
 * The preset for a locale: `decimalComma` where the locale writes `1,5`,
 * `canonical` otherwise. Calls `Intl` only when invoked, never at module load.
 * Returns `InvalidLocale` for a tag `Intl` rejects. Reads the mark from
 * `format`, which every runtime has, so React Native's Hermes on iOS (no
 * `formatToParts`) gets the same answer.
 */
export function syntaxFor(locale?: string | readonly string[]) {
  let formatted: string;
  try {
    formatted = new Intl.NumberFormat(
      locale === undefined ? undefined : typeof locale === 'string' ? locale : [...locale],
      { useGrouping: false },
    ).format(1.5);
  } catch {
    // Intl throws a RangeError (or a TypeError for a non-string entry) for a tag it rejects.
    return InvalidLocale();
  }
  return formatted.includes(',') ? decimalComma : canonical;
}
