import { relayBase } from '../src/shared/relay';

// Set this origin for distribution builds, or override it for desktop development.
const DISTRIBUTION_RELAY_ORIGIN = 'https://orange-custom-relay.mapignonnacl.workers.dev';
export const configuredRelay = () => relayBase(process.env.FORGE_CLOUDFLARE_RELAY_URL ?? DISTRIBUTION_RELAY_ORIGIN);
