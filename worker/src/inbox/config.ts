import { getBooleanValue } from '../utils';

// Never expose this admin workspace on a deployment with public admin access.
export const privateInboxEnabled = (env: Bindings) =>
    getBooleanValue(env.ENABLE_PRIVATE_INBOX) && !getBooleanValue(env.DISABLE_ADMIN_PASSWORD_CHECK);
