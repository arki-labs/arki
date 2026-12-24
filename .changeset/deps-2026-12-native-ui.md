---
'@arki/native-ui': minor
---

The peer dependencies follow Expo SDK 58: `react-native` 0.88.2 and `react-native-gesture-handler` ~3.3.0. React Native 0.88 types `View`, `Text` and `TextInput` as function components with a `ReactNativeElement` ref; the component prop types follow that. The component names and props are otherwise the same. Upgrade steps: `docs/upgrades/0.2.0-to-0.3.0.md`.

no docs impact: the upgrade guide is the docs change.
no demo impact: demos pick up the new versions from the catalog.
