# Contract: CORS preflight caching (server)

`server/src/configure-app.ts` `enableCors` adds `maxAge: 600`.

A preflight (`OPTIONS` with `Origin` and `Access-Control-Request-Method`) from an origin in
`ALLOWED_ORIGINS` answers with, in addition to today's headers:

```
Access-Control-Max-Age: 600
```

Unchanged: allowed origins (exact match), `Access-Control-Allow-Headers: Authorization,Content-Type,X-Device-Key`,
methods, and no credentials. A preflight from an origin not in the list still gets no
`Access-Control-Allow-Origin`.
