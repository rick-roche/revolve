import type { Href } from 'expo-router';

const existingRoute: Href = '/library';
// @ts-expect-error Unregistered routes must stay rejected by typed routing.
const missingRoute: Href = '/missing-route';
// @ts-expect-error Route helpers under src/routes must not become Expo Router screens.
const helperRoute: Href = '/demo-mode';

void existingRoute;
void missingRoute;
void helperRoute;
