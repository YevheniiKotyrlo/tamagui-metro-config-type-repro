# tamagui-metro-config-type-repro

A blank Expo app (`npx create-expo-app --template blank-typescript`) with `tamagui`, `@tamagui/config`,
`@tamagui/metro-plugin` and `@types/node` added, a `tamagui.config.ts`, and this `metro.config.ts`:

```ts
import { withTamagui } from '@tamagui/metro-plugin';
import type { MetroConfig } from 'expo/metro-config';
import { getDefaultConfig } from 'expo/metro-config';

const config: MetroConfig = withTamagui(getDefaultConfig(__dirname), {
  components: ['tamagui'],
  config: './tamagui.config.ts',
});

export default config;
```

## Steps

```sh
npm ci
npx tsc --noEmit
```

Expected: no diagnostics. Seen: `metro.config.ts(5,7): error TS2740`, since `@tamagui/metro-plugin` declares
`withTamagui(metroConfig: MetroConfigInput, optionsIn?: MetroTamaguiOptions): MetroConfigInput`.

`node repro.mjs` runs both steps, then the same check with `@tamagui/metro-plugin` typed by
`code/compiler/metro-plugin/types` at the head of tamagui's `main`. It exits 1 while that check fails where
`metro.config.ts` assigns `withTamagui`'s result, 0 once it passes, and 2 when a step fails before it or the check fails
for another reason.
