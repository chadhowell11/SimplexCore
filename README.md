# @simplexit/domains

A tenant's own domain, from added to active (PLATFORM-STANDARD §4, MorphSight's model).

```js
import { checkCustomHost, newVerifyToken, dnsInstructions, checkDomain, renderProvider, proofBody, proofPath } from '@simplexit/domains';
const brand = { label: 'restful', name: 'Restful', valuePrefix: 'restful-verify' };
const steps = dnsInstructions('order.example.com', { token: newVerifyToken(), target: 'restful.onrender.com', apexIp: '216.24.57.1', brand });
// serve the proof: GET /.well-known/restful-domain -> proofBody(label, host, tenantId, secret)
const next = await checkDomain(row, { label: brand.label, valuePrefix: brand.valuePrefix, secret, provider: renderProvider({ apiKey, serviceId }) });
```

- Ownership: a TXT record at `_<label>.<host>` holding `<valuePrefix>=<token>`. Reachability: an HTTPS request to the host that must return an
  HMAC only this platform can make for this host and tenant, so a domain pointed at another server, another platform
  or a staging copy can't pass.
- States `pending_dns`, `pending_tls`, `active`, `degraded`, `failed`. Pending never becomes failed by waiting; active
  degrades after three failed probes in a row and keeps routing; a round where every live domain failed is our outage
  and isn't counted (`isProbeOutage`).
- `renderProvider` adds and verifies the domain on Render; `manualProvider` when there's no key.
