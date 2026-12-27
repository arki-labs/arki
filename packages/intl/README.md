# @arki/intl

> Locale helpers for web apps: language names, localized URLs, message dictionaries and a TanStack Start locale provider.

This package helps a web app serve more than one language. It looks up language names, maps a page to its localized URL, loads message dictionaries and mounts a [`use-intl`](https://next-intl.dev/docs/usage/configuration) provider. Built-in messages exist for `en` and `de` only; pass your own for other locales.

## Install

```sh
npm install @arki/intl
# or
bun add @arki/intl
```

`react` (18 or 19) is an optional peer. Only `@arki/intl/tanstack-start` needs it.

## Quick start

Look up a language, then resolve a localized URL.

```ts run expect
import { getEnglishName } from '@arki/intl/language';
import { SlugRegistry } from '@arki/intl/slug-registry';

const registry = new SlugRegistry([
  { resourceId: 'bmi-calculator', resourceKind: 'tool', locale: 'en', slug: 'bmi-calculator' },
  { resourceId: 'bmi-calculator', resourceKind: 'tool', locale: 'de', slug: 'bmi-rechner' },
]);

console.log(getEnglishName('de'));
console.log(registry.getLocalizedUrl('bmi-calculator', 'de', 'en', '/health/bmi-calculator/'));
console.log(registry.getResourceId('bmi-rechner', 'de'));
```

```text
German
/de/health/bmi-rechner/
bmi-calculator
```

The arguments of `getLocalizedUrl` are, in order: resource id, target locale, default locale, English URL.

## When not to use this

- You need pluralization, date or number formatting. Use `use-intl` directly. This package only mounts its provider.
- You need more than the built-in `en` and `de` messages from this package. Pass your own through `messages` or `featureDictionaries`.

## Runtime support

The language, slug registry and dictionary entries run on Node, Bun, Deno and browsers. See [Runtime support](./docs/runtimes.md) for the full table.

## Common tasks

**Mount the locale provider** in your root route. `AppLocaleProvider` picks the built-in messages for `locale` and merges your own `messages` on top. `timeZone` defaults to `'UTC'`. Components below it call `useLocale()`.

```tsx skip="needs a TanStack Start app"
import { AppLocaleProvider } from '@arki/intl/tanstack-start';
import { Outlet } from '@tanstack/react-router';

export const RootLayout = () => (
  <AppLocaleProvider locale="de" messages={{ shop: { title: 'Pizzeria' } }}>
    <Outlet />
  </AppLocaleProvider>
);
```

## Public imports

| Import | What |
| --- | --- |
| `@arki/intl/language` | Re-exports of `all-iso-language-codes` (`getName`, `getEnglishName`, `getNativeName`, `isValid`, `getAll639_1`, ...) and `isLanguageCode(tag)`, which checks a BCP 47 tag such as `en-US`. |
| `@arki/intl/slug-registry` | `SlugRegistry`: `getSlug(resourceId, locale)`, `getResourceId(slug, locale, scope?)`, `getLocalizedUrl(resourceId, targetLocale, defaultLocale, englishUrl)`. |
| `@arki/intl/dictionaries` | `loadMessagesFromMultipleDictionaries(locale, defaultLocale, featureDictionaries)`. Merges the built-in `en` and `de` messages with your feature dictionaries. Returns a `DictionaryLoadFailed` failure (`intl.dictionary_load_failed`, the cause attached) when a dictionary or loader rejects. |
| `@arki/intl/types` | Types `AppLocaleConfig` and `LocalizedResourceSlug`. |
| `@arki/intl/react` | Type `LinkComponent`: a link component type any router can satisfy. |
| `@arki/intl/tanstack-start` | `AppLocaleProvider` (picks the built-in messages for a locale), `LocaleProvider` and `useLocale`. |

## Failure behaviour

Lookups return `undefined` when nothing matches. `getLocalizedUrl` returns the English URL unchanged when the target locale is the default or has no slug. An unknown locale falls back to the default locale's messages, and keys such as `__proto__` never match.

## Observability

Renders in the app's own process and does no I/O of its own, so the app's spans cover it and the package adds none.

## Limits

Built-in messages exist for `en` and `de` only.

## Documentation

- [Agent guide](docs/agent-guide.md): the model, the task map, the rules that bite, the errors and how to verify.
- [`llms.txt`](llms.txt): the short map an agent reads first.

## Support

Questions and bugs: <https://github.com/arki-labs/arki/issues>. Include the package version and the locale involved.
