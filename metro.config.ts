import { withTamagui } from '@tamagui/metro-plugin';
import type { MetroConfig } from 'expo/metro-config';
import { getDefaultConfig } from 'expo/metro-config';

const config: MetroConfig = withTamagui(getDefaultConfig(__dirname), {
  components: ['tamagui'],
  config: './tamagui.config.ts',
});

export default config;
