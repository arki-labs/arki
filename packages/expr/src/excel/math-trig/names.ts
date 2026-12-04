/**
 * Math & trigonometry functions of the Excel language: names, arities and step costs,
 * no numeric code. Keys are Excel's upper-case spelling; the language is
 * case-insensitive, so `sum` reads as `SUM`.
 */
import type { ExcelNames } from '../tables.js';

export const mathTrigNames = {} as const satisfies ExcelNames;
