import { writeFileSync } from 'node:fs';

const policies = JSON.parse(process.env.CODE_API_POLICIES || '');
if (!Array.isArray(policies) || policies.length > 200 || policies.some(policy =>
  !/^[a-f0-9]{64}$/.test(policy.hash) || !/^[a-f0-9]{12}$/.test(policy.id)
  || typeof policy.account !== 'string' || typeof policy.destination !== 'string'
  || !Number.isFinite(Date.parse(policy.expires_at)) || typeof policy.enabled !== 'boolean'
  || Object.keys(policy).some(key => !['id','hash','account','destination','expires_at','enabled'].includes(key)))) {
  throw new Error('Invalid hash-only code API policies');
}
if (!process.argv[2]) throw new Error('Supply a temporary secret file path');
writeFileSync(process.argv[2], JSON.stringify({ CODE_API_POLICIES: JSON.stringify(policies) }), { mode: 0o600 });
console.log('Validated hash-only token policies');
