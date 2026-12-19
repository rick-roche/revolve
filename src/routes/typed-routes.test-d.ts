import type { Href } from 'expo-router';

const existingRoute: Href = '/library';
// @ts-expect-error Unregistered routes must stay rejected by typed routing.
const missingRoute: Href = '/missing-route';

void existingRoute;
void missingRoute;
